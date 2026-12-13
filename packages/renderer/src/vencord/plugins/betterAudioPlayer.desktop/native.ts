// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Equicord (https://github.com/Equicord/Equicord) src/equicordplugins/betterAudioPlayer.desktop/native.ts at 96c4bc8; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IpcMainInvokeEvent } from "electron";

const allowedHosts = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

export async function fetchAudio(_: IpcMainInvokeEvent, url: string): Promise<ArrayBuffer> {
    // Vantacord: https only and no redirects, like the other download helpers.
    const parsed = new URL(url);
    if (parsed.protocol !== "https:" || !allowedHosts.has(parsed.hostname)) throw new Error("Unknown URL");
    const res = await fetch(parsed, { redirect: "error" });
    if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.statusText}`);
    return res.arrayBuffer();
}
