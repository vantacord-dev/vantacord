// SPDX-License-Identifier: GPL-3.0-or-later

// Plugin profiles: one-click switching and server rules.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PluginDefinition } from "../src/api/types";
import { _resetSourcePatches } from "../src/core/patcher/source";
import { PluginManager } from "../src/core/plugins";
import {
    deleteProfile,
    isProfileCurrent,
    listProfiles,
    type Profile,
    onServerChange,
    PROFILE_RETURN_SETTING,
    saveProfile,
    setProfileServers,
    startServerRules,
    switchProfile,
} from "../src/core/profiles";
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

const PATCH = { find: "nothing-matches-this", replacement: { match: /x/, replace: "y" } };

function fakeFlux() {
    const handlers = new Map<string, Set<(a: unknown) => void>>();
    return {
        dispatch: (action: { type: string; [key: string]: unknown }) =>
            handlers.get(action.type)?.forEach(h => h(action)),
        subscribe: (type: string, h: (a: unknown) => void) =>
            void (handlers.get(type) ?? handlers.set(type, new Set()).get(type))?.add(h),
        unsubscribe: (type: string, h: (a: unknown) => void) => void handlers.get(type)?.delete(h),
    };
}

let settings: SettingsStore;
let manager: PluginManager;
let flux: ReturnType<typeof fakeFlux>;

beforeEach(async () => {
    _resetSourcePatches();
    flux = fakeFlux();
    _setCommon({ FluxDispatcher: flux });
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    settings = new SettingsStore(memoryBackend());
    manager = new PluginManager(settings);
    manager.register(plugin("Base"));
    manager.register(plugin("Fancy", { dependencies: ["Base"] }));
    manager.register(plugin("Live"));
    manager.register(plugin("Patchy", { patches: [PATCH] }));
    manager.register(plugin("Core", { required: true }));
    settings.setPluginEnabled("Fancy", true);
    settings.setPluginEnabled("Patchy", true);
    manager.applyPatches();
    await manager.startAll();
});

afterEach(() => vi.restoreAllMocks());

const on = () =>
    manager
        .status()
        .filter(s => s.started)
        .map(s => s.name)
        .sort();

describe("plugin profiles", () => {
    it("saves the current choices and switches back to them in one go", async () => {
        saveProfile(settings, manager, "  Gaming ");
        expect(listProfiles(settings)).toEqual([
            { name: "Gaming", plugins: { Base: false, Fancy: true, Live: false, Patchy: true }, servers: [] },
        ]);

        // Change everything: Fancy must stop before Base can, and Patchy only switches on reload.
        await manager.setEnabled("Fancy", false);
        await manager.setEnabled("Live", true);
        await manager.setEnabled("Patchy", false);
        saveProfile(settings, manager, "Work");
        expect(isProfileCurrent(manager, listProfiles(settings)[0] as Profile)).toBe(false);

        const result = await switchProfile(settings, manager, "Gaming");
        expect(result.failed).toEqual([]);
        // Patchy was only waiting for a reload to turn off: turning it back on starts it again at once.
        expect(result.changed.sort()).toEqual(["Fancy", "Live", "Patchy"]);
        expect(result.restartNeeded).toEqual([]);
        expect(on()).toEqual(["Base", "Core", "Fancy", "Patchy"]);
        expect(isProfileCurrent(manager, listProfiles(settings)[0] as Profile)).toBe(true);

        // Back to Work: Fancy stops before Base, which nothing else needs.
        const back = await switchProfile(settings, manager, "Work");
        expect(back.restartNeeded).toEqual(["Patchy"]);
        // Base was started for Fancy and keeps running until a reload, as dependencies always do.
        expect(on()).toEqual(["Base", "Core", "Live"]);
        expect(() => saveProfile(settings, manager, "")).toThrow(/1 to 40/);
        deleteProfile(settings, "Work");
        expect(listProfiles(settings).map(p => p.name)).toEqual(["Gaming"]);
    });

    it("server rules switch live plugins only, and go back when leaving", async () => {
        await manager.setEnabled("Live", false);
        saveProfile(settings, manager, "Usual");
        await manager.setEnabled("Live", true);
        await manager.setEnabled("Patchy", false); // a reload-needing plugin in the rule
        saveProfile(settings, manager, "Quiet");
        setProfileServers(settings, "Quiet", ["111111111111", "not-an-id"]);
        await switchProfile(settings, manager, "Usual");
        expect(listProfiles(settings).find(p => p.name === "Quiet")?.servers).toEqual(["111111111111"]);
        expect(on()).toEqual(["Base", "Core", "Fancy", "Patchy"]);

        const into = await onServerChange(settings, manager, "111111111111");
        expect(into?.changed).toEqual(["Live"]);
        expect(into?.skipped).toEqual(["Patchy"]);
        expect(on()).toContain("Live");
        expect(settings.core[PROFILE_RETURN_SETTING]).toMatchObject({ profile: "Quiet" });
        // Staying in the rule's servers does nothing more.
        expect(await onServerChange(settings, manager, "111111111111")).toBeNull();

        const out = await onServerChange(settings, manager, null);
        expect(out?.changed).toEqual(["Live"]);
        expect(on()).not.toContain("Live");
        expect(settings.core[PROFILE_RETURN_SETTING]).toBeNull();
        expect(await onServerChange(settings, manager, "222222222222")).toBeNull();
    });

    it("follows Discord's channel changes, in order", async () => {
        saveProfile(settings, manager, "Usual");
        await manager.setEnabled("Live", true);
        saveProfile(settings, manager, "Rule");
        setProfileServers(settings, "Rule", ["333333333333"]);
        await switchProfile(settings, manager, "Usual");

        const stop = startServerRules(settings, manager);
        flux.dispatch({ type: "CHANNEL_SELECT", guildId: "333333333333" });
        flux.dispatch({ type: "CHANNEL_SELECT", guildId: null });
        flux.dispatch({ type: "CHANNEL_SELECT", guildId: "333333333333" });
        await vi.waitFor(() => expect(on()).toContain("Live"));
        stop();
        flux.dispatch({ type: "CHANNEL_SELECT", guildId: null });
        await new Promise(r => setTimeout(r, 20));
        expect(on()).toContain("Live");
    });
});
