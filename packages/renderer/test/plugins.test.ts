// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PluginDefinition } from "../src/api/types";
import { PatchHelper } from "../src/core/patcher";
import { _resetSourcePatches, patchStatuses } from "../src/core/patcher/source";
import { PluginManager, validatePlugin } from "../src/core/plugins";
import { memoryBackend, SettingsStore } from "../src/core/settings";
import { _setCommon } from "../src/core/webpack/common";

function plugin(name: string, extra: Partial<PluginDefinition> = {}): PluginDefinition {
    return {
        name,
        description: `${name} plugin`,
        authors: ["Test"],
        dependencies: [],
        required: false,
        start() {},
        stop() {},
        ...extra,
    };
}

function fakeFlux() {
    const handlers = new Map<string, Set<(a: unknown) => void>>();
    return {
        handlers,
        dispatch: (action: { type: string }) => handlers.get(action.type)?.forEach(h => h(action)),
        subscribe: (type: string, h: (a: unknown) => void) =>
            void (handlers.get(type) ?? handlers.set(type, new Set()).get(type))?.add(h),
        unsubscribe: (type: string, h: (a: unknown) => void) => void handlers.get(type)?.delete(h),
    };
}

let flux: ReturnType<typeof fakeFlux>;
let settings: SettingsStore;

beforeEach(() => {
    _resetSourcePatches();
    flux = fakeFlux();
    _setCommon({ FluxDispatcher: flux });
    settings = new SettingsStore(memoryBackend());
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "info").mockImplementation(() => {});
});

afterEach(() => vi.restoreAllMocks());

describe("plugin manager", () => {
    it("validates definitions", () => {
        expect(validatePlugin(plugin("Good"))).toEqual([]);
        expect(validatePlugin({ ...plugin("bad name"), authors: [] })).toEqual([
            "name must be letters and digits, starting with a letter",
            "needs at least one author",
        ]);
        expect(validatePlugin({ ...plugin("Net"), hosts: ["api.example.com", ""] })).toEqual([
            "hosts must be a list of host names",
        ]);
        const manager = new PluginManager(settings);
        expect(manager.register(plugin("Dup"))).toBe(true);
        expect(manager.register(plugin("Dup"))).toBe(false);
    });

    it("runs required, enabled-by-default and user-enabled plugins with their dependencies first", () => {
        const manager = new PluginManager(settings);
        manager.register(plugin("Off"));
        manager.register(plugin("Base"));
        manager.register(plugin("Feature", { dependencies: ["Base"] }));
        manager.register(plugin("Core", { required: true }));
        manager.register(plugin("Default", { enabledByDefault: true }));
        settings.setPluginEnabled("Feature", true);
        expect(manager.resolve()).toEqual(["Base", "Feature", "Core", "Default"]);
    });

    it("leaves out plugins with missing dependencies or cycles", () => {
        const manager = new PluginManager(settings);
        manager.register(plugin("Lonely", { dependencies: ["Ghost"], required: true }));
        manager.register(plugin("A", { dependencies: ["B"], required: true }));
        manager.register(plugin("B", { dependencies: ["A"] }));
        expect(manager.resolve()).toEqual([]);
        const errors = Object.fromEntries(manager.status().map(s => [s.name, s.error]));
        expect(errors["Lonely"]).toMatch(/Ghost, which is not installed/);
        expect(errors["A"]).toMatch(/cycle: A -> B -> A|dependency B cannot run/);
    });

    it("isolates a failing start and cleans up what it set up", async () => {
        const target = { value: () => 1 };
        const manager = new PluginManager(settings);
        manager.register(
            plugin("Broken", {
                required: true,
                flux: { MESSAGE_CREATE: () => {} },
                start() {
                    PatchHelper.for("Broken").instead(target, "value", () => 2);
                    throw new Error("nope");
                },
            }),
        );
        const handled: unknown[] = [];
        manager.register(plugin("Fine", { required: true, flux: { MESSAGE_CREATE: a => handled.push(a) } }));
        await manager.startAll();

        const status = Object.fromEntries(manager.status().map(s => [s.name, s]));
        expect(status["Broken"]?.started).toBe(false);
        expect(status["Broken"]?.error).toMatch(/start failed: nope/);
        expect(status["Fine"]?.started).toBe(true);
        expect(target.value()).toBe(1);
        expect(flux.handlers.get("MESSAGE_CREATE")?.size).toBe(1);
        flux.dispatch({ type: "MESSAGE_CREATE" });
        expect(handled).toHaveLength(1);
    });

    it("isolates throwing flux handlers and removes them on stop", async () => {
        const manager = new PluginManager(settings);
        manager.register(
            plugin("Noisy", {
                required: true,
                flux: {
                    PING: () => {
                        throw new Error("handler");
                    },
                },
            }),
        );
        await manager.startAll();
        expect(() => flux.dispatch({ type: "PING" })).not.toThrow();
        await manager.stop("Noisy");
        expect(flux.handlers.get("PING")?.size).toBe(0);
    });

    it("enables and disables at run time; plugins with patches need a restart", async () => {
        const manager = new PluginManager(settings);
        const started = vi.fn();
        manager.register(plugin("Live", { start: started }));
        manager.register(plugin("Patched", { patches: [{ find: "x", replacement: { match: "x", replace: "y" } }] }));
        manager.register(plugin("Needed", { required: true }));
        manager.applyPatches();
        expect(patchStatuses()).toEqual([]);

        expect(await manager.setEnabled("Live", true)).toEqual({ ok: true, restartNeeded: false });
        expect(started).toHaveBeenCalledOnce();
        expect(await manager.setEnabled("Patched", true)).toEqual({ ok: true, restartNeeded: true });
        expect(await manager.setEnabled("Patched", false)).toEqual({ ok: true, restartNeeded: false });
        expect(await manager.setEnabled("Needed", false)).toMatchObject({ ok: false, error: "Needed is required" });
        expect(settings.getPluginEnabled("Live")).toBe(true);
    });

    it("will not disable a plugin others depend on, and stops dependents first", async () => {
        const order: string[] = [];
        const manager = new PluginManager(settings);
        manager.register(plugin("Base", { stop: () => void order.push("Base") }));
        manager.register(plugin("Top", { dependencies: ["Base"], required: true, stop: () => void order.push("Top") }));
        await manager.startAll();
        expect(await manager.setEnabled("Base", false)).toMatchObject({ ok: false, error: "Top depends on it" });
        await manager.stop("Base");
        expect(order).toEqual(["Top", "Base"]);
    });

    it("reload stops and starts again", async () => {
        const calls: string[] = [];
        const manager = new PluginManager(settings);
        manager.register(
            plugin("R", { required: true, start: () => void calls.push("start"), stop: () => void calls.push("stop") }),
        );
        await manager.startAll();
        await manager.reload("R");
        expect(calls).toEqual(["start", "stop", "start"]);
    });
});
