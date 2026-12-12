// SPDX-License-Identifier: GPL-3.0-or-later

import { readArchive } from "./asar";
import { createBackup, findBackup, quarantineFile, restoreBackupTo, verifyBackup } from "./backup";
import { evaluateStatus } from "./detect";
import { exists, moveFile, sha256File } from "./fsutil";
import type { OperationContext } from "./install";
import {
    appArchive,
    deployRuntime,
    ensureClosed,
    failure,
    installSteps,
    originalArchive,
    runOperation,
    writeLoaderAndRecord,
} from "./install";
import { parseLoaderInfo } from "./loader";
import { pickRestoreBackup } from "./uninstall";
import type { DiscordInstallation, OperationResult, VerifyCheck } from "./types";

type Kind = "discord" | "vantacord-loader" | "foreign-loader" | "unknown" | "damaged" | "missing";

async function kindOf(path: string): Promise<Kind> {
    if (!(await exists(path))) return "missing";
    try {
        return (await readArchive(path)).kind;
    } catch {
        return "damaged";
    }
}

/**
 * Brings an installation back to a consistent state:
 * - loader missing or damaged, or pointing at another data folder: rewrite it
 * - Discord's original (_app.asar) missing or damaged: restore it from a backup
 * - Discord updated and removed Vantacord: install again in the new version folder
 * - leftover _app.asar from another mod beside a clean app.asar: quarantine it
 * - Discord's archive damaged with no Vantacord: restore a backup of the same version
 */
export async function repair(installation: DiscordInstallation, ctx: OperationContext): Promise<OperationResult> {
    const before = await evaluateStatus(installation, ctx);
    if (before.status === "installed" || before.status === "clean")
        return {
            ok: true,
            operation: "repair",
            installId: installation.id,
            message: "Nothing to repair.",
            steps: [],
            status: before,
        };
    if (before.status === "outdated")
        return failure("repair", installation.id, new Error("The installation is healthy but outdated. Use Update."));
    if (before.status === "unsupported") return failure("repair", installation.id, new Error(before.reason));

    const app = appArchive(installation);
    const original = originalArchive(installation);
    const appKind = await kindOf(app);
    const originalKind = await kindOf(original);

    return runOperation("repair", installation, ctx, async tx => {
        if (appKind === "discord" && originalKind === "missing") {
            // Discord update replaced the folder; the record points at the old version.
            const result = await installSteps(tx, installation, ctx);
            return { ...result, message: `Re-installed Vantacord after the Discord update. ${result.message}` };
        }

        await tx.step("check-discord-closed", () => ensureClosed(installation, ctx));

        if (appKind === "discord") {
            await tx.step(
                "quarantine-leftover",
                () => quarantineFile(ctx.paths, installation.id, original, ctx.log),
                moved => moveFile(moved, original),
            );
            return {
                message: "Moved the leftover _app.asar out of Discord's folder. Discord is now unmodified.",
                status: await evaluateStatus(installation, ctx),
            };
        }

        if (originalKind !== "discord") {
            const backup = await pickRestoreBackup(installation, ctx);
            if (!backup)
                throw new Error(
                    "Discord's original archive is missing or damaged and no matching backup exists. Reinstall Discord.",
                );
            if (appKind !== "vantacord-loader" && appKind !== "damaged" && appKind !== "missing")
                throw new Error("app.asar is not a Vantacord loader; refusing to change it.");
            if (originalKind !== "missing")
                await tx.step(
                    "quarantine-damaged-original",
                    () => quarantineFile(ctx.paths, installation.id, original, ctx.log),
                    moved => moveFile(moved, original),
                );
            await tx.step("restore-original-from-backup", () => restoreBackupTo(backup, original, ctx.log));
        }

        if (appKind === "damaged")
            await tx.step(
                "quarantine-damaged-loader",
                () => quarantineFile(ctx.paths, installation.id, app, ctx.log),
                moved => moveFile(moved, app),
            );
        const runtime = await tx.step(
            "deploy-runtime",
            () => deployRuntime(ctx.runtimeSource, ctx.paths, ctx.log),
            r => r.undo(),
        );
        const originalSha = await sha256File(original);
        let backupId = ctx.state.get(installation.id)?.backupId ?? "";
        if (!backupId || !(await findBackup(ctx.paths, installation.id, backupId))) {
            backupId = (
                await tx.step("backup-original", () =>
                    createBackup(ctx.paths, installation, original, "during repair", ctx.log),
                )
            ).id;
        }
        await writeLoaderAndRecord(tx, installation, ctx, originalSha, backupId);
        await runtime.commit();
        return { message: "Repaired. Vantacord is installed.", status: await evaluateStatus(installation, ctx) };
    });
}

/** Read-only health check of every piece an installation depends on. */
export async function verify(installation: DiscordInstallation, ctx: OperationContext): Promise<OperationResult> {
    const checks: VerifyCheck[] = [];
    const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
    const status = await evaluateStatus(installation, ctx);
    const record = ctx.state.get(installation.id);

    add(
        "Discord version",
        installation.discordVersion !== null,
        installation.discordVersion ?? "build_info.json missing or unreadable",
    );
    add("Folder writable", installation.writable, installation.writable ? "Yes" : "No write access");

    const app = appArchive(installation);
    try {
        const info = await readArchive(app);
        add("app.asar", info.kind === "vantacord-loader" || info.kind === "discord", `Readable, ${info.kind}`);
        const loader = parseLoaderInfo(info.packageJson);
        if (loader) add("Loader target", loader.patcherFile === ctx.paths.patcherFile, loader.patcherFile);
    } catch (error) {
        add("app.asar", false, error instanceof Error ? error.message : String(error));
    }

    const original = originalArchive(installation);
    if (await exists(original)) {
        try {
            const info = await readArchive(original);
            add("_app.asar", info.kind === "discord", `Readable, ${info.kind}`);
            if (record) {
                const sha = await sha256File(original);
                add(
                    "_app.asar hash",
                    sha === record.originalSha256,
                    sha === record.originalSha256 ? "Matches install record" : "Differs from install record",
                );
            }
        } catch (error) {
            add("_app.asar", false, error instanceof Error ? error.message : String(error));
        }
    } else if (status.status !== "clean") {
        add("_app.asar", false, "Missing");
    }

    if (status.status === "installed" || status.status === "outdated") {
        const runtime = await exists(ctx.paths.patcherFile);
        add("Runtime", runtime, runtime ? ctx.paths.patcherFile : "Not deployed; Discord starts unmodified");
    }
    if (record?.backupId) {
        const backup = await findBackup(ctx.paths, installation.id, record.backupId);
        const check = backup ? await verifyBackup(backup) : { ok: false, detail: "Recorded backup not found" };
        add("Backup", check.ok, check.detail);
    }

    const ok = checks.every(c => c.ok);
    return {
        ok,
        operation: "verify",
        installId: installation.id,
        message: ok
            ? `All ${checks.length} checks passed. ${status.reason}`
            : `${checks.filter(c => !c.ok).length} check(s) failed. ${status.reason}`,
        steps: [],
        status,
        checks,
    };
}

/** Takes a manual backup of the installation's original Discord archive. */
export async function backupNow(installation: DiscordInstallation, ctx: OperationContext): Promise<OperationResult> {
    return runOperation("backup", installation, ctx, async tx => {
        const source =
            (await kindOf(originalArchive(installation))) === "discord"
                ? originalArchive(installation)
                : appArchive(installation);
        const backup = await tx.step("backup-original", () =>
            createBackup(ctx.paths, installation, source, "manual", ctx.log),
        );
        return { message: `Backup ${backup.id} is stored.`, backupId: backup.id };
    });
}

/**
 * Restores a backup over Discord's original archive (app.asar when clean, _app.asar when
 * Vantacord is installed). Refuses a backup made for a different Discord version.
 */
export async function restoreBackup(
    installation: DiscordInstallation,
    ctx: OperationContext,
    backupId: string,
): Promise<OperationResult> {
    const backup = await findBackup(ctx.paths, installation.id, backupId);
    if (!backup) return failure("restore", installation.id, new Error(`Backup ${backupId} not found`));
    if (backup.discordVersion && installation.discordVersion && backup.discordVersion !== installation.discordVersion)
        return failure(
            "restore",
            installation.id,
            new Error(
                `Backup is for Discord ${backup.discordVersion}, but this installation is ${installation.discordVersion}.`,
            ),
        );
    const appKind = await kindOf(appArchive(installation));
    const target = appKind === "vantacord-loader" ? originalArchive(installation) : appArchive(installation);
    if (appKind === "foreign-loader" || appKind === "unknown")
        return failure(
            "restore",
            installation.id,
            new Error("Another client mod occupies this installation; uninstall it first."),
        );

    return runOperation("restore", installation, ctx, async tx => {
        await tx.step("check-discord-closed", () => ensureClosed(installation, ctx));
        if (await exists(target)) {
            if ((await sha256File(target)) === backup.sha256)
                return { message: "The installed archive already matches this backup." };
            await tx.step(
                "quarantine-current",
                () => quarantineFile(ctx.paths, installation.id, target, ctx.log),
                moved => moveFile(moved, target),
            );
        }
        await tx.step("restore-backup", () => restoreBackupTo(backup, target, ctx.log));
        return { message: `Restored backup ${backup.id}.`, status: await evaluateStatus(installation, ctx) };
    });
}
