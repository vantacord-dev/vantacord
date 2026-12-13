// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import { ChatBarButtonMap } from "@api/ChatButtons";
import { definePluginSettings, migratePluginSettings, runPendingMigrations } from "@api/Settings";
import { OptionType } from "@utils/types";
import { _resolveReady } from "@webpack";
import { afterEach, beforeAll, describe, expect, it } from "vitest";

import type { PluginDefinition } from "../src/api/types";
import { validatePlugin } from "../src/core/plugins";
import { activeSettings, memoryBackend, setActiveSettings, SettingsStore } from "../src/core/settings";
import { applyGroup, fromVencord } from "../src/vencord/adapter";

type Demo = PluginDefinition & Record<string, any>;

function demo(log: unknown[]) {
    const settings = definePluginSettings({
        flag: {
            type: OptionType.BOOLEAN,
            description: "Flag",
            default: true,
            onChange: (v: boolean) => log.push(["flag", v]),
        },
        mode: {
            type: OptionType.SELECT,
            description: "Mode",
            options: [
                { label: "X", value: "x", default: true },
                { label: "Y", value: "y" },
            ],
        },
        data: { type: OptionType.CUSTOM, default: { list: [] as number[] } },
        zoom: { type: OptionType.SLIDER, description: "Zoom", markers: [1, 2, 5], default: 2, stickToMarkers: true },
        secret: { type: OptionType.STRING, description: "Hidden", default: "", hidden: true },
    });
    return fromVencord({
        name: "Demo",
        description: "A Vencord-style plugin",
        authors: [{ name: "Someone", id: 1n }],
        settings,
        patches: [
            {
                find: "abc",
                predicate: () => true,
                replacement: [
                    { match: /a/, replace: "b" },
                    { match: /c/, replace: "d", predicate: () => false },
                ],
            },
        ],
        chatBarButton: { render: () => null, icon: () => null },
        contextMenus: { message() {} },
        flux: {
            EVENT(this: unknown) {
                log.push(["flux this", this]);
            },
        },
        start() {
            log.push("start");
        },
        stop() {
            log.push("stop");
        },
    } as never) as Demo;
}

// Discord has connected: Vencord plugins start right away (see vencordStart.test.ts for before).
beforeAll(async () => {
    _resolveReady();
    await Promise.resolve();
});

describe("Vencord plugins in Vantacord", () => {
    afterEach(() => setActiveSettings(undefined));

    it("become valid Vantacord plugins with Vencord's feature dependencies", () => {
        setActiveSettings(new SettingsStore(memoryBackend()));
        const p = demo([]);
        expect(validatePlugin(p)).toEqual([]);
        expect(p.authors).toEqual(["Someone"]);
        expect(p.dependencies).toEqual(expect.arrayContaining(["ChatInputButtonAPI", "ContextMenuAPI"]));
        expect(p.required).toBe(false);
        // Each replacement becomes its own patch; patch-wide and own predicates both apply.
        expect(p.patches?.map(x => [x.find, String(x.replacement.match), x.replacement.predicate?.()])).toEqual([
            ["abc", "/a/", true],
            ["abc", "/c/", false],
        ]);
        // The settings page sees controls only: no data (CUSTOM) or hidden options.
        expect(Object.keys(p.settings ?? {})).toEqual(["flag", "mode", "zoom"]);
        expect((p.settings as Record<string, { range?: number[] }>)["zoom"]?.range).toEqual([1, 5, 1]);
    });

    it("keep Vencord's settings behaviour: defaults on first read, saved deep changes, onChange", async () => {
        const store = new SettingsStore(memoryBackend());
        setActiveSettings(store);
        const log: unknown[] = [];
        const p = demo(log);
        const s = (p.settings as unknown as { store: Record<string, any> }).store;
        expect(s["flag"]).toBe(true);
        expect(s["mode"]).toBe("x");

        const before = store.version;
        s["data"].list.push(7);
        expect(store.version).toBeGreaterThan(before);
        expect(store.pluginData("Demo")["data"]).toEqual({ list: [7] });

        await p.start();
        s["flag"] = false; // from the plugin
        store.pluginData("Demo")["flag"] = true; // from the settings page
        store.markPluginChanged("Demo");
        expect(log.filter(e => Array.isArray(e) && e[0] === "flag")).toEqual([
            ["flag", false],
            ["flag", true],
        ]);
        p.stop();
    });

    it("register and remove their features on start and stop, with Vencord's `this` for flux", async () => {
        setActiveSettings(new SettingsStore(memoryBackend()));
        const log: unknown[] = [];
        const p = demo(log);
        await p.start();
        expect(log).toContain("start");
        expect(ChatBarButtonMap.has("Demo")).toBe(true);
        p.flux?.["EVENT"]?.();
        expect(log).toContainEqual(["flux this", p]);
        p.stop();
        expect(log).toContain("stop");
        expect(ChatBarButtonMap.has("Demo")).toBe(false);
    });

    it("fail to start when an async start() rejects, registering nothing", async () => {
        setActiveSettings(new SettingsStore(memoryBackend()));
        const p = fromVencord({
            name: "Broken",
            description: "",
            authors: [],
            chatBarButton: { render: () => null, icon: () => null },
            async start() {
                throw new Error("no");
            },
        } as never) as Demo;
        await expect(p.start()).rejects.toThrow("no");
        expect(ChatBarButtonMap.has("Broken")).toBe(false);
    });

    it("run settings migrations once settings are loaded", () => {
        setActiveSettings(undefined);
        migratePluginSettings("NewName", "OldName");
        setActiveSettings(
            new SettingsStore(memoryBackend({ version: 1, plugins: { OldName: { enabled: true, a: 1 } } })),
        );
        runPendingMigrations();
        expect(activeSettings().pluginData("NewName")).toEqual({ enabled: true, a: 1 });
    });
});

describe("Vencord group patches", () => {
    const group = [
        { match: /let (\i)=1/, replace: "let $1=2" },
        { match: /return (\i)/, replace: "return $1+$self.extra" },
    ];

    it("applies every replacement in order", () => {
        expect(applyGroup("let a=1;return a", group)).toBe("let a=2;return a+$self.extra");
    });

    it("applies none when one replacement finds nothing", () => {
        expect(applyGroup("let a=1;yield a", group)).toBe("let a=1;yield a");
    });
});

describe("Vencord finders", () => {
    it("skip modules whose exports answer every property", async () => {
        const Webpack = await import("@webpack");
        const cache: Record<string, { exports: unknown }> = {
            1: { exports: new Proxy({}, { get: (_t, key) => (key === Symbol.toStringTag ? undefined : () => 1) }) },
            2: { exports: { connectStores() {} } },
        };
        Webpack._initWebpack({ c: cache } as never);
        expect(Webpack.findByProps("connectStores")).toBe(cache["2"]?.exports);
    });

    it("skip Discord's translation Proxy even as a fixed (non-configurable) export", async () => {
        const Webpack = await import("@webpack");
        const messages = new Proxy(
            {},
            { get: (_t, key) => (key === Symbol.toStringTag ? "IntlMessagesProxy" : () => 1) },
        );
        const exports = {};
        Object.defineProperty(exports, "t", { get: () => messages, enumerable: true });
        const cache: Record<string, { exports: unknown }> = { 1: { exports }, 2: { exports: { connectStores() {} } } };
        Webpack._initWebpack({ c: cache } as never);
        Webpack._blacklistBadModules(cache as never, exports as never, "1");
        expect(Webpack.findByProps("connectStores")).toBe(cache["2"]?.exports);
        expect(Webpack.find(m => typeof m?.keys === "function")).toBeNull();
    });
});
