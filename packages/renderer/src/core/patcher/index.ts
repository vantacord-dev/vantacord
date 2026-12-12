// SPDX-License-Identifier: GPL-3.0-or-later

// Runtime patches: wrap a method of an object that already exists (a store, a module export).
// before/instead/after callbacks get a context with `$self` (the `this` of the call), `$args`
// (the arguments, which `before` may change) and `original`. Every patch is reversible, has a
// name, and belongs to an owner's registry, so a plugin's patches are removed when it stops.

import { logger } from "../logger";

const log = logger.child("Patcher");

type AnyFunction = (...args: never[]) => unknown;
/** Keys of T whose values are functions. */
export type MethodKeys<T> = { [K in keyof T]-?: T[K] extends AnyFunction ? K : never }[keyof T] & (string | symbol);

type ArgsOf<F> = F extends (...args: infer A) => unknown ? A : never;
type ResultOf<F> = F extends (...args: never[]) => infer R ? R : never;

export interface PatchContext<TThis, TArgs extends unknown[], TResult> {
    $self: TThis;
    $args: TArgs;
    /** The next function in the chain (the original method, or an earlier `instead`). */
    original: (...args: TArgs) => TResult;
    /** Set for `after` callbacks. */
    result?: TResult;
}

type Kind = "before" | "instead" | "after";
interface MethodPatch {
    kind: Kind;
    owner: string;
    name: string;
    callback: (ctx: PatchContext<unknown, unknown[], unknown>) => unknown;
}

interface Hook {
    original: (...args: unknown[]) => unknown;
    wrapper: (...args: unknown[]) => unknown;
    patches: MethodPatch[];
}

const hooks = new WeakMap<object, Map<PropertyKey, Hook>>();

function run(hook: Hook, self: unknown, args: unknown[]): unknown {
    const ctx: PatchContext<unknown, unknown[], unknown> = { $self: self, $args: args, original: hook.original };
    for (const patch of hook.patches) {
        if (patch.kind !== "before") continue;
        try {
            patch.callback(ctx);
        } catch (error) {
            log.error(`before-patch ${patch.name} (${patch.owner}) threw; ignored`, error);
        }
    }

    // Insteads chain: the newest runs first; each one's `original` is the next older one.
    let call = (...a: unknown[]) => hook.original.apply(self, a);
    for (const patch of hook.patches) {
        if (patch.kind !== "instead") continue;
        const next = call;
        call = (...a: unknown[]) => {
            try {
                return patch.callback({ $self: self, $args: a, original: next });
            } catch (error) {
                log.error(`instead-patch ${patch.name} (${patch.owner}) threw; using the original`, error);
                return next(...a);
            }
        };
    }
    ctx.result = call(...ctx.$args);

    for (const patch of hook.patches) {
        if (patch.kind !== "after") continue;
        try {
            const replaced = patch.callback(ctx);
            if (replaced !== undefined) ctx.result = replaced;
        } catch (error) {
            log.error(`after-patch ${patch.name} (${patch.owner}) threw; ignored`, error);
        }
    }
    return ctx.result;
}

function hookFor(target: object, method: PropertyKey): Hook {
    let byMethod = hooks.get(target);
    if (!byMethod) hooks.set(target, (byMethod = new Map()));
    const existing = byMethod.get(method);
    if (existing) return existing;

    const original = (target as Record<PropertyKey, unknown>)[method];
    if (typeof original !== "function") throw new TypeError(`${String(method)} is not a function`);
    const hook: Hook = {
        original: original as Hook["original"],
        patches: [],
        wrapper: function (this: unknown, ...args: unknown[]) {
            return run(hook, this, args);
        },
    };
    // Keep what callers may read off the function (displayName, statics, source).
    Object.assign(hook.wrapper, original);
    Object.defineProperty(hook.wrapper, "toString", { value: () => Function.prototype.toString.call(original) });
    Object.defineProperty(hook.wrapper, "name", { value: (original as { name: string }).name });
    (target as Record<PropertyKey, unknown>)[method] = hook.wrapper;
    byMethod.set(method, hook);
    return hook;
}

function removePatch(target: object, method: PropertyKey, patch: MethodPatch): void {
    const byMethod = hooks.get(target);
    const hook = byMethod?.get(method);
    if (!byMethod || !hook) return;
    const index = hook.patches.indexOf(patch);
    if (index !== -1) hook.patches.splice(index, 1);
    if (hook.patches.length) return;
    // Put the original back, unless someone else replaced the method after us; then our wrapper
    // stays as a pass-through so their wrapper keeps working.
    const record = target as Record<PropertyKey, unknown>;
    if (record[method] === hook.wrapper) {
        record[method] = hook.original;
        byMethod.delete(method);
    }
}

const registries = new Map<string, PatchHelper>();

/** A plugin's (or any owner's) set of runtime patches. */
export class PatchHelper {
    readonly owner: string;
    readonly #active = new Map<string, () => void>();
    #counter = 0;

    constructor(owner: string) {
        this.owner = owner;
    }

    /** The shared registry for an owner. The plugin manager clears a plugin's registry when it stops. */
    static for(owner: string): PatchHelper {
        let registry = registries.get(owner);
        if (!registry) registries.set(owner, (registry = new PatchHelper(owner)));
        return registry;
    }

    #add<T extends object, K extends MethodKeys<T>>(
        kind: Kind,
        target: T,
        method: K,
        callback: MethodPatch["callback"],
        name?: string,
    ): () => void {
        const patchName = name ?? `${kind}:${String(method)}#${++this.#counter}`;
        if (this.#active.has(patchName)) throw new Error(`Patch "${patchName}" already exists for ${this.owner}`);
        const hook = hookFor(target, method);
        const patch: MethodPatch = { kind, owner: this.owner, name: patchName, callback };
        hook.patches.push(patch);
        const remove = () => {
            removePatch(target, method, patch);
            this.#active.delete(patchName);
        };
        this.#active.set(patchName, remove);
        return remove;
    }

    /** Runs before the method. Change `ctx.$args` to change what the method receives. */
    before<T extends object, K extends MethodKeys<T>>(
        target: T,
        method: K,
        callback: (ctx: PatchContext<T, ArgsOf<T[K]>, ResultOf<T[K]>>) => void,
        name?: string,
    ): () => void {
        return this.#add("before", target, method, callback as unknown as MethodPatch["callback"], name);
    }

    /** Runs in place of the method; call `ctx.original(...ctx.$args)` to run it anyway. */
    instead<T extends object, K extends MethodKeys<T>>(
        target: T,
        method: K,
        callback: (ctx: PatchContext<T, ArgsOf<T[K]>, ResultOf<T[K]>>) => ResultOf<T[K]>,
        name?: string,
    ): () => void {
        return this.#add("instead", target, method, callback as unknown as MethodPatch["callback"], name);
    }

    /** Runs after the method with `ctx.result`; returning a value other than undefined replaces the result. */
    after<T extends object, K extends MethodKeys<T>>(
        target: T,
        method: K,
        callback: (ctx: PatchContext<T, ArgsOf<T[K]>, ResultOf<T[K]>>) => ResultOf<T[K]> | undefined,
        name?: string,
    ): () => void {
        return this.#add("after", target, method, callback as unknown as MethodPatch["callback"], name);
    }

    /** Removes one named patch. Returns whether it existed. */
    unpatch(name: string): boolean {
        const remove = this.#active.get(name);
        remove?.();
        return !!remove;
    }

    /** Removes every patch of this owner. */
    unpatchAll(): void {
        for (const remove of [...this.#active.values()]) remove();
    }

    get names(): string[] {
        return [...this.#active.keys()];
    }
}
