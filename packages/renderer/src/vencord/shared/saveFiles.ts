// SPDX-License-Identifier: GPL-3.0-or-later
// Written for Vantacord. Main-process only: shared by the SaveVideos and SnipeAttachments helpers, which save
// Discord media to folders the user picked in a folder dialog.

import { readFileSync, renameSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";

/** Discord's own media servers only. */
export function isDiscordMedia(url: string): boolean {
    try {
        const u = new URL(url);
        return u.protocol === "https:" && (u.hostname === "cdn.discordapp.com" || u.hostname.endsWith(".discordapp.net"));
    } catch {
        return false;
    }
}

export async function downloadDiscordMedia(url: string): Promise<Buffer> {
    if (!isDiscordMedia(url)) throw new Error("Only Discord media can be saved");
    const res = await fetch(url, { redirect: "error" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
}

/**
 * One plain file or folder name: no folders, no characters Windows refuses, no leading or trailing dots or
 * spaces (so never "." or "..", which Windows would also strip to something else), no device names.
 */
export function safeName(name: string): string {
    const clean = path
        .basename(String(name))
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
        .slice(0, 150)
        .replace(/^[.\s]+|[.\s]+$/g, "");
    if (!clean) return "file";
    return /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(clean) ? `_${clean}` : clean;
}

export const isInside = (file: string, dir: string) => path.resolve(file).startsWith(path.resolve(dir) + path.sep);

/** <Vantacord data>/state/save-folders.json: the main-process bundle runs from <Vantacord data>/dist. */
const foldersFile = () => path.join(__dirname, "..", "state", "save-folders.json");

function readAll(): Record<string, unknown> {
    try {
        const value = JSON.parse(readFileSync(foldersFile(), "utf8"));
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch {
        return {};
    }
}

/**
 * Folders the user picked in a folder dialog for one plugin. Kept in Vantacord's state folder, which only the
 * main process writes, so they stay usable after Discord restarts and the page can never add one itself.
 */
export function pickedFolders(plugin: string) {
    const stored = readAll()[plugin];
    const folders = new Set(Array.isArray(stored) ? stored.filter((d): d is string => typeof d === "string") : []);
    return {
        has: (dir: string) => folders.has(path.resolve(dir)),
        values: () => [...folders],
        add(dir: string): void {
            folders.add(path.resolve(dir));
            const file = foldersFile();
            try {
                mkdirSync(path.dirname(file), { recursive: true });
                const tmp = `${file}.${process.pid}.tmp`;
                writeFileSync(tmp, JSON.stringify({ ...readAll(), [plugin]: [...folders] }, null, 4));
                renameSync(tmp, file);
            } catch {
                // Still usable until Discord restarts.
            }
        },
    };
}
