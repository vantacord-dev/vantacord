// SPDX-License-Identifier: GPL-3.0-or-later

// Plugin profiles: named sets of plugin on/off choices, switched in one click. A profile can also name
// servers: opening one of them switches to the profile's plugins, and leaving goes back. Those automatic
// switches only touch plugins that switch without a reload (ones with no source patches); reloading Discord
// on every server change would be worse than the feature.
//
// Stored in core settings:
//   "profiles":      { "<name>": { "plugins": { "<Plugin>": bool }, "servers": ["<guild id>"] } }
//   "activeProfile": "<name>"   the profile last switched to by hand
//   "profileReturn": { "plugins": {...}, "profile": "<name>" }   while a server rule is in effect: what to go back to

import type { JsonObject, JsonValue } from "@vantacord/shared";

import { logger } from "../logger";
import type { PluginManager } from "../plugins";
import type { SettingsStore } from "../settings";
import { findStore } from "../webpack";
import { Common } from "../webpack/common";

const log = logger.child("Profiles");

export const PROFILES_SETTING = "profiles";
export const ACTIVE_PROFILE_SETTING = "activeProfile";
export const PROFILE_RETURN_SETTING = "profileReturn";
/** 1 to 40 characters, none of them control characters. */
export const PROFILE_NAME = {
    test: (name: string) => name.length >= 1 && name.length <= 40 && ![...name].some(c => c < " "),
};
const SNOWFLAKE = /^\d{5,25}$/;

export interface Profile {
    name: string;
    plugins: Record<string, boolean>;
    servers: string[];
}

export interface SwitchResult {
    /** Plugins switched on or off now. */
    changed: string[];
    /** Switched, but only after Discord reloads. */
    restartNeeded: string[];
    /** Left alone because they need a reload and this switch was automatic. */
    skipped: string[];
    failed: { name: string; error: string }[];
}

const isObject = (v: unknown): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v);

function booleans(value: JsonValue | undefined): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    if (isObject(value)) for (const [k, v] of Object.entries(value)) if (typeof v === "boolean") out[k] = v;
    return out;
}

/** The saved profiles, sorted by name; malformed entries are skipped. */
export function listProfiles(settings: SettingsStore): Profile[] {
    const raw = settings.core[PROFILES_SETTING];
    if (!isObject(raw)) return [];
    return Object.entries(raw)
        .filter(([name, p]) => PROFILE_NAME.test(name) && isObject(p))
        .map(([name, p]) => {
            const servers = (p as JsonObject)["servers"];
            return {
                name,
                plugins: booleans((p as JsonObject)["plugins"]),
                servers: Array.isArray(servers)
                    ? servers.filter((s): s is string => typeof s === "string" && SNOWFLAKE.test(s))
                    : [],
            };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

function writeProfiles(settings: SettingsStore, profiles: Profile[]): void {
    const out: JsonObject = {};
    for (const p of profiles) out[p.name] = { plugins: { ...p.plugins }, servers: [...p.servers] };
    settings.setCore(PROFILES_SETTING, out);
}

/** Saves the current plugin choices under `name` (keeping its servers if it exists). */
export function saveProfile(settings: SettingsStore, manager: PluginManager, name: string): Profile {
    const clean = name.trim();
    if (!PROFILE_NAME.test(clean)) throw new Error("A profile name is 1 to 40 characters.");
    const profiles = listProfiles(settings);
    const existing = profiles.find(p => p.name === clean);
    const profile: Profile = { name: clean, plugins: manager.choices(), servers: existing?.servers ?? [] };
    writeProfiles(settings, [...profiles.filter(p => p.name !== clean), profile]);
    settings.setCore(ACTIVE_PROFILE_SETTING, clean);
    return profile;
}

export function deleteProfile(settings: SettingsStore, name: string): void {
    writeProfiles(
        settings,
        listProfiles(settings).filter(p => p.name !== name),
    );
    if (settings.getCore(ACTIVE_PROFILE_SETTING, "") === name) settings.setCore(ACTIVE_PROFILE_SETTING, null);
}

export function setProfileServers(settings: SettingsStore, name: string, servers: string[]): void {
    const valid = [...new Set(servers.filter(s => SNOWFLAKE.test(s)))];
    writeProfiles(
        settings,
        listProfiles(settings).map(p => (p.name === name ? { ...p, servers: valid } : p)),
    );
}

/** Whether the current choices match the profile (plugins it does not list are ignored). */
export function isProfileCurrent(manager: PluginManager, profile: Profile): boolean {
    const now = manager.choices();
    return Object.entries(profile.plugins).every(([name, on]) => !(name in now) || now[name] === on);
}

/**
 * Turns plugins on or off to match `wanted`. Plugins not installed, required ones and ones already right
 * are left alone. Turning off goes dependents-first (a plugin cannot stop while another needs it).
 * With `liveOnly`, plugins that need a reload to switch are skipped.
 */
export async function applyChoices(
    manager: PluginManager,
    wanted: Record<string, boolean>,
    { liveOnly = false } = {},
): Promise<SwitchResult> {
    const result: SwitchResult = { changed: [], restartNeeded: [], skipped: [], failed: [] };
    const now = manager.choices();
    const todo = Object.entries(wanted).filter(([name, on]) => name in now && now[name] !== on);
    const run = async (name: string, on: boolean) => {
        if (liveOnly && manager.needsReloadToSwitch(name)) return void result.skipped.push(name);
        const r = await manager.setEnabled(name, on);
        if (!r.ok) result.failed.push({ name, error: r.error ?? "failed" });
        else (r.restartNeeded ? result.restartNeeded : result.changed).push(name);
    };
    // Off first, retrying while that unblocks more (dependents stop before what they depend on).
    let off = todo.filter(([, on]) => !on).map(([name]) => name);
    for (let progress = true; off.length && progress;) {
        progress = false;
        const blocked: string[] = [];
        for (const name of off) {
            const r = liveOnly && manager.needsReloadToSwitch(name) ? null : await manager.setEnabled(name, false);
            if (r === null) result.skipped.push(name);
            else if (r.ok) {
                progress = true;
                (r.restartNeeded ? result.restartNeeded : result.changed).push(name);
            } else blocked.push(name);
        }
        off = blocked;
    }
    for (const name of off) result.failed.push({ name, error: "other plugins depend on it" });
    for (const [name, on] of todo) if (on) await run(name, true);
    return result;
}

/** Switches to a profile by hand: every plugin it lists, reload-needing ones included. */
export async function switchProfile(
    settings: SettingsStore,
    manager: PluginManager,
    name: string,
): Promise<SwitchResult> {
    const profile = listProfiles(settings).find(p => p.name === name);
    if (!profile) throw new Error(`There is no profile called ${name}.`);
    // A switch by hand replaces whatever a server rule had in effect.
    settings.setCore(PROFILE_RETURN_SETTING, null);
    const result = await applyChoices(manager, profile.plugins);
    settings.setCore(ACTIVE_PROFILE_SETTING, name);
    return result;
}

/** Applies server rules: called with the server the user is now in (null for DMs and home). */
export async function onServerChange(
    settings: SettingsStore,
    manager: PluginManager,
    guildId: string | null,
): Promise<SwitchResult | null> {
    const rule = guildId ? listProfiles(settings).find(p => p.servers.includes(guildId)) : undefined;
    const ret = settings.core[PROFILE_RETURN_SETTING];
    const returning = isObject(ret) ? ret : null;
    if (rule) {
        if (returning?.["profile"] === rule.name) return null;
        // Remember where to go back to, once: moving between two rule servers keeps the first state.
        if (!returning) settings.setCore(PROFILE_RETURN_SETTING, { plugins: manager.choices(), profile: rule.name });
        else settings.setCore(PROFILE_RETURN_SETTING, { ...returning, profile: rule.name });
        log.info(`Server rule: switching to ${rule.name}`);
        return applyChoices(manager, rule.plugins, { liveOnly: true });
    }
    if (!returning) return null;
    settings.setCore(PROFILE_RETURN_SETTING, null);
    log.info("Left the rule's servers: switching back");
    return applyChoices(manager, booleans(returning["plugins"]), { liveOnly: true });
}

/** Follows the selected server through Discord's CHANNEL_SELECT action. Returns a function that stops it. */
export function startServerRules(settings: SettingsStore, manager: PluginManager): () => void {
    const flux = Common.FluxDispatcher;
    if (!flux) return () => {};
    let current: string | null | undefined;
    let queue = Promise.resolve();
    const handler = (action: unknown) => {
        const raw = (action as { guildId?: unknown }).guildId;
        const guildId = typeof raw === "string" && SNOWFLAKE.test(raw) ? raw : null;
        if (guildId === current) return;
        current = guildId;
        // One switch at a time, in order: fast clicking through servers must not interleave start/stop.
        queue = queue
            .then(() => onServerChange(settings, manager, guildId))
            .then(
                r => void (r?.failed.length && log.warn("Some plugins did not switch", r.failed)),
                (error: unknown) => log.error("Server rule failed", error),
            );
    };
    flux.subscribe("CHANNEL_SELECT", handler);
    // Also check where Discord opened: this goes back to the usual plugins when Discord was closed while a
    // server rule was in effect somewhere else.
    let opened: unknown = null;
    try {
        opened = findStore<{ getGuildId?(): unknown }>("SelectedGuildStore")?.getGuildId?.();
    } catch {
        // No store: the first CHANNEL_SELECT decides.
    }
    handler({ guildId: opened });
    return () => flux.unsubscribe("CHANNEL_SELECT", handler);
}
