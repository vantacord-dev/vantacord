// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord in place of Nightcord's SaveVideos/native.ts (src/nightcordplugins/SaveVideos/native.ts at d3cca3f),
// which wrote, read, deleted and opened any path the page sent. Same functions, limited to folders chosen in the folder dialog and Discord's media servers.
// Opening folders was removed: security rule 2 (nothing the page can reach may start processes).

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { dialog, type IpcMainInvokeEvent } from "electron";

import { downloadDiscordMedia, pickedFolders, safeName } from "../../shared/saveFiles";

const chosenDirs = pickedFolders("SaveVideos");

export async function pickDirectory(_event: IpcMainInvokeEvent): Promise<string | null> {
    const res = await dialog.showOpenDialog({
        title: "Choose Download Folder",
        properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths.length) return null;
    chosenDirs.add(res.filePaths[0]);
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
        await writeFile(path.join(target, safeName(filename)), await downloadDiscordMedia(url));
        return { ok: true };
    } catch (e: any) {
        return { ok: false, error: String(e?.message ?? e) };
    }
}
