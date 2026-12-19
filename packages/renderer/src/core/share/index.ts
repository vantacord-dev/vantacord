// SPDX-License-Identifier: GPL-3.0-or-later

// Share codes: a plugin setup as text a friend pastes in. It carries which plugins are on and their
// switches, numbers and choices, compressed. Text settings never go in or come out of a code: they can hold
// API keys, webhooks or personal text, and a code from someone else must not point a plugin at their server.
// Importing goes through core/migrate, so the user sees what changes first.

import type { JsonObject } from "@vantacord/shared";

import { OptionType } from "../../api/types";
import type { ImportPlan } from "../migrate";
import type { PluginManager } from "../plugins";
import type { SettingsStore } from "../settings";
import { decode, defaultValue, encode } from "../settings";

export const SHARE_PREFIX = "vantacord:";
/** Option types a code may carry. */
export const SHAREABLE_TYPES: ReadonlySet<OptionType> = new Set([
    OptionType.BOOLEAN,
    OptionType.NUMBER,
    OptionType.SELECT,
    OptionType.SLIDER,
]);
const MAX_CODE_CHARS = 64 * 1024;
const MAX_JSON_BYTES = 1024 * 1024;
const NAME = /^[A-Za-z][A-Za-z0-9 _-]{0,63}$/;

const isObject = (v: unknown): v is JsonObject => !!v && typeof v === "object" && !Array.isArray(v);

async function pipe(
    bytes: Uint8Array<ArrayBuffer>,
    stream: CompressionStream | DecompressionStream,
): Promise<Uint8Array<ArrayBuffer>> {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

/**
 * A code for `plugins` (default: the choices now). Only what differs from the defaults goes in, so codes
 * stay short enough to paste in a Discord message.
 */
export async function makeShareCode(
    manager: PluginManager,
    settings: SettingsStore,
    plugins: Record<string, boolean> = manager.choices(),
): Promise<string> {
    const stored = settings.snapshot()["plugins"];
    const out: { v: 1; p: Record<string, boolean>; s: Record<string, JsonObject> } = { v: 1, p: {}, s: {} };
    for (const [name, on] of Object.entries(plugins)) {
        const def = manager.definition(name);
        if (!def || def.required) continue;
        if (on !== (def.enabledByDefault === true)) out.p[name] = on;
        const mine = isObject(stored) ? stored[name] : undefined;
        if (!on || !isObject(mine)) continue;
        const values: JsonObject = {};
        for (const [key, option] of Object.entries(def.settings ?? {})) {
            if (!SHAREABLE_TYPES.has(option.type)) continue;
            const value = decode(option, mine[key]);
            if (value === undefined || value === defaultValue(option)) continue;
            values[key] = encode(option, value);
        }
        if (Object.keys(values).length) out.s[name] = values;
    }
    const packed = await pipe(new TextEncoder().encode(JSON.stringify(out)), new CompressionStream("deflate-raw"));
    let binary = "";
    for (const byte of packed) binary += String.fromCharCode(byte);
    return SHARE_PREFIX + btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Reads a pasted code. Throws an Error with a message for the user when it is not one. */
export async function parseShareCode(text: string): Promise<ImportPlan> {
    const code = text.trim();
    if (!code.startsWith(SHARE_PREFIX)) throw new Error(`A share code starts with "${SHARE_PREFIX}".`);
    if (code.length > MAX_CODE_CHARS) throw new Error("That code is too long to be a share code.");
    let data: unknown;
    try {
        const binary = atob(code.slice(SHARE_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/"));
        const json = await pipe(
            Uint8Array.from(binary, c => c.charCodeAt(0)),
            new DecompressionStream("deflate-raw"),
        );
        if (json.length > MAX_JSON_BYTES) throw new Error("too large");
        data = JSON.parse(new TextDecoder().decode(json));
    } catch {
        throw new Error("That share code is damaged or incomplete. Copy all of it and try again.");
    }
    if (!isObject(data) || data["v"] !== 1) throw new Error("That share code is from a newer Vantacord.");
    const plugins: ImportPlan["plugins"] = {};
    const entry = (name: string) => (plugins[name] ??= { settings: {} });
    if (isObject(data["p"]))
        for (const [name, on] of Object.entries(data["p"]))
            if (NAME.test(name) && typeof on === "boolean") entry(name).enabled = on;
    if (isObject(data["s"]))
        for (const [name, values] of Object.entries(data["s"]))
            if (NAME.test(name) && isObject(values)) entry(name).settings = values;
    return { source: "a share code", plugins, onlyTypes: SHAREABLE_TYPES };
}
