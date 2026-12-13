// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: GifProviderSwitcher's API requests, made in the main process because Discord's CSP blocks the page from
// contacting Tenor and Giphy. Only GET requests to their v1 APIs are made, with the user's own key from the plugin's
// settings, without cookies.

import type { IpcMainInvokeEvent } from "electron";

const APIS = { tenor: "https://api.tenor.com/v1", giphy: "https://api.giphy.com/v1" } as const;

export async function fetchApi(
    _: IpcMainInvokeEvent,
    provider: unknown,
    path: unknown,
    params: unknown,
): Promise<{ status: number; data: unknown }> {
    if (provider !== "tenor" && provider !== "giphy") throw new Error("Unknown GIF provider");
    if (typeof path !== "string" || !/^\/[\w/-]+$/.test(path)) throw new Error("Invalid API path");
    if (!params || typeof params !== "object" || !Object.values(params).every(v => typeof v === "string"))
        throw new Error("Invalid API parameters");
    const url = `${APIS[provider]}${path}?${new URLSearchParams(params as Record<string, string>)}`;
    const response = await fetch(url, { redirect: "error" });
    return { status: response.status, data: response.ok ? await response.json() : null };
}
