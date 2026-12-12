// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/plugins/decor/lib/constants.ts at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Vantacord: the server is configurable (ASSUMPTIONS.md, owner decision 8). These are Decor's public
// server's values; setServer applies the plugin's settings to the live bindings below.
export const DEFAULT_BASE_URL = "https://decor.fieryflames.dev";
export const DEFAULT_CDN_URL = "https://ugc.decor.fieryflames.dev";
export const DEFAULT_CLIENT_ID = "1096966363416899624";
export let BASE_URL = DEFAULT_BASE_URL;
export let API_URL = BASE_URL + "/api";
export let AUTHORIZE_URL = API_URL + "/authorize";
export let CDN_URL = DEFAULT_CDN_URL;
export let CLIENT_ID = DEFAULT_CLIENT_ID;

/** Only https addresses are accepted; anything else falls back to the default. */
function httpsUrl(value: string | undefined, fallback: string): string {
    try {
        const url = new URL((value ?? "").trim());
        return url.protocol === "https:" ? url.href.replace(/\/+$/, "") : fallback;
    } catch {
        return fallback;
    }
}

// Vantacord: applies the configured server, CDN and OAuth application.
export function setServer(base: string | undefined, cdn: string | undefined, clientId: string | undefined) {
    BASE_URL = httpsUrl(base, DEFAULT_BASE_URL);
    API_URL = BASE_URL + "/api";
    AUTHORIZE_URL = API_URL + "/authorize";
    CDN_URL = httpsUrl(cdn, DEFAULT_CDN_URL);
    CLIENT_ID = /^\d{15,25}$/.test(clientId?.trim() ?? "") ? clientId!.trim() : DEFAULT_CLIENT_ID;
}
export const SKU_ID = "100101099111114"; // decor in ascii numbers
export const RAW_SKU_ID = "11497119"; // raw in ascii numbers
export const GUILD_ID = "1096357702931841148";
export const INVITE_KEY = "dXp2SdxDcP";
export const DECORATION_FETCH_COOLDOWN = 1000 * 60 * 60 * 4; // 4 hours
