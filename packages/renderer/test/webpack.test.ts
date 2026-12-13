// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { _resetSourcePatches, addSourcePatches, canonicalizeMatch, patchStatuses } from "../src/core/patcher/source";
import {
    _resetWebpack,
    findByCode,
    findByProps,
    findComponentByCode,
    findStore,
    getWebpackRequire,
    installWebpackHook,
    invalidateCache,
    lazyWebpack,
    waitFor,
} from "../src/core/webpack";
import { makeRuntime, must } from "./helpers";

declare global {
    var Vantacord: { plugins: Record<string, unknown> } | undefined;
}

let restore: () => void;

beforeEach(() => {
    _resetWebpack();
    _resetSourcePatches();
    restore = installWebpackHook();
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => {
    restore();
    globalThis.Vantacord = undefined;
    vi.restoreAllMocks();
});

describe("webpack discovery", () => {
    it("adopts only the instance served from /assets/ and removes its hook", () => {
        const other = makeRuntime({}, "/somewhere/");
        expect(getWebpackRequire()).toBeUndefined();
        const discord = makeRuntime({});
        expect(getWebpackRequire()).toBe(discord);
        expect(other.p).toBe("/somewhere/");
        expect(Object.getOwnPropertyDescriptor(Function.prototype, "m")).toBeUndefined();
    });

    it("skips the runtime set up by libdiscore's script and adopts the next", () => {
        // Set up from code named like libdiscore's file, so the setup's call stack names it.
        const fromLibdiscore = (0, eval)(
            "(make) => make({}, '/assets/')\n//# sourceURL=https://ptb.discord.com/assets/libdiscore-wasm-fetch.6526b078.js",
        ) as (make: typeof makeRuntime) => ReturnType<typeof makeRuntime>;
        const libdiscore = fromLibdiscore(makeRuntime);
        expect(getWebpackRequire()).toBeUndefined();
        const discord = makeRuntime({});
        expect(getWebpackRequire()).toBe(discord);
        expect(libdiscore.p).toBe("/assets/");
    });

    it("finds modules by props, code, component code and store name, and memoizes hits", () => {
        function Card() {
            return "vantacord-card-marker";
        }
        class UserStore {
            static displayName = "UserStore";
            getUser() {
                return null;
            }
        }
        const wreq = makeRuntime({
            1: m => void (m.exports = { getChannel: () => 1, getGuild: () => 2 }),
            2: m => void (m.exports = { default: { $$typeof: Symbol.for("react.memo"), type: Card } }),
            3: m => void (m.exports = { store: new UserStore() }),
            4: m =>
                void (m.exports = function formatter() {
                    return "format-marker-42";
                }),
        });
        for (const id of ["1", "2", "3", "4"]) wreq(id);

        const channels = must(findByProps<{ getChannel(): number }>("getChannel", "getGuild"));
        expect(channels.getChannel()).toBe(1);
        expect(findByProps("getChannel", "getGuild")).toBe(channels);
        expect(findByCode("format-marker-42")).toBe(wreq.c["4"]?.exports);
        expect(findComponentByCode("vantacord-card-marker")).toEqual({
            $$typeof: Symbol.for("react.memo"),
            type: Card,
        });
        expect(findStore("UserStore")).toBeInstanceOf(UserStore);
        expect(findByProps("doesNotExist")).toBeNull();

        // A memoized hit survives a changed cache until invalidated.
        must(wreq.c["1"]).exports = { getChannel: () => 9, getGuild: () => 9 };
        expect(findByProps<{ getChannel(): number }>("getChannel", "getGuild")?.getChannel()).toBe(1);
        invalidateCache();
        expect(findByProps<{ getChannel(): number }>("getChannel", "getGuild")?.getChannel()).toBe(9);
    });

    it("ignores proxies that answer every property", () => {
        const wreq = makeRuntime({
            1: m => void (m.exports = new Proxy({}, { get: () => () => 1 })),
        });
        wreq("1");
        expect(findByProps("anything")).toBeNull();
    });

    it("waitFor calls back at once for loaded modules and later for new ones", () => {
        const wreq = makeRuntime({
            1: m => void (m.exports = { early: true }),
            2: m => void (m.exports = { late: true }),
        });
        wreq("1");
        const seen: string[] = [];
        waitFor(["early"], () => seen.push("early"));
        const cancel = waitFor(["never"], () => seen.push("never"));
        waitFor(["late"], () => seen.push("late"));
        expect(seen).toEqual(["early"]);
        wreq("2");
        expect(seen).toEqual(["early", "late"]);
        cancel();
    });

    it("wraps factories added after adoption (as chunks do)", () => {
        const wreq = makeRuntime({});
        const seen: unknown[] = [];
        waitFor(["fromChunk"], v => seen.push(v));
        wreq.m["9"] = (m: unknown) => void ((m as { exports: unknown }).exports = { fromChunk: 1 });
        wreq("9");
        expect(seen).toEqual([{ fromChunk: 1 }]);
    });

    it("lazyWebpack throws a clear error until the module exists, then forwards to it", () => {
        let value: { greet(): string } | null = null;
        const lazy = lazyWebpack(() => value, "Greeter");
        expect(() => lazy.greet()).toThrow(/Greeter is not available/);
        value = { greet: () => "hi" };
        expect(lazy.greet()).toBe("hi");
        expect("greet" in lazy).toBe(true);
        expect(Object.keys(lazy)).toEqual(["greet"]);
    });
});

describe("stalled start", () => {
    it("finds React and the Flux dispatcher in the cache when their modules were never seen loading", async () => {
        const { Common, commonsReady, recheckCommons, watchCommons } = await import("../src/core/webpack/common");
        watchCommons();
        const wreq = makeRuntime({ 1: m => void (m.exports = { other: 1 }) });
        wreq("1");
        // Modules that ran outside Vantacord's wrapper: in the cache, never announced.
        const react = { createElement() {}, useEffect() {}, useState() {}, version: "19" };
        const flux = { dispatch() {}, subscribe() {}, unsubscribe() {} };
        must(wreq.c)["7"] = { exports: { default: react } } as never;
        expect(Common.React).toBeUndefined();
        expect(recheckCommons()).toEqual({ foundLate: ["React"], missing: ["FluxDispatcher"] });
        must(wreq.c)["8"] = { exports: flux } as never;
        expect(recheckCommons()).toEqual({ foundLate: ["FluxDispatcher"], missing: [] });
        expect(Common.React).toBe(react);
        await commonsReady;
    });
});

describe("source patches", () => {
    it("replaces text in the matching module, with \\i and $self", () => {
        globalThis.Vantacord = { plugins: { Test: { suffix: () => "-patched" } } };
        addSourcePatches("Test", [
            {
                find: "unique-greeting",
                replacement: { match: /return (\i) ?\+ ?"!"/, replace: 'return $1+"!"+$self.suffix()' },
            },
        ]);
        const wreq = makeRuntime({
            1: m => {
                const word = "unique-greeting";
                m.exports = {
                    greet() {
                        return word + "!";
                    },
                };
            },
        });
        const source = Function.prototype.toString.call(wreq.m["1"]);
        expect(source).not.toContain("-patched");
        const greet = (wreq("1") as { greet(): string }).greet();
        expect(greet).toBe("unique-greeting!-patched");
        expect(patchStatuses()[0]?.applied).toEqual(["1"]);
    });

    it("applies a non-`all` patch once and an `all` patch everywhere", () => {
        addSourcePatches("Test", [
            { find: "marker-x", replacement: { match: /"once"/, replace: '"ONCE"' } },
            { find: "marker-x", replacement: { match: /"every"/, replace: '"EVERY"', all: true } },
        ]);
        const factory = (m: { exports: unknown }) => {
            m.exports = ["marker-x", "once", "every"];
        };
        const wreq = makeRuntime({ 1: factory, 2: factory });
        expect(wreq("1")).toEqual(["marker-x", "ONCE", "EVERY"]);
        expect(wreq("2")).toEqual(["marker-x", "once", "EVERY"]);
    });

    it("matches finds literally, even with regex characters, and stops looking once a patch is done", () => {
        addSourcePatches("Literal", [{ find: "a.b(c)[d]*", replacement: { match: /"x"/, replace: '"X"' } }]);
        addSourcePatches("Later", [{ find: "marker-later", replacement: { match: /"y"/, replace: '"Y"' } }]);
        const wreq = makeRuntime({
            // "aXb(c)[d]*" would match the find if it were read as a regular expression.
            1: m => void (m.exports = ["aXb(c)[d]*", "x"]),
            2: m => void (m.exports = ["a.b(c)[d]*", "x"]),
            3: m => void (m.exports = ["a.b(c)[d]*", "x"]),
            4: m => void (m.exports = ["marker-later", "y"]),
        });
        expect(wreq("1")).toEqual(["aXb(c)[d]*", "x"]);
        expect(wreq("2")).toEqual(["a.b(c)[d]*", "X"]);
        expect(wreq("3")).toEqual(["a.b(c)[d]*", "x"]);
        expect(wreq("4")).toEqual(["marker-later", "Y"]);
    });

    it("finds modules by a regular expression, with \\i and any flags, alongside text finds", () => {
        addSourcePatches("Pattern", [{ find: /marker-\d+-\i/g, replacement: { match: /"x"/, replace: '"X"' } }]);
        addSourcePatches("Caseless", [{ find: /CASELESS/i, replacement: { match: /"y"/, replace: '"Y"' } }]);
        addSourcePatches("Text", [{ find: "plain-text", replacement: { match: /"z"/, replace: '"Z"' } }]);
        const wreq = makeRuntime({
            1: m => void (m.exports = ["marker-x-y", "x"]),
            2: m => void (m.exports = ["marker-12-abc", "x"]),
            3: m => void (m.exports = ["caseless", "y"]),
            4: m => void (m.exports = ["plain-text", "z"]),
        });
        expect(wreq("1")).toEqual(["marker-x-y", "x"]);
        expect(wreq("2")).toEqual(["marker-12-abc", "X"]);
        expect(wreq("3")).toEqual(["caseless", "Y"]);
        expect(wreq("4")).toEqual(["plain-text", "Z"]);
    });

    it("keeps the places of a multi-place patch that compile when another place breaks the module", () => {
        addSourcePatches("Places", [
            { find: "navId:", replacement: { match: /navId:/g, replace: "args:typeof arguments,navId:", all: true } },
        ]);
        const wreq = makeRuntime({
            1: m => {
                // `arguments` is a syntax error in a class field, fine in the object literal below.
                class Menu {
                    props = { navId: "class" };
                }
                m.exports = [{ navId: "plain" }, new Menu().props];
            },
        });
        const [plain, inClass] = wreq("1") as [Record<string, unknown>, Record<string, unknown>];
        expect("args" in plain).toBe(true);
        expect(inClass).toEqual({ navId: "class" });
        expect(patchStatuses()[0]?.applied).toEqual(["1"]);
    });

    it("reruns a throwing patched module unpatched on fresh exports, so fixed getters do not block it", () => {
        addSourcePatches("Late", [
            {
                find: "marker-late",
                replacement: {
                    match: /Object\.assign\(/,
                    replace: '(() => { throw new Error("late"); })(), Object.assign(',
                },
            },
        ]);
        const wreq = makeRuntime({
            1: m => {
                Object.defineProperty(m.exports as object, "x", { get: () => "marker-late", enumerable: true });
                Object.assign(m.exports as object, { y: 2 });
            },
        });
        expect(wreq("1")).toEqual({ x: "marker-late", y: 2 });
    });

    it("skips a patch that breaks the module but keeps the others", () => {
        addSourcePatches("Broken", [
            { find: "marker-y", replacement: { match: /"a"/, replace: '"a" +* syntax error' } },
        ]);
        addSourcePatches("Good", [{ find: "marker-y", replacement: { match: /"b"/, replace: '"B"' } }]);
        const wreq = makeRuntime({ 1: m => void (m.exports = ["marker-y", "a", "b"]) });
        expect(wreq("1")).toEqual(["marker-y", "a", "B"]);
        const [broken, good] = patchStatuses();
        expect(broken?.applied).toEqual([]);
        expect(broken?.error).toBeDefined();
        expect(good?.applied).toEqual(["1"]);
    });

    it("runs the original module when the patched one throws", () => {
        addSourcePatches("Thrower", [
            {
                find: "marker-z",
                replacement: { match: /m\.exports = /, replace: 'throw new Error("boom");m.exports = ' },
            },
        ]);
        const wreq = makeRuntime({
            1: m => {
                m.exports = "marker-z";
            },
        });
        expect(wreq("1")).toBe("marker-z");
    });

    it("keeps the factory's original source visible", () => {
        addSourcePatches("Test", [{ find: "marker-w", replacement: { match: "marker-w", replace: "changed" } }]);
        const original = (m: { exports: unknown }) => void (m.exports = "marker-w");
        const wreq = makeRuntime({ 1: original });
        expect(String(wreq.m["1"])).toBe(String(original));
    });

    it("canonicalizeMatch expands \\i but not an escaped backslash before i", () => {
        const re = canonicalizeMatch(/(\i)\.x|\\i/) as RegExp;
        expect(re.test("abc.x")).toBe(true);
        expect(re.source).toContain("\\\\i");
    });
});
