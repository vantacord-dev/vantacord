// SPDX-License-Identifier: GPL-3.0-or-later

import * as React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { ReactElement } from "react";

import { badgesFor, addProfileBadge } from "../src/core/badges";
import {
    addContextMenuPatch,
    addGlobalContextMenuPatch,
    findGroupChildrenByChildId,
    patchMenuProps,
} from "../src/core/contextmenu";
import {
    canonicalizeMatch,
    patchedCodeAt,
    patchFactory,
    _resetSourcePatches,
    addSourcePatches,
} from "../src/core/patcher/source";
import { _setCommon, Common } from "../src/core/webpack/common";
import contextMenuApi, { nameMenuItems } from "../src/plugins/contextMenuApi";
import badgeApi from "../src/plugins/badgeApi";

declare global {
    var Vantacord: { plugins: Record<string, unknown> } | undefined;
}

const el = (id: string, children?: unknown) => React.createElement("item", { id, key: id }, children as never);

beforeAll(() => _setCommon({ React: React as never }));
beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
    vi.restoreAllMocks();
    _resetSourcePatches();
    globalThis.Vantacord = undefined;
});

describe("context-menu API", () => {
    it("passes copies of the children and the menu's arguments to its patches", () => {
        const original = [el("copy"), el("group", [el("inner")])];
        const remove = addContextMenuPatch("user-context", (children, user) => {
            expect(user).toEqual({ id: "1" });
            findGroupChildrenByChildId("inner", children as never)?.push(el("added"));
            children.push(el("last"));
        });
        const broken = addContextMenuPatch("user-context", () => {
            throw new Error("bad patch");
        });
        const result = patchMenuProps({
            navId: "user-context",
            children: original,
            contextMenuAPIArguments: [{ id: "1" }],
        });
        const children = result.children as ReactElement<{ id: string; children: ReactElement<{ id: string }>[] }>[];
        expect(children.map(c => c.props.id)).toEqual(["copy", "group", "last"]);
        expect(children[1]?.props.children.map(c => c.props.id)).toEqual(["inner", "added"]);
        // Discord's own elements are untouched.
        expect(original).toHaveLength(2);
        expect((original[1] as unknown as ReactElement<{ children: unknown[] }>).props.children).toHaveLength(1);
        remove();
        broken();
        expect(patchMenuProps({ navId: "user-context", children: original }).children).toBe(original);
    });

    it("runs global patches for every menu", () => {
        const seen: string[] = [];
        const remove = addGlobalContextMenuPatch(navId => seen.push(navId));
        patchMenuProps({ navId: "a", children: [] });
        patchMenuProps({ navId: "b", children: [] });
        remove();
        expect(seen).toEqual(["a", "b"]);
    });

    it("its navId patch adds the menu arguments to object literals only", () => {
        const [patch] = contextMenuApi.patches ?? [];
        const r = patch?.replacement;
        const apply = (code: string) =>
            code.replace(canonicalizeMatch(r?.match ?? "") as RegExp, r?.replace as (...a: string[]) => string);
        expect(apply('function f(e){return(0,r.jsx)(M,{navId:"user-context",onClose:e.onClose})}')).toBe(
            'function f(e){return(0,r.jsx)(M,{contextMenuAPIArguments:typeof arguments!=="undefined"?arguments:[],navId:"user-context",onClose:e.onClose})}',
        );
        const destructuring = "function g(e){let{navId:t,children:n}=e;return h(t,n)}";
        expect(apply(destructuring)).toBe(destructuring);
    });

    it("its navId patch gives a menu in a class field its component's props instead of breaking the module", () => {
        addSourcePatches("ContextMenuAPI", (contextMenuApi.patches ?? []).slice(0, 1));
        const source = `(e,t,n)=>{class C{props={id:1};menu=()=>f({navId:"a",x:1});}function g(p){return f({navId:"b",y:2})}function f(o){return o}e.exports={C,g}}`;
        const patched = patchFactory("classMenu", (0, eval)(`0,${source}`) as (...a: unknown[]) => unknown);
        const module = {
            exports: {} as {
                C: new () => { menu(): { contextMenuAPIArguments: unknown[] } };
                g(p: unknown): { contextMenuAPIArguments: unknown[] };
            },
        };
        patched(module, module.exports, () => {});
        expect(new module.exports.C().menu().contextMenuAPIArguments).toEqual([{ id: 1 }]);
        expect([...module.exports.g("p").contextMenuAPIArguments]).toEqual(["p"]);
    });

    it("shows the patched code where an error inside a patched module was thrown", () => {
        addSourcePatches("Broken", [
            { find: "boom", replacement: { match: /return 1/, replace: "return missing.Thing" } },
        ]);
        const patched = patchFactory(
            "crashy",
            (0, eval)(`0,(e,t,n)=>{e.exports=function boom(){return 1}}`) as (...a: unknown[]) => unknown,
        );
        const module = { exports: (() => 0) as () => unknown };
        patched(module, {}, () => {});
        let stack = "";
        try {
            module.exports();
        } catch (error) {
            stack = String((error as Error).stack);
        }
        // V8 may place the error at the statement rather than the identifier; either way it is this spot.
        expect(patchedCodeAt(stack)).toMatch(/^module crashy: 0,\(e,t,n\)=>.*<-- HERE -->.*missing\.Thing\}\}$/);
        expect(patchedCodeAt("Error\n    at f (https://discord.com/x.js:1:2)")).toBeUndefined();
    });

    it("routes a synthetic menu component's props through the API and names its items", () => {
        globalThis.Vantacord = { plugins: { ContextMenuAPI: contextMenuApi } };
        addSourcePatches("ContextMenuAPI", (contextMenuApi.patches ?? []).slice(1));
        // Shaped like Discord's menu module: a component that destructures navId, and an item parser
        // whose first type check sits next to `navigable:`.
        const source = `(e,t,n)=>{function Menu(e){let{navId:t,children:r}=e;return{navId:t,children:r}}function parse(e){if(e.type===a.Sep)return{type:"separator",navigable:!1};if(e.type===a.Item)return{type:"item"};throw Error("Menu API only allows Items")}e.exports={Menu,parse}}`;
        const original = (0, eval)(`0,${source}`) as (...a: unknown[]) => unknown;
        const patched = patchFactory("menu", original);
        const a = { Item: function Item() {}, Sep: function Sep() {} };
        const module = { exports: {} as { Menu(p: unknown): { children: unknown }; parse(p: unknown): unknown } };
        // The factory references `a` as a module-level binding; provide it as a global for this test.
        (globalThis as Record<string, unknown>)["a"] = a;
        patched(module, module.exports, () => {});

        const remove = addContextMenuPatch("x", children => children.push(el("added")));
        expect(
            (module.exports.Menu({ navId: "x", children: [el("own")] }).children as ReactElement<{ id: string }>[]).map(
                c => c.props.id,
            ),
        ).toEqual(["own", "added"]);
        remove();
        expect(Common.Menu["MenuItem"]).toBe(a.Item);
        expect(Common.Menu["MenuSeparator"]).toBe(a.Sep);
        Reflect.deleteProperty(globalThis, "a");
    });

    it("nameMenuItems pairs each type check with the type it returns", () => {
        expect(
            nameMenuItems('if(e.type===a.B)return{type:"checkbox"};if(e.type===a.C)return{type:"unknown"}', "S"),
        ).toBe('S.registerMenuItem("MenuCheckboxItem",a.B)');
    });
});

describe("badge API", () => {
    it("lists the badges a user should see and isolates failing ones", () => {
        const removeA = addProfileBadge({
            id: "a",
            description: "A",
            iconSrc: "https://x/a.png",
            shouldShow: id => id === "1",
        });
        const removeB = addProfileBadge({
            id: "b",
            description: "B",
            iconSrc: "https://x/b.png",
            shouldShow: () => {
                throw new Error("bad badge");
            },
        });
        expect(badgesFor("1")).toEqual([{ id: "vantacord-a", description: "A", icon: "", iconSrc: "https://x/a.png" }]);
        expect(badgesFor("2")).toEqual([]);
        removeA();
        removeB();
    });

    it("its patch adds the badges to a synthetic profile's getBadges()", () => {
        globalThis.Vantacord = { plugins: { BadgeAPI: badgeApi } };
        addSourcePatches("BadgeAPI", badgeApi.patches ?? []);
        const source = `(e)=>{class Profile{constructor(u,b){this.userId=u;this.badges=b}getLegacyUsername(){return null}getBadges(){return[...this.badges]}}e.exports=Profile}`;
        const patched = patchFactory("profile", (0, eval)(`0,${source}`) as (...a: unknown[]) => unknown);
        const module = {
            exports: undefined as unknown as new (u: string, b: unknown[]) => { getBadges(): { id: string }[] },
        };
        patched(module);
        const remove = addProfileBadge({
            id: "dev",
            description: "Dev",
            iconSrc: "https://x/d.png",
            shouldShow: () => true,
        });
        expect(new module.exports("1", [{ id: "staff" }]).getBadges().map(b => b.id)).toEqual([
            "vantacord-dev",
            "staff",
        ]);
        remove();
    });
});
