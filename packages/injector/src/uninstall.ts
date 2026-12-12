// SPDX-License-Identifier: GPL-3.0-or-later

import { readFile, rename } from "node:fs/promises";

import { readArchive } from "./asar";
import { findBackup, findBackupBySha, listBackups, quarantineFile, restoreBackupTo } from "./backup";
import { evaluateStatus } from "./detect";
import { exists, moveFile, sha256File, writeFileAtomic } from "./fsutil";
import type { OperationContext } from "./install";
import { appArchive, ensureClosed, failure, originalArchive, runOperation } from "./install";
import type { BackupInfo, DiscordInstallation, OperationResult } from "./types";

async function isDiscordArchive(path: string): Promise<boolean> {
    try {
        return (await readArchive(path)).kind === "discord";
    } catch {
        return false;
    }
}

/**
 * Picks the backup to restore for an installation: the one recorded at install time, then any
 * intact backup with the recorded hash, then the newest backup of the same Discord version.
 */
export async function pickRestoreBackup(
    installation: DiscordInstallation,
    ctx: OperationContext,
): Promise<BackupInfo | undefined> {
    const record = ctx.state.get(installation.id);
    if (record?.backupId) {
        const recorded = await findBackup(ctx.paths, installation.id, record.backupId);
        if (recorded) return recorded;
    }
    if (record?.originalSha256) {
        const bySha = await findBackupBySha(ctx.paths, installation.id, record.originalSha256);
        if (bySha) return bySha;
    }
    if (!installation.discordVersion) return undefined;
    return (await listBackups(ctx.paths, installation.id)).find(b => b.discordVersion === installation.discordVersion);
}

/**
 * Returns Discord to its original state: _app.asar goes back to app.asar, or a backup is restored
 * when _app.asar is gone or damaged. Uninstalling a clean installation is a no-op. Never touches
 * installations occupied by another client mod.
 */
export async function uninstall(installation: DiscordInstallation, ctx: OperationContext): Promise<OperationResult> {
    const before = await evaluateStatus(installation, ctx);
    const app = appArchive(installation);
    const original = originalArchive(installation);

    if (before.status === "clean" || (before.status === "repair-required" && (await isDiscordArchive(app)))) {
        if (ctx.state.get(installation.id)) await ctx.state.remove(installation.id);
        const leftover = (await exists(original))
            ? " A leftover _app.asar from another client mod was left in place."
            : "";
        return {
            ok: true,
            operation: "uninstall",
            installId: installation.id,
            message: `Vantacord is not installed.${leftover}`,
            steps: [],
            status: before,
        };
    }
    if (before.status === "unsupported")
        return failure("uninstall", installation.id, new Error(`Not a Vantacord installation: ${before.reason}`));

    return runOperation("uninstall", installation, ctx, async tx => {
        await tx.step("check-discord-closed", () => ensureClosed(installation, ctx));
        const loaderBytes = (await exists(app)) ? await readFile(app) : null;

        if (await isDiscordArchive(original)) {
            await tx.step(
                "restore-original",
                () => rename(original, app),
                async () => {
                    await rename(app, original);
                    if (loaderBytes) await writeFileAtomic(app, loaderBytes);
                },
            );
        } else {
            const backup = await pickRestoreBackup(installation, ctx);
            if (!backup)
                throw new Error(
                    "_app.asar is missing or damaged and no matching backup exists. Reinstall Discord to recover.",
                );
            await tx.step(
                "restore-backup",
                () => restoreBackupTo(backup, app, ctx.log),
                async () => {
                    if (loaderBytes) await writeFileAtomic(app, loaderBytes);
                },
            );
            if (await exists(original))
                await tx.step(
                    "quarantine-damaged-original",
                    () => quarantineFile(ctx.paths, installation.id, original, ctx.log),
                    moved => moveFile(moved, original),
                );
        }

        await tx.step("verify", async () => {
            if (!(await isDiscordArchive(app)))
                throw new Error("app.asar is not an original Discord archive after restoring");
            const record = ctx.state.get(installation.id);
            if (record && record.originalSha256 !== (await sha256File(app)))
                ctx.log.warn("Restored app.asar differs from the archive recorded at install time.");
        });
        const record = ctx.state.get(installation.id);
        if (record)
            await tx.step(
                "save-state",
                () => ctx.state.remove(installation.id),
                () => ctx.state.set(record),
            );
        return {
            message: "Vantacord was removed and Discord's original files were restored.",
            status: await evaluateStatus(installation, ctx),
        };
    });
}
