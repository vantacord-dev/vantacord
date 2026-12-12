// SPDX-License-Identifier: GPL-3.0-or-later

import { basename, dirname, join } from "node:path";

import type { Logger } from "@vantacord/shared";
import { compareVersions } from "@vantacord/shared";

/** File operations that must not treat .asar files as folders (original-fs inside Electron). */
export interface FileOps {
    readdir(dir: string): string[];
    exists(path: string): boolean;
    rename(from: string, to: string): void;
    copyFile(from: string, to: string): void;
    unlink(path: string): void;
}

/** Reads package.json from inside an archive, or returns null when it cannot. */
export type ReadArchivePackage = (archive: string) => Record<string, unknown> | null;

export type RepatchResult =
    | { action: "none"; reason: string }
    | { action: "skipped"; reason: string }
    | { action: "patched"; from: string; to: string };

const APP_DIR = /^app-\d+(\.\d+)*$/;

function isLoader(pkg: Record<string, unknown> | null): boolean {
    const marker = pkg?.["vantacord"];
    return !!marker && typeof marker === "object";
}

/**
 * After a Windows Discord update (a new app-<version> folder beside the running one), moves the
 * new version's original app.asar to _app.asar and copies the running loader in, so Vantacord
 * survives the update without a trip to the injector. Every check failing means "leave it alone".
 * The injector later refreshes its install record and backup (Repair).
 */
export function repatchLatest(execPath: string, fs: FileOps, readPackage: ReadArchivePackage): RepatchResult {
    const currentDir = dirname(execPath);
    const current = basename(currentDir);
    if (!APP_DIR.test(current)) return { action: "none", reason: "not a versioned (Squirrel) install" };
    const installDir = dirname(currentDir);

    const newest = fs
        .readdir(installDir)
        .filter(name => APP_DIR.test(name))
        .sort((a, b) => compareVersions(b.slice(4), a.slice(4)))[0];
    if (!newest || compareVersions(newest.slice(4), current.slice(4)) <= 0)
        return { action: "none", reason: "no newer Discord version installed" };

    const loader = join(currentDir, "resources", "app.asar");
    const resources = join(installDir, newest, "resources");
    const newApp = join(resources, "app.asar");
    const newOriginal = join(resources, "_app.asar");

    if (!isLoader(readPackage(loader)))
        return { action: "skipped", reason: "the running app.asar is not a Vantacord loader" };
    if (fs.exists(newOriginal)) return { action: "skipped", reason: `${newest} already has an _app.asar` };
    if (fs.exists(join(resources, "app")))
        return { action: "skipped", reason: `${newest} has a resources/app folder (another mod)` };
    if (!fs.exists(newApp)) return { action: "skipped", reason: `${newest} has no app.asar yet` };
    const newPkg = readPackage(newApp);
    if (!newPkg || newPkg["name"] !== "discord" || typeof newPkg["main"] !== "string" || isLoader(newPkg))
        return { action: "skipped", reason: `${newest}/resources/app.asar is not an original Discord archive` };

    fs.rename(newApp, newOriginal);
    try {
        fs.copyFile(loader, newApp);
        if (!isLoader(readPackage(newApp))) throw new Error("copied loader is not readable");
    } catch (error) {
        if (fs.exists(newApp)) fs.unlink(newApp);
        fs.rename(newOriginal, newApp);
        throw error;
    }
    return { action: "patched", from: current, to: newest };
}

/**
 * Discord's Windows updater installs the new version, then quits; the next start runs the new
 * folder. Re-patching on before-quit (as Vencord does) covers both "restart to update" and a
 * normal quit after a background update.
 * FRAGILE: relies on Discord quitting through app.quit() before starting the new version.
 */
export function installHostUpdateHook(
    app: { on(event: "before-quit", listener: () => void): unknown },
    execPath: string,
    fs: FileOps,
    readPackage: ReadArchivePackage,
    log: Logger,
): void {
    if (process.platform !== "win32") return;
    app.on("before-quit", () => {
        try {
            const result = repatchLatest(execPath, fs, readPackage);
            if (result.action === "patched")
                log.info(`Discord updated ${result.from} -> ${result.to}; Vantacord re-applied`);
            else if (result.action === "skipped") log.warn(`Discord update not re-patched: ${result.reason}`);
        } catch (error) {
            log.error("Re-patching after a Discord update failed; run Repair in the injector", error);
        }
    });
}
