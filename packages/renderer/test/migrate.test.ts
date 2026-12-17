// SPDX-License-Identifier: GPL-3.0-or-later

// Moving from Vencord, Equicord or BetterDiscord: only the picked file, only what fits.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PluginDefinition } from "../src/api/types";
import { OptionType } from "../src/api/types";
import { applyImport, parseImport, previewImport } from "../src/core/migrate";
import { PluginManager } from "../src/core/plugins";
import { memoryBackend, SettingsStore } from "../src/core/settings";
import { _setCommon } from "../src/core/webpack/common";

const plugin = (name: string, extra: Partial<PluginDefinition> = {}): PluginDefinition => ({
    name,
    description: `${name} plugin`,
    authors: ["Test"],
    dependencies: [],
    required: false,
    start() {},
    stop() {},
    ...extra,
});

let settings: SettingsStore;
let manager: PluginManager;

beforeEach(async () => {
    _setCommon({ FluxDispatcher: { dispatch() {}, subscribe() {}, unsubscribe() {} } });
    vi.spyOn(console, "info").mockImplementation(() => {});
    settings = new SettingsStore(memoryBackend());
    manager = new PluginManager(settings);
    manager.register(
        plugin("VolumeBooster", {
            settings: {
                multiplier: { type: OptionType.SLIDER, description: "x", range: [1, 5, 0.5], default: 2 },
                mode: {
                    type: OptionType.SELECT,
                    description: "m",
                    options: [
                        { label: "A", value: "a", default: true },
                        { label: "B", value: "b" },
                    ],
                },
            },
        }),
    );
    manager.register(plugin("SilentTyping", { enabledByDefault: true }));
    manager.register(plugin("BetterFolders"));
    manager.register(plugin("Settings", { required: true }));
    await manager.startAll();
});

afterEach(() => vi.restoreAllMocks());

function css() {
    let stored = "body { color: red; }";
    return { get: async () => stored, set: async (v: string) => void (stored = v), now: () => stored };
}

describe("import from other mods", () => {
    const vencordExport = JSON.stringify({
        settings: {
            autoUpdate: true,
            plugins: {
                VolumeBooster: { enabled: true, multiplier: 4, mode: "zzz", sneaky: "x" },
                SilentTyping: { enabled: false },
                Settings: { enabled: false },
                FakeNitro: { enabled: true },
                NotOn: { enabled: false },
            },
        },
        quickCss: ".x { display: none; }",
        // Vencord keeps its cloud-sync secret here: it must never be stored anywhere.
        dataStore: { Vencord_cloudSecret: "TOP-SECRET-VALUE" },
    });

    it("shows what a Vencord export would change, then carries over only what fits", async () => {
        const plan = parseImport("vencord-settings-backup.json", vencordExport);
        expect(plan.source).toBe("Vencord");
        expect(previewImport(manager, plan)).toEqual({
            turnOn: ["VolumeBooster"],
            turnOff: ["SilentTyping"],
            settings: { VolumeBooster: 1 },
            missing: ["FakeNitro"],
            cssBytes: 21,
            cssImports: [],
        });

        const quick = css();
        const report = await applyImport(manager, settings, plan, quick);
        expect(report.settingsImported).toBe(1);
        expect(report.changed.sort()).toEqual(["SilentTyping", "VolumeBooster"]);
        expect(report.cssAdded).toBe(true);
        expect(settings.pluginData("VolumeBooster")).toEqual({ enabled: true, multiplier: 4 });
        expect(manager.choices()).toMatchObject({ VolumeBooster: true, SilentTyping: false });
        expect(quick.now()).toBe("body { color: red; }\n\n/* Imported from Vencord */\n.x { display: none; }\n");
        expect(JSON.stringify(settings.snapshot())).not.toContain("TOP-SECRET");
        expect(JSON.stringify(plan)).not.toContain("TOP-SECRET");

        // Importing the same file again changes nothing and does not add the CSS twice.
        const again = await applyImport(manager, settings, parseImport("x.json", vencordExport), quick);
        expect(again.changed).toEqual([]);
        expect(again.cssAdded).toBe(false);
    });

    it("reads BetterDiscord's plugins.json by name and CSS files as QuickCSS", async () => {
        const plan = parseImport("plugins.json", JSON.stringify({ "better-folders": true, Unknown: true }));
        expect(previewImport(manager, plan)).toMatchObject({ turnOn: ["BetterFolders"], missing: ["Unknown"] });
        await applyImport(manager, settings, plan);
        expect(manager.choices()["BetterFolders"]).toBe(true);

        const theme = parseImport(
            "Midnight.theme.css",
            "/** @name Midnight */\n@import url('https://refact0r.github.io/midnight-discord/build/midnight.css');",
        );
        expect(previewImport(manager, theme).cssImports).toEqual(["refact0r.github.io"]);
    });

    it("refuses files it does not understand, and changes nothing when the CSS does not fit", async () => {
        expect(() => parseImport("a.json", "not json")).toThrow(/not JSON or CSS/);
        expect(() => parseImport("a.json", JSON.stringify({ hello: "world" }))).toThrow(/does not look like/);
        expect(() => parseImport("a.css", "   ")).toThrow(/empty/);

        const huge = parseImport(
            "big.json",
            JSON.stringify({
                settings: { plugins: { BetterFolders: { enabled: true } } },
                quickCss: "a".repeat(1024 * 1024),
            }),
        );
        await expect(applyImport(manager, settings, huge, css())).rejects.toThrow(/larger than 1 MiB/);
        expect(manager.choices()["BetterFolders"]).toBe(false);
    });
});
