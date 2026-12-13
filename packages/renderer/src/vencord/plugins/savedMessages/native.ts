// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord in place of Nightcord's savedMessages/native.ts (src/nightcordplugins/savedMessages/native.ts at d3cca3f),
// which wrote, read, deleted and opened any path the page sent. Same functions, limited to its own folder (%APPDATA%\\Vantacord\\saved_messages).
// Opening folders was removed: security rule 2 (nothing the page can reach may start processes).

import * as fs from "node:fs";
import * as path from "node:path";

import { app } from "electron";

function storageDir(): string {
    const dir = path.join(app.getPath("appData"), "Vantacord", "saved_messages");
    fs.mkdirSync(path.join(dir, "media"), { recursive: true });
    return dir;
}

/** A media file inside the media folder; the name is reduced to safe characters, so it cannot leave it. */
const mediaPath = (name: string) => path.join(storageDir(), "media", String(name).replace(/[^a-zA-Z0-9._-]/g, "_").replace(/^\.+/, "_"));

export async function getStoragePath(_: unknown): Promise<string> {
    return storageDir();
}

export async function writeVaultFile(_: unknown, content: string): Promise<boolean> {
    try {
        const dir = storageDir();
        fs.writeFileSync(path.join(dir, "vault.json.tmp"), String(content), "utf8");
        fs.renameSync(path.join(dir, "vault.json.tmp"), path.join(dir, "vault.json"));
        return true;
    } catch {
        return false;
    }
}

export async function readVaultFile(_: unknown): Promise<string | null> {
    for (const name of ["vault.json", "vault.enc"]) {
        const file = path.join(storageDir(), name);
        if (fs.existsSync(file)) return fs.readFileSync(file, "utf8");
    }
    return null;
}

export async function saveMediaFile(_: unknown, filename: string, base64Data: string): Promise<{ ok: boolean; path?: string; error?: string; }> {
    try {
        const file = mediaPath(filename);
        const data = String(base64Data);
        fs.writeFileSync(file, Buffer.from(data.slice(data.indexOf(",") + 1).replace(/\s+/g, ""), "base64"));
        return { ok: true, path: file };
    } catch (e: any) {
        return { ok: false, error: e?.message || String(e) };
    }
}

export async function readMediaFile(_: unknown, filename: string): Promise<string | null> {
    const file = mediaPath(filename);
    return fs.existsSync(file) ? fs.readFileSync(file).toString("base64") : null;
}

export async function deleteMediaFile(_: unknown, filename: string): Promise<boolean> {
    const file = mediaPath(filename);
    if (!fs.existsSync(file)) return false;
    fs.unlinkSync(file);
    return true;
}
