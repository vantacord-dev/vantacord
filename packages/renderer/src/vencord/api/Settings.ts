// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's version of Vencord's @api/Settings for ported plugins. A plugin's settings live in
// Vantacord's settings file under plugins.<Name>, the same shape Vencord uses; this exposes them the
// way Vencord's API does (store, plain, use, defaults on first read, onChange). The definePluginSettings
// body and the migrate helpers follow Vencord's src/api/Settings.ts (GPL-3.0-or-later, Copyright (c)
// 2022 Vendicated and contributors).

import type { DefinedSettings, SettingsChecks, SettingsDefinition } from "@utils/types";
import { OptionType } from "@utils/types";

import { logger } from "../../core/logger";
import { activeSettings } from "../../core/settings";
import { React } from "../../core/ui/react";

const log = logger.child("VencordSettings");

/** Settings definitions by plugin name, registered by the adapter, for defaults. */
export const definitions = new Map<string, SettingsDefinition>();

type Json = Record<string, unknown>;

function defaultFor(def: SettingsDefinition[string] | undefined): unknown {
    if (!def) return undefined;
    if ("default" in def) return (def as { default?: unknown }).default;
    if (def.type === OptionType.SELECT) return (def.options as unknown as { value: unknown; default?: boolean }[]).find(o => o.default)?.value;
    return undefined;
}

const proxies = new WeakMap<object, object>();

/** A proxy that saves the plugin's settings whenever anything in them changes, at any depth. */
function deepProxy<T extends object>(target: T, plugin: string, top: boolean): T {
    const cached = proxies.get(target);
    if (cached) return cached as T;
    const proxy = new Proxy(target, {
        get(t, key, receiver) {
            let value = Reflect.get(t, key, receiver) as unknown;
            if (value === undefined && top && typeof key === "string") {
                const fallback = defaultFor(definitions.get(plugin)?.[key]);
                if (fallback !== undefined) {
                    // Vencord stores defaults on first read, so objects and arrays can be changed in place.
                    value = typeof fallback === "object" && fallback !== null ? structuredClone(fallback) : fallback;
                    Reflect.set(t, key, value);
                }
            }
            return typeof value === "object" && value !== null ? deepProxy(value, plugin, false) : value;
        },
        set(t, key, value: unknown) {
            const old = Reflect.get(t, key) as unknown;
            const done = Reflect.set(t, key, value);
            // onChange is called by the adapter's settings watcher, for changes from anywhere.
            if (old !== value) activeSettings().markPluginChanged(plugin);
            return done;
        },
        deleteProperty(t, key) {
            const done = Reflect.deleteProperty(t, key);
            activeSettings().markPluginChanged(plugin);
            return done;
        },
    });
    proxies.set(target, proxy);
    return proxy;
}

/** A plugin's settings object, as Vencord's Settings.plugins[name]. */
export function pluginStore(name: string): Json {
    return deepProxy(activeSettings().pluginData(name) as Json, name, true);
}

// Vencord's notification settings, kept like a plugin's under this name, with Vencord's defaults.
const NOTIFICATIONS = "VencordNotifications";
definitions.set(NOTIFICATIONS, {
    timeout: { type: OptionType.NUMBER, description: "", default: 5000 },
    position: { type: OptionType.STRING, description: "", default: "bottom-right" },
    useNative: { type: OptionType.STRING, description: "", default: "not-focused" },
    logLimit: { type: OptionType.NUMBER, description: "", default: 50 },
} as SettingsDefinition);

/** Vencord's Settings: plugin settings and notification settings. */
export const Settings = {
    plugins: new Proxy({} as Record<string, Json>, { get: (_, name) => (typeof name === "string" ? pluginStore(name) : undefined) }),
    get notifications() {
        return pluginStore(NOTIFICATIONS) as { timeout: number; position: "top-right" | "bottom-right"; useNative: "always" | "never" | "not-focused"; logLimit: number };
    },
};

/**
 * Vencord's PlainSettings, for migrations that run while modules load. Before Vantacord's settings
 * are loaded there is nothing to migrate (Vantacord never had Vencord's older layouts), so it reads
 * as empty.
 */
export const PlainSettings = {
    plugins: new Proxy({} as Record<string, any>, {
        get: (_, name) => (typeof name === "string" && settingsLoaded() ? activeSettings().pluginData(name) : undefined),
    }),
};

/** Vencord's SettingsStore: only markAsChanged, which saves every plugin's settings. */
export const SettingsStore = {
    markAsChanged(): void {
        if (!settingsLoaded()) return;
        for (const name of Object.keys((activeSettings().snapshot()["plugins"] ?? {}) as object)) activeSettings().markPluginChanged(name);
    },
};

function settingsLoaded(): boolean {
    try {
        activeSettings();
        return true;
    } catch {
        return false;
    }
}

function usePluginSettings(name: string): Json {
    const store = activeSettings();
    React.useSyncExternalStore(
        listener => store.subscribe(`plugins.${name}`, listener),
        () => store.version,
    );
    return pluginStore(name);
}

/** A free-form object kept under `key` in an API plugin's settings, created on first use. */
function apiData(plugin: string, key: string): Record<string, { enabled?: boolean }> {
    const store = pluginStore(plugin);
    if (typeof store[key] !== "object" || store[key] === null) store[key] = {};
    return store[key] as Record<string, { enabled?: boolean }>;
}

/**
 * Vencord's useSettings, for the only core settings ported code reads: which chat bar and message
 * popover buttons are hidden. They are kept with the API plugin that shows those buttons.
 */
export function useSettings(_paths?: string[]) {
    usePluginSettings("ChatInputButtonAPI");
    usePluginSettings("MessagePopoverAPI");
    usePluginSettings(NOTIFICATIONS);
    return {
        uiElements: {
            chatBarButtons: apiData("ChatInputButtonAPI", "buttons"),
            messagePopoverButtons: apiData("MessagePopoverAPI", "buttons"),
        },
        notifications: Settings.notifications,
        plugins: Settings.plugins,
    };
}

export function definePluginSettings<
    Def extends SettingsDefinition,
    Checks extends SettingsChecks<Def>,
    PrivateSettings extends object = {},
>(def: Def, checks?: Checks) {
    if (checks) {
        for (const [name, check] of Object.entries(checks)) {
            Object.assign(def[name] as object, check);
        }
    }

    const definedSettings: DefinedSettings<Def, PrivateSettings> = {
        get store() {
            if (!definedSettings.pluginName) throw new Error("Cannot access settings before plugin is initialized");
            return pluginStore(definedSettings.pluginName) as any;
        },
        get plain() {
            if (!definedSettings.pluginName) throw new Error("Cannot access settings before plugin is initialized");
            return activeSettings().pluginData(definedSettings.pluginName) as any;
        },
        // The keys argument narrows re-renders in Vencord; here any change to the plugin re-renders.
        use: (_settings?: unknown) => usePluginSettings(definedSettings.pluginName) as any,
        def,
        pluginName: "",

        withPrivateSettings<T extends object>() {
            return this as DefinedSettings<Def, T>;
        },
    };

    return definedSettings;
}

const pending: (() => void)[] = [];

/** Runs (or queues until settings load) a settings migration; plugins call these while their module loads. */
function whenReady(run: () => void): void {
    try {
        activeSettings();
    } catch {
        pending.push(run);
        return;
    }
    run();
}

export function runPendingMigrations(): void {
    for (const run of pending.splice(0)) run();
}

export function migratePluginSettings(name: string, ...oldNames: string[]) {
    whenReady(() => {
        const plugins = (activeSettings().snapshot()["plugins"] ?? {}) as Record<string, Json>;
        if (name in plugins) return;
        for (const oldName of oldNames) {
            if (!(oldName in plugins)) continue;
            log.info(`Migrating settings from old name ${oldName} to ${name}`);
            const from = activeSettings().pluginData(oldName);
            Object.assign(activeSettings().pluginData(name), from);
            for (const key of Object.keys(from)) Reflect.deleteProperty(from, key);
            activeSettings().markPluginChanged(name);
            break;
        }
    });
}

export function migratePluginSetting(pluginName: string, oldSetting: string, newSetting: string) {
    whenReady(() => {
        const settings = activeSettings().pluginData(pluginName);
        if (!Object.hasOwn(settings, oldSetting) || Object.hasOwn(settings, newSetting)) return;
        settings[newSetting] = settings[oldSetting] ?? null;
        Reflect.deleteProperty(settings, oldSetting);
        activeSettings().markPluginChanged(pluginName);
    });
}
