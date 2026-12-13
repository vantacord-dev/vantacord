// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord in place of Nightcord's snipeAttachments/native.ts (src/nightcordplugins/snipeAttachments/native.ts at d3cca3f),
// which wrote, read, deleted and opened any path the page sent. Same functions, limited to its default folder, folders chosen in the dialog and Discord's media servers.
// Opening folders was removed: security rule 2 (nothing the page can reach may start processes).

import { mkdir, unlink, writeFile } from "node:fs/promises";
import * as path from "node:path";

import { app, dialog, type IpcMainInvokeEvent } from "electron";

import { downloadDiscordMedia, isInside, pickedFolders, safeName } from "../../shared/saveFiles";

const defaultDir = () => path.join(app.getPath("documents") || app.getPath("userData"), "Vantacord_SnipeAttachments");
const chosenDirs = pickedFolders("SnipeAttachments");

/** The custom folder when it was chosen in the dialog, otherwise the default. */
function baseDir(customDir?: string): string {
    const custom = customDir?.trim() && path.resolve(customDir.trim());
    return custom && chosenDirs.has(custom) ? custom : defaultDir();
}

export async function getDefaultSaveDirectory(_event: IpcMainInvokeEvent): Promise<string> {
    await mkdir(defaultDir(), { recursive: true });
    return defaultDir();
}

export async function selectSaveDirectory(_event: IpcMainInvokeEvent): Promise<string | null> {
    const res = await dialog.showOpenDialog({
        title: "Select SnipeAttachments Save Folder",
        properties: ["openDirectory", "createDirectory"],
    });
    if (res.canceled || !res.filePaths.length) return null;
    chosenDirs.add(res.filePaths[0]);
    return res.filePaths[0];
}

export async function downloadAndSaveMedia(
    _event: IpcMainInvokeEvent,
    data: { url: string; filename: string; guildName?: string; channelName?: string; authorName?: string; customDir?: string; },
): Promise<{ savedPath: string; size: number; }> {
    const folder = (name: string | undefined, fallback: string) => safeName((name || fallback).slice(0, 100));
    const base = baseDir(data.customDir);
    const targetDir = path.join(base, folder(data.guildName, "DirectMessages"), folder(data.channelName, "General"));
    if (!isInside(targetDir, base)) throw new Error("Unsafe server or channel name");
    await mkdir(targetDir, { recursive: true });

    let file = safeName(data.filename || "file");
    if (!path.extname(file)) file = safeName(file + path.extname(new URL(data.url).pathname));
    const stamp = `${new Date().toISOString().slice(0, 10)}_${safeName(data.authorName || "User")}_${Date.now().toString(36).slice(-4)}`;
    const savedPath = path.join(targetDir, `${stamp}_${file}`);

    const body = await downloadDiscordMedia(data.url);
    await writeFile(savedPath, body);
    return { savedPath, size: body.length };
}

export async function deleteSavedFile(_event: IpcMainInvokeEvent, targetPath: string): Promise<boolean> {
    const file = path.resolve(targetPath);
    if (![defaultDir(), ...chosenDirs.values()].some(dir => isInside(file, dir))) return false;
    try {
        await unlink(file);
        return true;
    } catch {
        return false;
    }
}
