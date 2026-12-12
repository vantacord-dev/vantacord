// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import type { Logger } from "@vantacord/shared";

import { readArchive } from "./asar";
import { copyFileVerified, moveFile, readJsonFile, sha256File, tempSibling, writeJsonAtomic } from "./fsutil";
import type { InjectorPaths } from "./paths";
import type { BackupInfo, DiscordInstallation } from "./types";

const ARCHIVE_NAME = "app.asar";
const META_NAME = "backup.json";

type BackupMeta = Omit<BackupInfo, "file">;

function backupRoot(paths: InjectorPaths, installId: string): string {
    return join(paths.backupsDir, installId);
}

function isBackupMeta(value: unknown): value is BackupMeta {
    const v = value as Record<string, unknown> | null;
    return (
        !!v &&
        typeof v["id"] === "string" &&
        typeof v["installId"] === "string" &&
        typeof v["createdAt"] === "string" &&
        typeof v["sha256"] === "string" &&
        typeof v["size"] === "number"
    );
}

/** Backups of one installation, newest first. Entries with unreadable metadata are skipped. */
export async function listBackups(paths: InjectorPaths, installId: string): Promise<BackupInfo[]> {
    const root = backupRoot(paths, installId);
    let names: string[];
    try {
        names = await readdir(root);
    } catch {
        return [];
    }
    const backups: BackupInfo[] = [];
    for (const name of names) {
        if (name.startsWith(".")) continue;
        const meta = await readJsonFile<unknown>(join(root, name, META_NAME)).catch(() => null);
        if (isBackupMeta(meta) && meta.id === name) backups.push({ ...meta, file: join(root, name, ARCHIVE_NAME) });
    }
    return backups.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function findBackup(
    paths: InjectorPaths,
    installId: string,
    backupId: string,
): Promise<BackupInfo | undefined> {
    return (await listBackups(paths, installId)).find(b => b.id === backupId);
}

/** Re-hashes the stored archive and confirms it is still a valid archive. */
export async function verifyBackup(backup: BackupInfo): Promise<{ ok: boolean; detail: string }> {
    try {
        const actual = await sha256File(backup.file);
        if (actual !== backup.sha256) return { ok: false, detail: "Stored archive does not match its recorded hash." };
        await readArchive(backup.file);
        return { ok: true, detail: `Intact (${backup.sha256.slice(0, 12)})` };
    } catch (error) {
        return { ok: false, detail: error instanceof Error ? error.message : String(error) };
    }
}

/**
 * Stores a verified copy of an original Discord archive. Backups are never overwritten: each gets
 * its own folder, and an archive that is already backed up (same sha256) returns the existing
 * backup instead of creating a duplicate.
 */
export async function createBackup(
    paths: InjectorPaths,
    installation: DiscordInstallation,
    sourceArchive: string,
    reason: string,
    log: Logger,
): Promise<BackupInfo> {
    const info = await readArchive(sourceArchive);
    if (info.kind !== "discord")
        throw new Error(`Refusing to back up ${sourceArchive}: it is not an original Discord archive`);

    const sha256 = await sha256File(sourceArchive);
    for (const existing of await listBackups(paths, installation.id)) {
        if (existing.sha256 === sha256 && (await verifyBackup(existing)).ok) {
            log.info(`Original archive already backed up as ${existing.id}`);
            return existing;
        }
    }

    const createdAt = new Date().toISOString();
    const id = `${createdAt.replace(/[:.]/g, "-")}-${installation.channel ?? "unknown"}-${installation.discordVersion ?? "unknown"}`;
    const root = backupRoot(paths, installation.id);
    const finalDir = join(root, id);
    const stagingDir = tempSibling(finalDir);
    await mkdir(stagingDir, { recursive: true });
    try {
        const copied = await copyFileVerified(sourceArchive, join(stagingDir, ARCHIVE_NAME));
        if (copied !== sha256) throw new Error("Source archive changed while it was being backed up");
        const meta: BackupMeta = {
            id,
            installId: installation.id,
            channel: installation.channel,
            discordVersion: installation.discordVersion,
            createdAt,
            reason,
            sha256,
            size: (await stat(sourceArchive)).size,
        };
        await writeJsonAtomic(join(stagingDir, META_NAME), meta);
        await rename(stagingDir, finalDir); // fails rather than overwriting if finalDir somehow exists
        log.info(`Backed up ${sourceArchive} as ${id}`);
        return { ...meta, file: join(finalDir, ARCHIVE_NAME) };
    } catch (error) {
        await rm(stagingDir, { recursive: true, force: true });
        throw error;
    }
}

/** Copies a verified backup to `target`, replacing it atomically. The backup itself is never modified. */
export async function restoreBackupTo(backup: BackupInfo, target: string, log: Logger): Promise<void> {
    const check = await verifyBackup(backup);
    if (!check.ok) throw new Error(`Backup ${backup.id} is damaged: ${check.detail}`);
    const written = await copyFileVerified(backup.file, target, true);
    if (written !== backup.sha256) throw new Error(`Restored file does not match backup ${backup.id}`);
    log.info(`Restored backup ${backup.id} to ${target}`);
}

/**
 * Moves a damaged or leftover file out of Discord's folder into <dataDir>/quarantine/<installId>/.
 * Nothing is deleted, so a wrong guess about a file can always be undone by hand.
 */
export async function quarantineFile(
    paths: InjectorPaths,
    installId: string,
    file: string,
    log: Logger,
): Promise<string> {
    const dest = join(
        paths.dataDir,
        "quarantine",
        installId,
        `${new Date().toISOString().replace(/[:.]/g, "-")}-${basename(file)}`,
    );
    await mkdir(dirname(dest), { recursive: true });
    await moveFile(file, dest);
    log.warn(`Moved ${file} to ${dest}`);
    return dest;
}

/** Finds an intact backup whose content hash matches, for restoring a known original. */
export async function findBackupBySha(
    paths: InjectorPaths,
    installId: string,
    sha256: string,
): Promise<BackupInfo | undefined> {
    for (const backup of await listBackups(paths, installId)) {
        if (backup.sha256 === sha256 && (await verifyBackup(backup)).ok) return backup;
    }
    return undefined;
}
