// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord: ReviewDB's server settings, in a module without imports so the plugin's settings can use
// these defaults while modules load. The values are ReviewDB's public server's, from Vencord's
// src/plugins/reviewDB at 7d6d15f (GPL-3.0-or-later).

// The server is configurable (ASSUMPTIONS.md, owner decision 8); setServer applies the plugin's settings.
export const DEFAULT_API_URL = "https://manti.vendicated.dev/api/reviewdb";
export const DEFAULT_CLIENT_ID = "915703782174752809";
export let API_URL = DEFAULT_API_URL;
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

export function setServer(api: string | undefined, clientId: string | undefined) {
    API_URL = httpsUrl(api, DEFAULT_API_URL);
    const id = clientId?.trim() ?? "";
    CLIENT_ID = /^\d{15,25}$/.test(id) ? id : DEFAULT_CLIENT_ID;
}
