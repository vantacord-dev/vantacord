// SPDX-License-Identifier: GPL-3.0-or-later

import { createHash, randomBytes } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import { access, copyFile, mkdir, open, readFile, rename, rm, stat, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

export async function exists(path: string): Promise<boolean> {
    try {
        await access(path);
        return true;
    } catch {
        return false;
    }
}

export async function isFile(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isFile();
    } catch {
        return false;
    }
}

export async function isDirectory(path: string): Promise<boolean> {
    try {
        return (await stat(path)).isDirectory();
    } catch {
        return false;
    }
}

export function sha256File(path: string): Promise<string> {
    return new Promise((resolve, reject) => {
        const hash = createHash("sha256");
        createReadStream(path)
            .on("data", chunk => hash.update(chunk))
            .on("error", reject)
            .on("end", () => resolve(hash.digest("hex")));
    });
}

/** A unique sibling path for staging writes, so a crash never leaves a half-written target. */
export function tempSibling(path: string): string {
    return join(dirname(path), `.${basename(path)}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
}

/** Writes via a temporary sibling, fsyncs, then renames over the target. */
export async function writeFileAtomic(path: string, data: string | Uint8Array): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const tmp = tempSibling(path);
    const handle = await open(tmp, "w");
    try {
        await handle.writeFile(data);
        await handle.sync();
    } finally {
        await handle.close();
    }
    try {
        await rename(tmp, path);
    } catch (error) {
        await rm(tmp, { force: true });
        throw error;
    }
}

export async function readJsonFile<T>(path: string): Promise<T | null> {
    try {
        return JSON.parse(await readFile(path, "utf8")) as T;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
    }
}

export async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
    await writeFileAtomic(path, JSON.stringify(value, null, 4) + "\n");
}

/**
 * Copies src to dest through a temporary sibling and checks the copy's hash before the final
 * rename. Refuses to replace an existing dest unless `overwrite` is set. Returns the sha256.
 */
export async function copyFileVerified(src: string, dest: string, overwrite = false): Promise<string> {
    if (!overwrite && (await exists(dest))) throw new Error(`Refusing to overwrite existing file: ${dest}`);
    await mkdir(dirname(dest), { recursive: true });
    const expected = await sha256File(src);
    const tmp = tempSibling(dest);
    try {
        await copyFile(src, tmp);
        const actual = await sha256File(tmp);
        if (actual !== expected) throw new Error(`Copy verification failed for ${src} (hash mismatch)`);
        await rename(tmp, dest);
        return expected;
    } catch (error) {
        await rm(tmp, { force: true });
        throw error;
    }
}

/** Renames, falling back to verified copy + delete when src and dest are on different volumes. */
export async function moveFile(src: string, dest: string): Promise<void> {
    try {
        await rename(src, dest);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EXDEV") throw error;
        await copyFileVerified(src, dest);
        await unlink(src);
    }
}

/**
 * Permission check only: nothing is written into Discord's folder just to look at it. On Windows this
 * misses ACL denials, which the operations themselves surface (and roll back from) if they happen.
 */
export async function isWritableDir(dir: string): Promise<boolean> {
    try {
        await access(dir, constants.W_OK);
        return true;
    } catch {
        return false;
    }
}
