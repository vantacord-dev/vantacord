// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Illegalcord (https://github.com/ImHisako/Illegalcord) src/illegalcordplugins/voiceServerInfo/native.ts at 36c7015
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { resolve4 } from "dns/promises";

export interface ResolveVoiceServerResult {
    success: boolean;
    hostname: string;
    addresses: string[];
    error?: string;
}

const VOICE_HOST_SUFFIXES = ["discord.gg", "discord.media"] as const;

function normalizeVoiceHostname(value: unknown) {
    if (typeof value !== "string" || value.length > 300) return null;

    try {
        const url = new URL(value.includes("://") ? value : `https://${value}`);
        const hostname = url.hostname.toLowerCase().replace(/\.$/, "");

        if (!hostname || hostname.length > 253) return null;
        if (!VOICE_HOST_SUFFIXES.some(suffix => hostname === suffix || hostname.endsWith(`.${suffix}`))) return null;

        return hostname;
    } catch {
        return null;
    }
}

export async function resolveVoiceServer(
    _event: Electron.IpcMainInvokeEvent,
    hostname: unknown
): Promise<ResolveVoiceServerResult> {
    const normalizedHostname = normalizeVoiceHostname(hostname);
    if (!normalizedHostname) {
        return {
            success: false,
            hostname: "",
            addresses: [],
            error: "Discord returned an invalid voice server hostname."
        };
    }

    try {
        const addresses = Array.from(new Set(await resolve4(normalizedHostname)));

        return {
            success: addresses.length > 0,
            hostname: normalizedHostname,
            addresses,
            error: addresses.length > 0 ? undefined : "The voice server hostname did not resolve to an IPv4 address."
        };
    } catch {
        return {
            success: false,
            hostname: normalizedHostname,
            addresses: [],
            error: "Could not resolve the voice server hostname."
        };
    }
}

// Vantacord: the location lookup moved here from the page (Discord's CSP blocks it there). Only IPv4 addresses are sent.
export async function lookupIP(_event: Electron.IpcMainInvokeEvent, ip: unknown): Promise<unknown> {
    if (typeof ip !== "string" || !/^(\d{1,3}\.){3}\d{1,3}$/.test(ip)) return null;
    try {
        const res = await fetch(`https://free.freeipapi.com/api/json/${ip}`, { redirect: "error", signal: AbortSignal.timeout(10_000) });
        return res.ok ? await res.json() : null;
    } catch {
        return null;
    }
}
