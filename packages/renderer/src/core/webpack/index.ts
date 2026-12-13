// SPDX-License-Identifier: GPL-3.0-or-later

// Discord module discovery. Discord's page is a webpack (rspack) bundle: a require function with
// `m` (module factories) and `c` (module cache). Vantacord catches that function as the runtime
// sets it up, wraps each factory so source patches apply and loaded modules are announced, and
// searches the cache for modules by what they export.
//
// FRAGILE: depends on the shape of Discord's webpack runtime (`m`, `c`, `p` = "/assets/").

import { logger } from "../logger";
import type { Factory } from "../patcher/source";
import { patchFactory } from "../patcher/source";

const log = logger.child("Webpack");

export interface WebpackModule {
    exports: unknown;
}

export interface WebpackRequire {
    (id: PropertyKey): unknown;
    m: Record<PropertyKey, Factory>;
    c: Record<PropertyKey, WebpackModule | undefined>;
    p?: string;
    /** Chunk id -> file name. */
    u?: (chunkId: unknown) => unknown;
}

export type Filter = (value: unknown) => boolean;
export type ModuleCallback<T = unknown> = (value: T, moduleId: string) => void;

/** Discord serves its bundle from here; other webpack instances on the page (libraries, extensions) do not. */
export const DISCORD_BUNDLE_PATH = "/assets/";

/**
 * libdiscore's runtime also uses /assets/ and loads before Discord's, from its own
 * `libdiscore-*.js` file, which the call stack of the setup names. Comparing chunk file names did not
 * work: in the desktop client (PTB 1.0.1239, 2026-12-12) Discord's runtime sets its chunk-name
 * function after the bundle path. FRAGILE.
 */
export function isDiscordRuntime(setupStack: string | undefined): boolean {
    return !/libdiscore/i.test(setupStack ?? "");
}

let wreq: WebpackRequire | undefined;

/** What the hook saw of each webpack runtime on the page, for the "not found" report. */
export const seenRuntimes: { bundlePath?: unknown; libdiscore?: boolean; rejected?: string }[] = [];
const moduleListeners = new Set<(exports: unknown, id: string) => void>();
const subscriptions = new Map<Filter, ModuleCallback>();
const memo = new Map<string, unknown>();

let resolveFound!: (wreq: WebpackRequire) => void;
/** Resolves with Discord's webpack require function once it is found. */
export const webpackFound = new Promise<WebpackRequire>(resolve => (resolveFound = resolve));

export function getWebpackRequire(): WebpackRequire | undefined {
    return wreq;
}

const ORIGINAL = Symbol("vantacord.originalFactory");
type WrappedFactory = Factory & { [ORIGINAL]?: Factory };

/** Discord's own source of a factory, through Vantacord's wrapper when there is one. */
export function factorySource(factory: Factory): string {
    return Function.prototype.toString.call((factory as WrappedFactory)[ORIGINAL] ?? factory);
}

/** Wraps a factory: apply source patches, run it, then announce the module's exports. */
export function wrapFactory(id: PropertyKey, original: Factory): Factory {
    if ((original as WrappedFactory)[ORIGINAL]) return original;
    const key = String(id);
    let patched: Factory | undefined;
    const wrapped: WrappedFactory = function (this: unknown, ...args: unknown[]) {
        patched ??= patchFactory(key, original);
        let result: unknown;
        try {
            result = patched.apply(this, args);
        } catch (error) {
            if (patched === original) throw error;
            log.error(`Patched module ${key} threw; running it unpatched`, error);
            patched = original;
            // A fresh exports object: the failed run may already have defined exports as getters that
            // cannot be redefined, which would make the unpatched run throw too.
            const module = args[0] as WebpackModule | undefined;
            if (module && typeof module === "object" && module.exports === args[1]) {
                module.exports = {};
                args[1] = module.exports;
            }
            result = original.apply(this, args);
        }
        const module = args[0] as WebpackModule | undefined;
        if (module && module.exports != null) announce(module.exports, key);
        return result;
    };
    wrapped[ORIGINAL] = original;
    // Discord's own code and other tools may read a factory's source.
    Object.defineProperty(wrapped, "toString", { value: () => Function.prototype.toString.call(original) });
    return wrapped;
}

function announce(exports: unknown, id: string): void {
    for (const listener of moduleListeners) {
        try {
            listener(exports, id);
        } catch (error) {
            log.error("Module listener failed", error);
        }
    }
    if (subscriptions.size === 0 || shouldIgnore(exports)) return;
    for (const [filter, callback] of subscriptions) {
        const match = matchExports(exports, filter);
        if (match === NOT_FOUND) continue;
        subscriptions.delete(filter);
        try {
            callback(match, id);
        } catch (error) {
            log.error("waitFor callback failed", error);
        }
    }
}

/** Takes over a webpack require function: wraps its existing factories and every factory added later. */
export function adoptWebpack(require: WebpackRequire): void {
    if (wreq) return;
    wreq = require;
    memo.clear();
    const factories = require.m;
    for (const id of Object.keys(factories)) {
        const factory = factories[id];
        if (typeof factory === "function") factories[id] = wrapFactory(id, factory);
    }
    // Chunks add factories through `require.m[id] = factory`; the proxy wraps them on the way in.
    const proxy = new Proxy(factories, {
        set(target, id, factory: unknown) {
            target[id] = typeof factory === "function" ? wrapFactory(id, factory as Factory) : (factory as Factory);
            return true;
        },
    });
    Object.defineProperty(require, "m", { value: proxy, writable: true, configurable: true, enumerable: true });
    log.info(`Found Discord's webpack with ${Object.keys(factories).length} preloaded modules`);
    resolveFound(require);
}

/**
 * Installs the catch for Discord's webpack runtime. Must run before Discord's scripts.
 * The runtime does `require.m = modules` (caught by a setter on Function.prototype) and later
 * `require.p = "/assets/"`, which identifies Discord's own instance.
 */
export function installWebpackHook(): () => void {
    const restore = () => Reflect.deleteProperty(Function.prototype, "m");
    Object.defineProperty(Function.prototype, "m", {
        configurable: true,
        enumerable: false,
        set(this: WebpackRequire, modules: WebpackRequire["m"]) {
            Object.defineProperty(this, "m", { value: modules, writable: true, configurable: true, enumerable: true });
            const seen: (typeof seenRuntimes)[number] = {};
            if (seenRuntimes.length < 20) seenRuntimes.push(seen);
            // Arrow functions below keep `this`: the webpack require function being set up.
            Object.defineProperty(this, "p", {
                configurable: true,
                enumerable: true,
                set: (bundlePath: string) => {
                    Object.defineProperty(this, "p", {
                        value: bundlePath,
                        writable: true,
                        configurable: true,
                        enumerable: true,
                    });
                    seen.bundlePath = bundlePath;
                    seen.libdiscore = !isDiscordRuntime(new Error().stack);
                    if (bundlePath !== DISCORD_BUNDLE_PATH || wreq || seen.libdiscore) return;
                    restore();
                    adoptWebpack(this);
                },
                get: () => undefined,
            });
            // Instances without chunk loading never set `p`; drop the accessor once their setup is done.
            setTimeout(() => {
                const descriptor = Object.getOwnPropertyDescriptor(this, "p");
                if (descriptor?.set) {
                    seen.rejected = "no bundle path set during setup";
                    Reflect.deleteProperty(this, "p");
                }
            }, 0);
        },
    });
    return restore;
}

// ---- searching --------------------------------------------------------------------------

const NOT_FOUND = Symbol("notFound");
const PROBE = "__vantacordProbeForAnyKeyProxy__";

/** Values never worth matching: globals, DOM, and proxies that answer every property. */
function shouldIgnore(value: unknown): boolean {
    if (value == null) return true;
    if (typeof value !== "object" && typeof value !== "function") return false;
    if (typeof window !== "undefined" && (value === window || value === document)) return true;
    try {
        return (value as Record<string, unknown>)[PROBE] !== undefined;
    } catch {
        return true;
    }
}

/** The exports object itself, or the first of its export values, that the filter accepts. */
function matchExports(exports: unknown, filter: Filter): unknown {
    if (shouldIgnore(exports)) return NOT_FOUND;
    try {
        if (filter(exports)) return exports;
    } catch {
        // A filter that throws on one value just does not match it.
    }
    if (typeof exports !== "object" || exports === null) return NOT_FOUND;
    for (const key in exports) {
        let value: unknown;
        try {
            value = (exports as Record<string, unknown>)[key];
        } catch {
            continue; // not initialized yet (circular import)
        }
        if (value == null || shouldIgnore(value)) continue;
        try {
            if (filter(value)) return value;
        } catch {
            // see above
        }
    }
    return NOT_FOUND;
}

export function find<T = unknown>(filter: Filter): T | null {
    const cache = wreq?.c;
    if (!cache) return null;
    for (const id in cache) {
        const match = matchExports(cache[id]?.exports, filter);
        if (match !== NOT_FOUND) return match as T;
    }
    return null;
}

export function findAll<T = unknown>(filter: Filter): T[] {
    const cache = wreq?.c;
    const out: T[] = [];
    if (!cache) return out;
    for (const id in cache) {
        const match = matchExports(cache[id]?.exports, filter);
        if (match !== NOT_FOUND) out.push(match as T);
    }
    return out;
}

function hasProps(value: unknown, props: readonly string[]): boolean {
    if (value == null || (typeof value !== "object" && typeof value !== "function")) return false;
    return props.every(p => (value as Record<string, unknown>)[p] !== undefined);
}

function sourceOf(value: unknown): string | null {
    if (typeof value !== "function") return null;
    try {
        return Function.prototype.toString.call(value);
    } catch {
        return null;
    }
}

function includesAll(source: string, code: readonly (string | RegExp)[]): boolean {
    return code.every(c => (typeof c === "string" ? source.includes(c) : ((c.lastIndex = 0), c.test(source))));
}

export const filters = {
    byProps:
        (...props: string[]): Filter =>
        value =>
            hasProps(value, props),
    byCode:
        (...code: (string | RegExp)[]): Filter =>
        value => {
            const source = sourceOf(value);
            return source !== null && includesAll(source, code);
        },
    /** Function components, and memo/forwardRef wrappers around them. */
    componentByCode: (...code: (string | RegExp)[]): Filter => {
        const byCode = filters.byCode(...code);
        return value => {
            let inner = value as { $$typeof?: unknown; type?: unknown; render?: unknown } | null;
            for (let depth = 0; inner != null && depth < 4; depth++) {
                if (byCode(inner)) return true;
                if (typeof inner !== "object" || !inner.$$typeof) return false;
                inner = (inner.type ?? inner.render ?? null) as typeof inner;
            }
            return false;
        };
    },
    /** Flux stores: by their class's displayName, or getName() on objects that look like stores. */
    byStoreName:
        (name: string): Filter =>
        value => {
            if (value == null || typeof value !== "object") return false;
            const store = value as {
                constructor?: { displayName?: unknown };
                getName?: unknown;
                addChangeListener?: unknown;
            };
            if (store.constructor?.displayName === name) return true;
            return (
                typeof store.addChangeListener === "function" &&
                typeof store.getName === "function" &&
                (store.getName as () => unknown)() === name
            );
        },
};

/** Memoized: a found module is cached under `key` until invalidateCache(). Misses are not cached. */
function memoized<T>(key: string, search: () => T | null): T | null {
    if (memo.has(key)) return memo.get(key) as T;
    const result = search();
    if (result != null) memo.set(key, result);
    return result;
}

export function invalidateCache(): void {
    memo.clear();
}

export function findByProps<T = Record<string, unknown>>(...props: string[]): T | null {
    return memoized(`props:${props.join(",")}`, () => find<T>(filters.byProps(...props)));
}

export function findByCode<T = (...args: unknown[]) => unknown>(...code: string[]): T | null {
    return memoized(`code:${code.join("\u0000")}`, () => find<T>(filters.byCode(...code)));
}

export function findComponentByCode<T = unknown>(...code: string[]): T | null {
    return memoized(`component:${code.join("\u0000")}`, () => find<T>(filters.componentByCode(...code)));
}

export function findStore<T = Record<string, unknown>>(name: string): T | null {
    return memoized(`store:${name}`, () => find<T>(filters.byStoreName(name)));
}

/**
 * Calls `callback` with the first module the filter accepts: at once when it is already loaded,
 * otherwise when it loads. Returns a function that cancels the wait.
 */
export function waitFor<T = unknown>(filter: Filter | string[], callback: ModuleCallback<T>): () => void {
    const fn = Array.isArray(filter) ? filters.byProps(...filter) : filter;
    const existing = find<T>(fn);
    if (existing != null) {
        callback(existing, "");
        return () => {};
    }
    subscriptions.set(fn, callback as ModuleCallback);
    return () => void subscriptions.delete(fn);
}

/** Subscribes to every module as it loads (for diagnostics and plugins that index modules). */
export function onModuleLoad(listener: (exports: unknown, id: string) => void): () => void {
    moduleListeners.add(listener);
    return () => void moduleListeners.delete(listener);
}

/**
 * A stand-in that looks the module up on first use. Reading from it before the module exists
 * throws an error that names the lookup, instead of failing somewhere later.
 */
export function lazyWebpack<T extends object>(lookup: () => T | null | undefined, description = "module"): T {
    let cached: T | undefined;
    const resolve = (): T => {
        if (cached) return cached;
        const found = lookup();
        if (found == null)
            throw new Error(`Vantacord: ${description} is not available (Discord changed, or it has not loaded yet)`);
        cached = found;
        return found;
    };
    // A bound function: callable and constructible, with no non-configurable own keys to trip proxy invariants.
    const target = function () {}.bind(null) as unknown as T;
    return new Proxy(target, {
        get: (_t, key) => Reflect.get(resolve(), key) as unknown,
        has: (_t, key) => Reflect.has(resolve(), key),
        apply: (_t, thisArg, args: unknown[]) =>
            Reflect.apply(resolve() as (...a: unknown[]) => unknown, thisArg, args),
        construct: (_t, args: unknown[]) => Reflect.construct(resolve() as new (...a: unknown[]) => object, args),
        ownKeys: () => Reflect.ownKeys(resolve()),
        getOwnPropertyDescriptor: (_t, key) => {
            const descriptor = Reflect.getOwnPropertyDescriptor(resolve(), key);
            if (descriptor) descriptor.configurable = true;
            return descriptor;
        },
    });
}

/** For tests: forget the adopted instance and all subscriptions. */
export function _resetWebpack(): void {
    wreq = undefined;
    memo.clear();
    subscriptions.clear();
    moduleListeners.clear();
}
