// SPDX-License-Identifier: GPL-3.0-or-later

import { cp, readdir, readFile, rename, rm } from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";

import type { Logger } from "@vantacord/shared";
import { compareVersions, RELEASE_MANIFEST_FILE } from "@vantacord/shared";

import { readArchive, writeArchive } from "./asar";
import { createBackup } from "./backup";
import { evaluateStatus } from "./detect";
import { exists, isDirectory, readJsonFile, sha256File, tempSibling, writeFileAtomic } from "./fsutil";
import { loaderFiles } from "./loader";
import type { InjectorPaths } from "./paths";
import { listDiscordProcesses } from "./process";
import type { InstallState } from "./state";
import { Transaction, TransactionError } from "./transaction";
import type { DiscordInstallation, InstallRecord, OperationName, OperationResult } from "./types";

export interface OperationContext {
    paths: InjectorPaths;
    /** Vantacord version being installed. */
    version: string;
    state: InstallState;
    log: Logger;
    /** Folder with the built runtime (patcher.js and friends) to deploy, or null when none is built. */
    runtimeSource: string | null;
    /** Progress callback; called with each step name as it starts. */
    onStep?: (step: string) => void;
    /** Overridable for tests; defaults to checking the real process list. */
    isDiscordRunning?: (installation: DiscordInstallation) => Promise<boolean>;
}

export class DiscordRunningError extends Error {
    constructor(name: string) {
        super(`${name} is running. Close it before changing its installation.`);
        this.name = "DiscordRunningError";
    }
}

export function appArchive(installation: DiscordInstallation): string {
    return join(installation.resourcesDir, "app.asar");
}

export function originalArchive(installation: DiscordInstallation): string {
    return join(installation.resourcesDir, "_app.asar");
}

async function defaultIsRunning(installation: DiscordInstallation): Promise<boolean> {
    if (!installation.channel) return false;
    return (await listDiscordProcesses()).some(p => p.channel === installation.channel);
}

export async function ensureClosed(installation: DiscordInstallation, ctx: OperationContext): Promise<void> {
    if (await (ctx.isDiscordRunning ?? defaultIsRunning)(installation))
        throw new DiscordRunningError(installation.name);
}

export function failure(
    operation: OperationName,
    installId: string,
    error: unknown,
    steps: string[] = [],
): OperationResult {
    return {
        ok: false,
        operation,
        installId,
        message: error instanceof Error ? error.message : String(error),
        steps,
        ...(error instanceof TransactionError ? { rolledBack: error.rolledBack } : {}),
    };
}

/** Runs body in a transaction and converts the outcome to an OperationResult. */
export async function runOperation(
    operation: OperationName,
    installation: DiscordInstallation,
    ctx: OperationContext,
    body: (tx: Transaction) => Promise<Partial<OperationResult> & { message: string }>,
): Promise<OperationResult> {
    const log = ctx.log.child(operation);
    const tx = new Transaction(log, ctx.onStep);
    log.info(`${operation} started for ${installation.name} (${installation.resourcesDir})`);
    try {
        const outcome = await body(tx);
        log.info(`${operation} finished: ${outcome.message}`);
        return { ok: true, operation, installId: installation.id, steps: tx.completed, ...outcome };
    } catch (error) {
        log.error(`${operation} failed`, error);
        return failure(operation, installation.id, error, tx.completed);
    }
}

/** Every file under dir, relative and with forward slashes, with its sha256. */
async function hashTree(dir: string): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const walk = async (current: string) => {
        for (const entry of await readdir(current, { withFileTypes: true })) {
            const full = join(current, entry.name);
            if (entry.isDirectory()) await walk(full);
            else if (entry.isFile()) out.set(relative(dir, full).split("\\").join("/"), await sha256File(full));
        }
    };
    await walk(dir);
    return out;
}

/**
 * A program started by a packaged (MSIX / Store) app inherits its identity, and Windows quietly
 * redirects new files it creates under %APPDATA% into that app's own storage
 * (%LOCALAPPDATA%\\Packages\\<package>\\LocalCache\\Roaming). Returns the package that received
 * `path`, or null when it landed where everyone can see it.
 */
export async function packageHolding(path: string, env: NodeJS.ProcessEnv = process.env): Promise<string | null> {
    const roaming = env["APPDATA"];
    const local = env["LOCALAPPDATA"];
    if (process.platform !== "win32" || !roaming || !local) return null;
    const inside = relative(roaming, path);
    if (!inside || inside.startsWith("..") || isAbsolute(inside)) return null;
    const packages = join(local, "Packages");
    const names = await readdir(packages).catch(() => [] as string[]);
    for (const name of names) if (await exists(join(packages, name, "LocalCache", "Roaming", inside))) return name;
    return null;
}

/**
 * Copies the built runtime into the data folder as one unit: stage a verified copy, move the old
 * runtime aside, move the staged copy in. Returns an undo that puts the old runtime back.
 */
export async function deployRuntime(
    source: string | null,
    paths: InjectorPaths,
    log: Logger,
): Promise<{ deployed: boolean; undo: () => Promise<void>; commit: () => Promise<void> }> {
    const noop = async () => undefined;
    if (!source || !(await exists(join(source, "patcher.js")))) {
        log.warn("No built runtime found; the loader will start Discord unmodified until a runtime is deployed.");
        return { deployed: false, undo: noop, commit: noop };
    }
    const staging = tempSibling(paths.runtimeDir);
    await cp(source, staging, { recursive: true });
    const packageName = await packageHolding(staging);
    if (packageName) {
        await rm(staging, { recursive: true, force: true });
        throw new Error(
            `Windows put Vantacord's files into the private storage of the app "${packageName}" that started ` +
                "the injector, where Discord cannot see them. Start the injector from the Start menu or a " +
                "normal terminal instead.",
        );
    }
    const expected = await hashTree(source);
    const actual = await hashTree(staging);
    for (const [file, hash] of expected) {
        if (actual.get(file) !== hash) {
            await rm(staging, { recursive: true, force: true });
            throw new Error(`Runtime copy verification failed for ${file}`);
        }
    }

    const previous = (await isDirectory(paths.runtimeDir)) ? tempSibling(paths.runtimeDir) : null;
    if (previous) await rename(paths.runtimeDir, previous);
    try {
        await rename(staging, paths.runtimeDir);
    } catch (error) {
        if (previous) await rename(previous, paths.runtimeDir);
        await rm(staging, { recursive: true, force: true });
        throw error;
    }
    log.info(`Deployed runtime (${expected.size} files) to ${paths.runtimeDir}`);
    return {
        deployed: true,
        undo: async () => {
            await rm(paths.runtimeDir, { recursive: true, force: true });
            if (previous) await rename(previous, paths.runtimeDir);
        },
        commit: async () => {
            if (previous) await rm(previous, { recursive: true, force: true });
        },
    };
}

function loaderFor(ctx: OperationContext): Record<string, string> {
    return loaderFiles({ version: ctx.version, patcherFile: ctx.paths.patcherFile, loaderLog: ctx.paths.loaderLog });
}

/** Writes the loader as app.asar, verifies the installation reads as installed, and records it. */
export async function writeLoaderAndRecord(
    tx: Transaction,
    installation: DiscordInstallation,
    ctx: OperationContext,
    originalSha256: string,
    backupId: string,
): Promise<void> {
    const target = appArchive(installation);
    const previousLoader = (await exists(target)) ? await readFile(target) : null;
    await tx.step(
        "write-loader",
        () => writeArchive(target, loaderFor(ctx)),
        async () => {
            if (previousLoader) await writeFileAtomic(target, previousLoader);
            else await rm(target, { force: true });
        },
    );
    await tx.step("verify", async () => {
        const status = await evaluateStatus(installation, ctx);
        if (status.status !== "installed") throw new Error(`Verification failed: ${status.reason}`);
    });
    const previousRecord = ctx.state.get(installation.id);
    const now = new Date().toISOString();
    const record: InstallRecord = {
        installId: installation.id,
        channel: installation.channel,
        installDir: installation.installDir,
        resourcesDir: installation.resourcesDir,
        discordVersion: installation.discordVersion,
        vantacordVersion: ctx.version,
        originalSha256,
        backupId,
        installedAt: previousRecord?.resourcesDir === installation.resourcesDir ? previousRecord.installedAt : now,
        updatedAt: now,
    };
    await tx.step(
        "save-state",
        () => ctx.state.set(record),
        async () => {
            if (previousRecord) await ctx.state.set(previousRecord);
            else await ctx.state.remove(installation.id);
        },
    );
}

/**
 * Installs Vantacord into a clean installation: back up Discord's archive, deploy the runtime,
 * move the original to _app.asar and write the loader. Any failure rolls every step back.
 * Installing over an up-to-date installation is a no-op.
 */
export async function install(installation: DiscordInstallation, ctx: OperationContext): Promise<OperationResult> {
    const before = await evaluateStatus(installation, ctx);
    if (before.status === "installed")
        return {
            ok: true,
            operation: "install",
            installId: installation.id,
            message: before.reason,
            steps: [],
            status: before,
        };
    if (before.status === "outdated") return update(installation, ctx);
    if (before.status !== "clean") {
        const hint = before.status === "repair-required" ? " Run Repair." : "";
        return failure("install", installation.id, new Error(`${before.reason}${hint}`));
    }

    return runOperation("install", installation, ctx, tx => installSteps(tx, installation, ctx));
}

/**
 * Deploys the runtime this injector carries, unless the data folder already holds a newer one from a verified
 * release (an update): repairing after a Discord update must not put an older Vantacord back.
 */
export async function deployBundledRuntime(ctx: OperationContext): ReturnType<typeof deployRuntime> {
    const installed = await readJsonFile<{ version?: unknown }>(
        join(ctx.paths.runtimeDir, RELEASE_MANIFEST_FILE),
    ).catch(() => null);
    if (
        typeof installed?.version === "string" &&
        compareVersions(installed.version, ctx.version) > 0 &&
        (await exists(join(ctx.paths.runtimeDir, "patcher.js")))
    ) {
        ctx.log.info(`Keeping Vantacord ${installed.version} in the data folder; this injector carries ${ctx.version}`);
        const noop = async () => undefined;
        return { deployed: true, undo: noop, commit: noop };
    }
    return deployRuntime(ctx.runtimeSource, ctx.paths, ctx.log);
}

/** The install steps on an installation whose app.asar is an original Discord archive. Shared with repair. */
export async function installSteps(tx: Transaction, installation: DiscordInstallation, ctx: OperationContext) {
    await tx.step("check-discord-closed", () => ensureClosed(installation, ctx));
    const app = appArchive(installation);
    const original = originalArchive(installation);
    const sha = await tx.step("validate-original", async () => {
        const info = await readArchive(app);
        if (info.kind !== "discord") throw new Error("app.asar is not an original Discord archive");
        return sha256File(app);
    });
    const backup = await tx.step("backup-original", () =>
        createBackup(ctx.paths, installation, app, "before install", ctx.log),
    );
    const runtime = await tx.step(
        "deploy-runtime",
        () => deployBundledRuntime(ctx),
        r => r.undo(),
    );
    await tx.step(
        "move-original",
        async () => {
            if (await exists(original)) throw new Error("_app.asar already exists; refusing to overwrite it");
            await rename(app, original);
        },
        async () => {
            if (!(await exists(app))) await rename(original, app);
        },
    );
    await writeLoaderAndRecord(tx, installation, ctx, sha, backup.id);
    await runtime.commit();
    return {
        message: runtime.deployed
            ? `Vantacord ${ctx.version} installed.`
            : `Vantacord ${ctx.version} loader installed. No runtime is built yet, so Discord starts unmodified.`,
        status: await evaluateStatus(installation, ctx),
        backupId: backup.id,
    };
}

/** Re-deploys the runtime and rewrites the loader on an installed or outdated installation. */
export async function update(installation: DiscordInstallation, ctx: OperationContext): Promise<OperationResult> {
    const before = await evaluateStatus(installation, ctx);
    if (before.status !== "installed" && before.status !== "outdated")
        return failure("update", installation.id, new Error(`Cannot update: ${before.reason}`));

    return runOperation("update", installation, ctx, async tx => {
        await tx.step("check-discord-closed", () => ensureClosed(installation, ctx));
        const record = ctx.state.get(installation.id);
        const originalSha = await tx.step("validate-original", () => sha256File(originalArchive(installation)));
        if (record && record.originalSha256 !== originalSha)
            ctx.log.warn("_app.asar differs from the archive recorded at install time; Discord may have changed it.");
        const runtime = await tx.step(
            "deploy-runtime",
            () => deployBundledRuntime(ctx),
            r => r.undo(),
        );
        await writeLoaderAndRecord(tx, installation, ctx, originalSha, record?.backupId ?? "");
        await runtime.commit();
        return { message: `Updated to Vantacord ${ctx.version}.`, status: await evaluateStatus(installation, ctx) };
    });
}
