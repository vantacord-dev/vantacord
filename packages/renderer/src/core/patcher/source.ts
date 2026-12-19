// SPDX-License-Identifier: GPL-3.0-or-later

// Source patches: plugins describe text replacements in Discord's webpack module factories; they
// are applied to each factory's source before it first runs, and the result is compiled with eval.
// Discord's Content-Security-Policy allows 'unsafe-eval' (checked 2026-12-12; see ASSUMPTIONS.md).

import type { PatchDefinition, PatchReplacement } from "../../api/types";
import { logger } from "../logger";
import { expandIntl } from "./intl";

const log = logger.child("Patches");

/** Expression that evaluates to a plugin object in the page; `$self` is replaced with it. */
export function pluginReference(plugin: string): string {
    return `Vantacord.plugins[${JSON.stringify(plugin)}]`;
}

const IDENTIFIER = "(?:[A-Za-z_$][\\w$]*)";

/** Expands `#{intl::KEY}` (see ./intl) and replaces each unescaped `\i` in a pattern with an identifier pattern. */
export function canonicalizeMatch(match: string | RegExp): string | RegExp {
    if (typeof match === "string") return expandIntl(match, false);
    const source = expandIntl(match.source, true).replace(/(\\*)\\i/g, (whole, slashes: string) =>
        slashes.length % 2 === 0 ? `${slashes}${IDENTIFIER}` : whole,
    );
    return new RegExp(source, match.flags);
}

export interface PatchStatus {
    plugin: string;
    find: string;
    match: string;
    /** Module ids the replacement changed. */
    applied: string[];
    /** Last error, when compiling the patched module failed. */
    error?: string;
    /** The plugin expects this patch to miss sometimes; reports skip it. */
    noWarn?: true;
}

interface RegisteredPatch {
    plugin: string;
    /** Text, or a pattern without the g and y flags (so testing it keeps no state). */
    find: string | RegExp;
    match: string | RegExp;
    replace: PatchReplacement["replace"];
    fallback?: PatchReplacement["fallback"];
    all: boolean;
    noWarn: boolean;
    status: PatchStatus;
    done: boolean;
}

const registered: RegisteredPatch[] = [];

/**
 * One regular expression matching any pending patch's `find`, so a module no patch wants is passed
 * over in a single scan instead of one `includes` per patch (about 8x faster over Discord's bundle).
 * `undefined` means it needs rebuilding; `null` means no patch is pending.
 */
let pendingFilter: RegExp | null | undefined;

function filter(): RegExp | null {
    if (pendingFilter === undefined) {
        const finds = [...new Set(registered.filter(p => !p.done).map(p => p.find))];
        // A pattern with flags of its own (i, s, m, u), back references or named groups cannot join the
        // others; then every module is looked at.
        const part = (f: string | RegExp) =>
            typeof f === "string"
                ? f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
                : f.flags || /\\[1-9k]|\(\?</.test(f.source)
                  ? "[\\s\\S]"
                  : `(?:${f.source})`;
        pendingFilter = finds.length ? new RegExp(finds.map(part).join("|")) : null;
    }
    return pendingFilter;
}

function withoutStatefulFlags(pattern: RegExp): RegExp {
    return new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ""));
}

/** Whether a module's source holds a patch's find. */
function contains(source: string, find: string | RegExp): boolean {
    return typeof find === "string" ? source.includes(find) : find.test(source);
}

/** A plugin's patches in the form the patcher applies, leaving out those whose predicate says no. */
function prepare(plugin: string, patches: readonly PatchDefinition[]): RegisteredPatch[] {
    const out: RegisteredPatch[] = [];
    for (const patch of patches) {
        const { replacement } = patch;
        try {
            if (replacement.predicate && !replacement.predicate()) continue;
        } catch (error) {
            log.error(`Patch predicate of ${plugin} threw; skipping the patch`, error);
            continue;
        }
        const find =
            typeof patch.find === "string"
                ? expandIntl(patch.find, false)
                : withoutStatefulFlags(canonicalizeMatch(patch.find) as RegExp);
        const status: PatchStatus = { plugin, find: String(find), match: String(replacement.match), applied: [] };
        if (replacement.noWarn) status.noWarn = true;
        out.push({
            plugin,
            find,
            match: canonicalizeMatch(replacement.match),
            replace: replacement.replace,
            fallback: replacement.fallback,
            all: replacement.all === true,
            noWarn: replacement.noWarn === true,
            status,
            done: false,
        });
    }
    return out;
}

/** Adds a plugin's patches. Call before Discord's modules load; later patches only reach modules not yet run. */
export function addSourcePatches(plugin: string, patches: readonly PatchDefinition[]): void {
    registered.push(...prepare(plugin, patches));
    pendingFilter = undefined;
}

export function removeSourcePatches(plugin: string): void {
    for (let i = registered.length - 1; i >= 0; i--) if (registered[i]?.plugin === plugin) registered.splice(i, 1);
    pendingFilter = undefined;
}

export function patchStatuses(): PatchStatus[] {
    return registered.map(p => ({ ...p.status, applied: [...p.status.applied] }));
}

/** Turns factory source into an expression: handles `function(...)`, arrows and method shorthand. */
export function factoryExpression(source: string): string {
    if (source.startsWith("(")) return `0,${source}`;
    const paren = source.indexOf("(");
    if (paren === -1) throw new SyntaxError("Not a function source");
    return `0,function${source.slice(paren)}`;
}

function replaceWith(
    code: string,
    patch: RegisteredPatch,
    match: string | RegExp = patch.match,
    replace: RegisteredPatch["replace"] = patch.replace,
): string {
    const self = pluginReference(patch.plugin);
    if (match instanceof RegExp && !match.sticky) match.lastIndex = 0;
    if (typeof replace === "string") return code.replace(match, replace.replaceAll("$self", self));
    const fn = replace;
    return code.replace(match, (...args: unknown[]) =>
        String((fn as (...a: unknown[]) => unknown)(...args)).replaceAll("$self", self),
    );
}

export type Factory = (...args: unknown[]) => unknown;

/** Compiles patched source. Indirect eval: factories only use their own parameters and globals. */
function compile(code: string, id: string): Factory {
    const compiled: unknown = (0, eval)(`${factoryExpression(code)}\n//# sourceURL=vantacord://webpack/${id}`);
    if (typeof compiled !== "function") throw new TypeError("Patched module did not compile to a function");
    return compiled as Factory;
}

/**
 * For a patch that replaces in several places and broke the module: applies it place by place, last
 * first so earlier offsets stay valid, keeping each replacement the module still compiles with. One
 * bad place (say, `arguments` landing in a class field) then no longer costs the module the others.
 */
function applyEachPlace(
    code: string,
    patch: RegisteredPatch & { match: RegExp },
    id: string,
): { code: string; factory: Factory; kept: number; total: number } | null {
    const places = [...code.matchAll(new RegExp(patch.match.source, patch.match.flags))].map(m => m.index);
    const sticky = new RegExp(patch.match.source, patch.match.flags.replace("g", "") + "y");
    let current = code;
    let factory: Factory | null = null;
    let kept = 0;
    for (const index of places.reverse()) {
        // Try the replacement, then the fallback; a place that both break stays as Discord wrote it.
        for (const replace of patch.fallback === undefined ? [patch.replace] : [patch.replace, patch.fallback]) {
            sticky.lastIndex = index;
            const candidate = replaceWith(current, patch, sticky, replace);
            if (candidate === current) break;
            try {
                factory = compile(candidate, id);
                current = candidate;
                kept++;
                break;
            } catch {
                // Try the next one.
            }
        }
    }
    return factory ? { code: current, factory, kept, total: places.length } : null;
}

/**
 * Returns the factory with every matching patch applied, or the original when none applies. Each
 * replacement is compiled on its own, so one broken patch is skipped without losing the others.
 */
export function patchFactory(id: string, original: Factory): Factory {
    const pending = filter();
    if (!pending) return original;
    let originalSource: string;
    try {
        originalSource = Function.prototype.toString.call(original);
    } catch {
        return original;
    }
    if (!pending.test(originalSource)) return original;

    let code = originalSource;
    let factory = original;
    for (const patch of registered) {
        if (patch.done || !contains(originalSource, patch.find)) continue;
        let next: string;
        try {
            next = replaceWith(code, patch);
        } catch (error) {
            patch.status.error = String(error);
            log.error(`Patch by ${patch.plugin} threw while replacing in module ${id}`, error);
            continue;
        }
        if (next === code) {
            if (patch.noWarn) continue;
            log.warn(`Patch by ${patch.plugin} had no effect in module ${id}: ${String(patch.match)}`);
            continue;
        }
        try {
            factory = compile(next, id);
            code = next;
            patch.status.applied.push(id);
            if (!patch.all) {
                patch.done = true;
                pendingFilter = undefined;
            }
        } catch (error) {
            const partial =
                patch.match instanceof RegExp && patch.match.global
                    ? applyEachPlace(code, patch as RegisteredPatch & { match: RegExp }, id)
                    : null;
            if (partial) {
                factory = partial.factory;
                code = partial.code;
                patch.status.applied.push(id);
                log.warn(
                    `Patch by ${patch.plugin} applied in ${partial.kept} of ${partial.total} places in module ${id}; the rest broke it: ${String(patch.match)}`,
                );
                if (!patch.all) {
                    patch.done = true;
                    pendingFilter = undefined;
                }
                continue;
            }
            patch.status.error = String(error);
            // A patch meant for every module that has its find (`all`) is expected not to fit some of them.
            log[patch.all ? "warn" : "error"](
                `Patch by ${patch.plugin} broke module ${id}; skipped: ${String(patch.match)}`,
                error,
            );
        }
    }
    if (factory !== original) patchedFactories.set(id, factory);
    return factory;
}

// The factories this patcher compiled, by module id (webpack keeps them alive anyway), for crash reports.
const patchedFactories = new Map<string, Factory>();

/**
 * For an error whose stack runs through a patched module: the patched code around that spot, so a
 * crash report shows what a patch produced there. Undefined when the stack has no patched module.
 */
export function patchedCodeAt(stack: string): string | undefined {
    const frame = /vantacord:\/\/webpack\/([^:\s)]+):(\d+):(\d+)/.exec(stack);
    const factory = frame?.[1] === undefined ? undefined : patchedFactories.get(frame[1]);
    if (!frame || !factory) return undefined;
    // The same text compile() evaluated, so the frame's line and column point into it.
    const line = factoryExpression(Function.prototype.toString.call(factory)).split("\n")[Number(frame[2]) - 1] ?? "";
    const column = Number(frame[3]) - 1;
    return `module ${frame[1]}: ${line.slice(Math.max(0, column - 300), column)} <-- HERE --> ${line.slice(column, column + 150)}`;
}

/** About 160 characters of `source` around the first match, for reports. */
function snippet(source: string, match: RegExp | string): string {
    const at =
        typeof match === "string"
            ? source.indexOf(match)
            : source.search(new RegExp(match.source, match.flags.replace(/[gy]/g, "")));
    return JSON.stringify(source.slice(Math.max(0, at - 100), at + 60));
}

export interface DryRunResult {
    plugin: string;
    find: string;
    match: string;
    outcome: "applies" | "noModule" | "noEffect" | "breaks";
    /** Module ids it changes, or the first compile error. */
    detail?: string;
    /** When it applies elsewhere: the first module it would break. */
    broken?: string;
    /** The plugin expects this patch to miss sometimes. */
    noWarn?: true;
}

/**
 * Checks every registered patch against module sources without running them: whether some module
 * contains its find, whether the replacement changes it, and whether the result still compiles.
 * Compiling only creates the factory function; Discord's code does not run.
 */
export function dryRunPatches(
    sources: ReadonlyMap<string, string>,
    plugins?: Iterable<{ name: string; patches?: readonly PatchDefinition[] }>,
    /** Throws if patched module code is not valid; outside Discord, a parser instead of eval. */
    check: (code: string, id: string) => unknown = compile,
): DryRunResult[] {
    const patches = plugins ? [...plugins].flatMap(p => prepare(p.name, p.patches ?? [])) : registered;
    return patches.map(patch => {
        const base = {
            plugin: patch.plugin,
            find: String(patch.find),
            match: String(patch.match),
            ...(patch.noWarn ? { noWarn: true as const } : {}),
        };
        const candidates = [...sources].filter(([, source]) => contains(source, patch.find));
        if (candidates.length === 0) return { ...base, outcome: "noModule" };
        const changed: string[] = [];
        let error: string | undefined;
        for (const [id, source] of candidates) {
            let next: string;
            try {
                next = replaceWith(source, patch);
            } catch (e) {
                error ??= `${id}: ${String(e)}`;
                continue;
            }
            if (next === source) continue;
            try {
                check(next, id);
                changed.push(id);
            } catch (e) {
                error ??= `${id}: ${String(e)} near ${snippet(source, patch.match)}`;
            }
            if (changed.length && !patch.all) break;
        }
        if (changed.length)
            return { ...base, outcome: "applies", detail: changed.join(","), ...(error ? { broken: error } : {}) };
        return error ? { ...base, outcome: "breaks", detail: error } : { ...base, outcome: "noEffect" };
    });
}

/** For tests: forget every patch. */
export function _resetSourcePatches(): void {
    registered.length = 0;
    pendingFilter = undefined;
    patchedFactories.clear();
}
