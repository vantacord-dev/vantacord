// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord in place of Nightcord's SaveVideos/native.ts (src/nightcordplugins/SaveVideos/native.ts at d3cca3f),
// which wrote, read, deleted and opened any path the page sent. Same functions, limited to folders chosen in the folder dialog and Discord's media servers.
// Opening folders was removed: security rule 2 (nothing the page can reach may start processes).

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { dialog, type IpcMainInvokeEvent } from "electron";

/** Discord's own media servers only. */
function isDiscordMedia(url: string): boolean {
    try {
        const u = new URL(url);
        return u.protocol === "https:" && (u.hostname === "cdn.discordapp.com" || u.hostname.endsWith(".discordapp.net"));
    } catch {
        return false;
    }
}

/** A plain file name: no folders, no characters Windows refuses. */
const safeName = (name: string) => path.basename(name).replace(/[<>:"/\\|?*\x00-\x1F]/g, "_").trim().slice(0, 150) || "file";

async function download(url: string): Promise<Buffer> {
    if (!isDiscordMedia(url)) throw new Error("Only Discord media can be saved");
    const res = await fetch(url, { redirect: "error" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

const chosenDirs = new Set<string>();

export async function pickDirectory(_event: IpcMainInvokeEvent): Promise<string | null> {
    const res = await dialog.showOpenDialog({
        title: "Choose Download Folder",
        properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths.length) return null;
    chosenDirs.add(path.resolve(res.filePaths[0]));
    return res.filePaths[0];
}

export async function downloadFile(
    _event: IpcMainInvokeEvent,
    url: string,
    dir: string,
    filename: string,
): Promise<{ ok: boolean; error?: string; }> {
    try {
        const target = path.resolve(dir);
        if (!chosenDirs.has(target)) return { ok: false, error: "Choose the folder again" };
        await mkdir(target, { recursive: true });
        await writeFile(path.join(target, safeName(filename)), await download(url));
        return { ok: true };
    } catch (e: any) {
        return { ok: false, error: String(e?.message ?? e) };
    }
}
