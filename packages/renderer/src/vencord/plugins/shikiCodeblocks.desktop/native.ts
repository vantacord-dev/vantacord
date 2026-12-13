// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: ShikiCodeblocks' theme and grammar files, fetched in the main process because Discord's CSP blocks the
// page from fetching them. Only JSON files from the two hosts the plugin uses are fetched, as text, without cookies.

import type { IpcMainInvokeEvent } from "electron";

const ALLOWED_HOSTS = ["cdn.jsdelivr.net", "raw.githubusercontent.com"];
const MAX_BYTES = 16 * 1024 * 1024;

export async function fetchAsset(_: IpcMainInvokeEvent, url: unknown): Promise<string> {
    if (typeof url !== "string") throw new Error("A URL is required");
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !ALLOWED_HOSTS.includes(parsed.hostname) || !parsed.pathname.endsWith(".json"))
        throw new Error(`Only JSON files from ${ALLOWED_HOSTS.join(" or ")} can be loaded`);
    const response = await fetch(parsed, { redirect: "error", credentials: "omit" });
    if (!response.ok) throw new Error(`${parsed.hostname} answered ${response.status}`);
    const text = await response.text();
    if (text.length > MAX_BYTES) throw new Error("The file is too large");
    return text;
}
