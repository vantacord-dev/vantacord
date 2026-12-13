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

    it("skips a runtime that maps every chunk to one file (libdiscore's) and adopts the next", () => {
        const libdiscore = makeRuntime({}, "/assets/", () => "82c4e62d568909e1.js");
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
