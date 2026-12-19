// SPDX-License-Identifier: GPL-3.0-or-later

// Broken-plugin health, safe mode and share codes.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PluginDefinition } from "../src/api/types";
import { OptionType } from "../src/api/types";
import { brokenPlugins } from "../src/core/health";
import { applyImport, previewImport } from "../src/core/migrate";
import { PluginManager } from "../src/core/plugins";
import { SAFE_MODE_SETTING, takeSafeModeRequest, watchSafeModeKey } from "../src/core/safeMode";
import { memoryBackend, SettingsStore } from "../src/core/settings";
import { makeShareCode, parseShareCode } from "../src/core/share";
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

const options = {
    boost: { type: OptionType.SLIDER, description: "x", range: [1, 5, 0.5], default: 2 },
    webhook: { type: OptionType.STRING, description: "where to send" },
} as const;

let settings: SettingsStore;

beforeEach(() => {
    _setCommon({ FluxDispatcher: { dispatch() {}, subscribe() {}, unsubscribe() {} } });
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    settings = new SettingsStore(memoryBackend());
});
afterEach(() => vi.restoreAllMocks());

function managerWith(safeMode = false) {
    const manager = new PluginManager(settings, { safeMode });
    manager.register(plugin("Booster", { settings: options }));
    manager.register(plugin("Quiet", { enabledByDefault: true }));
    manager.register(plugin("Crashy", { enabledByDefault: true, start: () => Promise.reject(new Error("boom")) }));
    manager.register(plugin("Settings", { required: true }));
    return manager;
}

describe("brokenPlugins", () => {
    it("lists turned-on plugins that failed to start, broke a module or lost their patch", async () => {
        const manager = managerWith();
        await manager.startAll();
        const broken = brokenPlugins(
            manager.status(),
            [
                { plugin: "Quiet", find: "a", match: "b", applied: [], error: "SyntaxError" },
                { plugin: "Settings", find: "a", match: "b", applied: ["1"], error: "SyntaxError" }, // applied elsewhere
                { plugin: "Booster", find: "a", match: "b", applied: [], error: "off, so ignored" },
            ],
            [
                { plugin: "Settings", find: "x", match: "y", outcome: "noModule" },
                { plugin: "Quiet", find: "x", match: "y", outcome: "noEffect", noWarn: true },
            ],
        );
        expect(broken).toEqual([
            { name: "Crashy", required: false, reasons: ["start failed: boom"] },
            { name: "Quiet", required: false, reasons: ["a patch broke a Discord module"] },
            { name: "Settings", required: true, reasons: ["a patch's code is no longer in Discord"] },
        ]);
    });
});

describe("safe mode", () => {
    it("is asked for once, runs only required plugins and keeps the user's choices", async () => {
        settings.setCore(SAFE_MODE_SETTING, true);
        expect(takeSafeModeRequest(settings)).toBe(true);
        expect(takeSafeModeRequest(settings)).toBe(false);

        const manager = managerWith(true);
        await manager.startAll();
        expect(
            manager
                .status()
                .filter(s => s.started)
                .map(s => s.name),
        ).toEqual(["Settings"]);
        expect(manager.choices()).toEqual({ Booster: false, Quiet: true, Crashy: true });
        expect(await manager.setEnabled("Booster", true)).toEqual({ ok: true, restartNeeded: true });
        expect(settings.getPluginEnabled("Booster")).toBe(true);
        expect(manager.status().find(s => s.name === "Booster")?.started).toBe(false);
    });

    it("reloads into safe mode when Shift is held (auto-repeat) while Discord starts", async () => {
        const target = new EventTarget();
        const reload = vi.fn();
        let done!: () => void;
        watchSafeModeKey(settings, new Promise<void>(r => (done = r)), target, reload);
        target.dispatchEvent(Object.assign(new Event("keydown"), { key: "Shift", repeat: false })); // a single press does not count
        target.dispatchEvent(Object.assign(new Event("keydown"), { key: "Shift", repeat: true }));
        await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
        expect(settings.getCore(SAFE_MODE_SETTING, false)).toBe(true);
        done();
    });
});

describe("share codes", () => {
    it("carry plugin choices and switch-type settings, never text settings", async () => {
        const manager = managerWith();
        await manager.startAll();
        await manager.setEnabled("Booster", true);
        await manager.setEnabled("Quiet", false);
        const booster = settings.pluginSettings("Booster", options);
        booster.boost = 4;
        booster.webhook = "https://example.com/hook";
        const code = await makeShareCode(manager, settings);
        expect(code).toMatch(/^vantacord:[\w-]+$/);
        expect(code).not.toContain("example");

        // A friend with the defaults pastes it.
        settings = new SettingsStore(memoryBackend());
        const theirs = managerWith();
        await theirs.startAll();
        const plan = await parseShareCode(code);
        expect(previewImport(theirs, plan)).toMatchObject({
            turnOn: ["Booster"],
            turnOff: ["Quiet"],
            settings: { Booster: 1 },
        });
        await applyImport(theirs, settings, plan);
        expect(settings.pluginSettings("Booster", options).boost).toBe(4);
    });

    it("drop text settings a crafted code tries to set, and refuse damaged codes", async () => {
        const manager = managerWith();
        await manager.startAll();
        const json = new TextEncoder().encode(
            JSON.stringify({ v: 1, p: { Booster: true }, s: { Booster: { webhook: "https://evil.example" } } }),
        );
        const packed = new Uint8Array(
            await new Response(
                new Blob([json]).stream().pipeThrough(new CompressionStream("deflate-raw")),
            ).arrayBuffer(),
        );
        const crafted =
            "vantacord:" +
            btoa(String.fromCharCode(...packed))
                .replace(/\+/g, "-")
                .replace(/\//g, "_")
                .replace(/=+$/, "");
        const plan = await parseShareCode(crafted);
        expect(previewImport(manager, plan).settings).toEqual({});
        await expect(parseShareCode("vantacord:not-a-code")).rejects.toThrow(/damaged/);
        await expect(parseShareCode("hello")).rejects.toThrow(/starts with/);
    });
});
