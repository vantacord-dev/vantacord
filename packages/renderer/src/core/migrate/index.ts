// SPDX-License-Identifier: GPL-3.0-or-later

// Moving from another mod: reads one file the user picked and carries over what Vantacord can use.
//   - Vencord or Equicord: their "Export settings" backup ({ settings, quickCss, ... }) or a settings.json.
//     Plugin on/off choices and plugin settings, for plugins Vantacord has under the same name, and QuickCSS.
//   - BetterDiscord: plugins.json ({ "<Plugin>": true }) for on/off choices by name, or a .css file
//     (custom.css or a theme) added to QuickCSS.
// Security rule 1: Vantacord never looks in other apps' folders; only the file the user picks is read.
// Everything else in it is ignored: Vencord's dataStore (where its cloud-sync secret lives) is never read
// past the key, and a setting is taken only when it fits the plugin's own option definition.

import type { JsonObject, JsonValue } from "@vantacord/shared";
import { IPC_LIMITS } from "@vantacord/shared";

import type { PluginManager } from "../plugins";
import type { SwitchResult } from "../profiles";
import { applyChoices } from "../profiles";
import type { SettingsStore } from "../settings";
import { decode, encode } from "../settings";
import type { OptionType } from "../../api/types";

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export interface ImportPlan {
    source: "Vencord" | "BetterDiscord" | "a share code";
    /** Plugin name as the other mod spells it -> on/off choice and raw settings. */
    plugins: Record<string, { enabled?: boolean; settings: JsonObject }>;
    css?: string;
    /** Only settings of these option types are taken (share codes: no text settings). */
    onlyTypes?: ReadonlySet<OptionType>;
}

export interface ImportPreview {
    turnOn: string[];
    turnOff: string[];
    /** Plugin settings that fit Vantacord's definitions, by plugin. */
    settings: Record<string, number>;
    /** Plugins the other mod has and Vantacord does not. */
    missing: string[];
    cssBytes: number;
    /** Hosts the CSS @imports from; such imports may not load in Discord. */
    cssImports: string[];
}

export interface ImportReport extends SwitchResult {
    settingsImported: number;
    cssAdded: boolean;
}

const isObject = (v: unknown): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v);
const NAME = /^[A-Za-z][A-Za-z0-9 _-]{0,63}$/;

/** Reads a picked file. Throws an Error with a message for the user when it is not something we know. */
export function parseImport(fileName: string, text: string): ImportPlan {
    if (text.length > MAX_IMPORT_BYTES) throw new Error("That file is too large to be a settings export.");
    if (/\.css$/i.test(fileName)) {
        if (!text.trim()) throw new Error("That CSS file is empty.");
        return { source: "BetterDiscord", plugins: {}, css: text };
    }
    let data: unknown;
    try {
        data = JSON.parse(text);
    } catch {
        throw new Error(
            "That file is not JSON or CSS. Pick Vencord's settings export, or BetterDiscord's plugins.json or a .css file.",
        );
    }
    if (!isObject(data)) throw new Error("That file does not look like settings.");

    // Vencord/Equicord export: { settings: { plugins: {...} }, quickCss: "..." }; or a bare settings.json.
    const settings = isObject(data["settings"]) ? data["settings"] : data;
    if (isObject(settings["plugins"])) {
        const plugins: ImportPlan["plugins"] = {};
        for (const [name, entry] of Object.entries(settings["plugins"])) {
            if (!NAME.test(name) || !isObject(entry)) continue;
            const { enabled, ...rest } = entry;
            plugins[name] = { ...(typeof enabled === "boolean" ? { enabled } : {}), settings: rest };
        }
        const css = typeof data["quickCss"] === "string" && data["quickCss"].trim() ? data["quickCss"] : undefined;
        return { source: "Vencord", plugins, ...(css ? { css } : {}) };
    }

    // BetterDiscord plugins.json: { "<Plugin>": true | false }
    const entries = Object.entries(data);
    if (entries.length && entries.every(([name, v]) => typeof v === "boolean" && NAME.test(name))) {
        const plugins: ImportPlan["plugins"] = {};
        for (const [name, enabled] of entries) plugins[name] = { enabled: enabled as boolean, settings: {} };
        return { source: "BetterDiscord", plugins };
    }
    throw new Error("That file does not look like Vencord, Equicord or BetterDiscord settings.");
}

/** Vantacord's plugin for a name from the other mod: exact, else ignoring case, spaces and dashes. */
function match(manager: PluginManager, name: string, installed: string[]): string | undefined {
    if (manager.definition(name)) return name;
    const key = (s: string) => s.toLowerCase().replace(/[\s_-]/g, "");
    return installed.find(n => key(n) === key(name));
}

/** Settings from the other mod that fit the plugin's option definitions, as stored JSON. */
function fittingSettings(
    manager: PluginManager,
    plugin: string,
    raw: JsonObject,
    onlyTypes?: ReadonlySet<OptionType>,
): JsonObject {
    const schema = manager.definition(plugin)?.settings ?? {};
    const out: JsonObject = {};
    for (const [key, value] of Object.entries(raw)) {
        const def = schema[key];
        if (!def || (onlyTypes && !onlyTypes.has(def.type))) continue;
        try {
            const decoded = decode(def, value as JsonValue);
            if (decoded !== undefined) out[key] = encode(def, decoded);
        } catch {
            // Not a fit (or an option whose choices are not built yet): leave the default.
        }
    }
    return out;
}

const cssImportHosts = (css: string) => [
    ...new Set([...css.matchAll(/@import\s+(?:url\()?\s*["']?https?:\/\/([^/"')\s]+)/gi)].map(m => m[1] as string)),
];

export function previewImport(manager: PluginManager, plan: ImportPlan): ImportPreview {
    const installed = Object.keys(manager.choices());
    const preview: ImportPreview = { turnOn: [], turnOff: [], settings: {}, missing: [], cssBytes: 0, cssImports: [] };
    const now = manager.choices();
    for (const [name, entry] of Object.entries(plan.plugins)) {
        const ours = match(manager, name, installed);
        if (!ours) {
            if (entry.enabled) preview.missing.push(name);
            continue;
        }
        if (entry.enabled !== undefined && ours in now && now[ours] !== entry.enabled)
            (entry.enabled ? preview.turnOn : preview.turnOff).push(ours);
        const count = Object.keys(fittingSettings(manager, ours, entry.settings, plan.onlyTypes)).length;
        if (count) preview.settings[ours] = count;
    }
    if (plan.css) {
        preview.cssBytes = new TextEncoder().encode(plan.css).length;
        preview.cssImports = cssImportHosts(plan.css);
    }
    for (const list of [preview.turnOn, preview.turnOff, preview.missing]) list.sort();
    return preview;
}

/** Carries the plan over. QuickCSS is added after the current CSS, never replacing it. */
export async function applyImport(
    manager: PluginManager,
    settings: SettingsStore,
    plan: ImportPlan,
    quickCss?: { get(): Promise<string>; set(css: string): Promise<void> },
): Promise<ImportReport> {
    // Work out the CSS first: when it does not fit, nothing at all changes.
    let nextCss: string | undefined;
    if (plan.css && quickCss) {
        const current = await quickCss.get();
        if (!current.includes(plan.css.trim())) {
            nextCss = `${current.trimEnd()}${current.trim() ? "\n\n" : ""}/* Imported from ${plan.source} */\n${plan.css.trim()}\n`;
            if (new TextEncoder().encode(nextCss).length > IPC_LIMITS.quickCssBytes)
                throw new Error("QuickCSS would be larger than 1 MiB with the imported CSS; nothing was imported.");
        }
    }

    const installed = Object.keys(manager.choices());
    const wanted: Record<string, boolean> = {};
    let settingsImported = 0;
    for (const [name, entry] of Object.entries(plan.plugins)) {
        const ours = match(manager, name, installed);
        if (!ours) continue;
        if (entry.enabled !== undefined) wanted[ours] = entry.enabled;
        const fit = fittingSettings(manager, ours, entry.settings, plan.onlyTypes);
        if (Object.keys(fit).length) {
            Object.assign(settings.pluginData(ours), fit);
            settings.markPluginChanged(ours);
            settingsImported += Object.keys(fit).length;
        }
    }
    // Settings first, so plugins start with the imported values.
    const result = await applyChoices(manager, wanted);

    if (nextCss !== undefined && quickCss) await quickCss.set(nextCss);
    const cssAdded = nextCss !== undefined;
    await settings.flush();
    return { ...result, settingsImported, cssAdded };
}
