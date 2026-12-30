// SPDX-License-Identifier: GPL-3.0-or-later

// Automatic updates, off unless the user turns on core.autoUpdate. While Discord runs, a newer release is
// downloaded, checked (signature, size, SHA-256) and unpacked into <data>/update/staged. The next Discord start
// swaps it in before anything else runs and keeps the old runtime in <data>/update/previous until the new one
// has stayed up. If the crash-loop guard trips first, or the new runtime throws, the old one comes back and that
// version is not installed again. The injector itself is not updated: that needs a process (security rule 2).

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import { join } from "node:path";

import type { Fetch } from "@vantacord/injector/update";
import { checkForUpdate, downloadUpdate } from "@vantacord/injector/update";
import { unpackRuntime } from "@vantacord/injector/verify";
import type { Logger, UpdateNotice } from "@vantacord/shared";
import { compareVersions } from "@vantacord/shared";

import { CRASH_LOOP_THRESHOLD, readBootState, writeBootState } from "./bootstrap";
import { writeFileAtomicSync } from "./files";
import type { RuntimePaths } from "./paths";
import type { SettingsStore } from "./settings";
import { coreFlag } from "./settings";

export const AUTO_UPDATE_SETTING = "autoUpdate";
const FIRST_CHECK_MS = 30_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

export interface UpdateState {
    /** Waits in staged/. `pid`: the Discord process that put it there, which must be gone before the swap. */
    staged?: { version: string; pid: number };
    /** Swapped in, not yet proven to start; the old runtime is in previous/. */
    trial?: string;
    /** Went back from this version: never installed automatically again. */
    rejected?: string;
    /** The user has not been told about `rejected` yet. */
    tellRejected?: boolean;
}

const stateFile = (paths: RuntimePaths) => join(paths.updateDir, "state.json");
const stagedDir = (paths: RuntimePaths) => join(paths.updateDir, "staged");
const previousDir = (paths: RuntimePaths) => join(paths.updateDir, "previous");

export function readUpdateState(paths: RuntimePaths): UpdateState {
    try {
        const raw = JSON.parse(readFileSync(stateFile(paths), "utf8")) as Record<string, unknown> | null;
        const staged = raw?.["staged"] as Record<string, unknown> | undefined;
        return {
            ...(typeof staged?.["version"] === "string" && typeof staged["pid"] === "number"
                ? { staged: { version: staged["version"], pid: staged["pid"] } }
                : {}),
            ...(typeof raw?.["trial"] === "string" ? { trial: raw["trial"] } : {}),
            ...(typeof raw?.["rejected"] === "string" ? { rejected: raw["rejected"] } : {}),
            ...(raw?.["tellRejected"] === true ? { tellRejected: true } : {}),
        };
    } catch {
        return {}; // Missing or damaged: nothing staged, nothing on trial.
    }
}

function writeUpdateState(paths: RuntimePaths, state: UpdateState): void {
    writeFileAtomicSync(stateFile(paths), JSON.stringify(state) + "\n");
}

function processAlive(pid: number): boolean {
    try {
        process.kill(pid, 0); // Signal 0 only asks whether it exists.
        return true;
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "EPERM";
    }
}

/** Puts `next` in the runtime folder and the runtime that was there in `aside`; undone if it fails halfway. */
function swap(paths: RuntimePaths, next: string, aside: string): void {
    rmSync(aside, { recursive: true, force: true });
    renameSync(paths.runtimeDir, aside);
    try {
        renameSync(next, paths.runtimeDir);
    } catch (error) {
        renameSync(aside, paths.runtimeDir);
        throw error;
    }
}

export interface SwitchOptions {
    /** The version of the code that is running now. */
    current: string;
    /** Automatic updates are on, and this is not the user's own build. */
    allowed: boolean;
    log: Logger;
    alive?: (pid: number) => boolean;
}

/**
 * Run first at every start. Returns true when the runtime folder now holds another version, which the caller
 * then starts instead of itself: the staged update, or the old runtime after an update that kept failing.
 */
export function switchRuntime(
    paths: RuntimePaths,
    { current, allowed, log, alive = processAlive }: SwitchOptions,
): boolean {
    const state = readUpdateState(paths);
    if (state.trial === current && readBootState(paths.bootStateFile).pending >= CRASH_LOOP_THRESHOLD)
        return rollBack(paths, log);
    const { staged, ...rest } = state;
    if (!staged) return false;
    if (!allowed || compareVersions(staged.version, current) <= 0 || !existsSync(stagedDir(paths))) {
        writeUpdateState(paths, rest);
        rmSync(stagedDir(paths), { recursive: true, force: true });
        return false;
    }
    // Clicking Discord's icon again, or opening another channel, starts a second process beside a running one.
    // shortcut: asks only about the process that staged it; another channel left running reads the new page code
    // after a reload. Track every running process if that ever causes trouble.
    if (alive(staged.pid)) return false;
    // Written first: if this process dies during the swap, the next start still knows about the old runtime.
    writeUpdateState(paths, { ...rest, trial: staged.version });
    try {
        swap(paths, stagedDir(paths), previousDir(paths));
    } catch (error) {
        writeUpdateState(paths, state);
        throw error;
    }
    writeBootState(paths.bootStateFile, { pending: 0 });
    log.info(`Updated Vantacord ${current} -> ${staged.version}`);
    return true;
}

/** Brings the old runtime back after an update that did not start. False when there is none. */
export function rollBack(paths: RuntimePaths, log: Logger): boolean {
    const { trial, ...rest } = readUpdateState(paths);
    if (!trial || !existsSync(previousDir(paths))) return false;
    const failed = join(paths.updateDir, "failed");
    swap(paths, previousDir(paths), failed);
    writeUpdateState(paths, { ...rest, rejected: trial, tellRejected: true });
    writeBootState(paths.bootStateFile, { pending: 0 });
    rmSync(failed, { recursive: true, force: true });
    log.error(`Vantacord ${trial} did not start properly; the previous version is back`);
    return true;
}

/** Discord's window loaded and stayed up: the update is good, and the old runtime can go. */
export function acceptUpdate(paths: RuntimePaths): void {
    const { trial, ...rest } = readUpdateState(paths);
    if (!trial) return;
    writeUpdateState(paths, rest);
    rmSync(previousDir(paths), { recursive: true, force: true });
}

export interface AutoUpdaterOptions {
    paths: RuntimePaths;
    settings: SettingsStore;
    log: Logger;
    fetch: Fetch;
    notify: (notice: UpdateNotice) => void;
    current: string;
    customBuild: boolean;
    /** For tests; the release keys built into Vantacord otherwise. */
    keys?: readonly string[];
}

export class AutoUpdater {
    readonly #options: AutoUpdaterOptions;
    #busy = false;
    /** The version the user was last told about in this run. */
    #told = "";

    constructor(options: AutoUpdaterOptions) {
        this.#options = options;
    }

    get #enabled(): boolean {
        return coreFlag(this.#options.settings.get(), AUTO_UPDATE_SETTING);
    }

    start(): void {
        const { paths, settings, notify } = this.#options;
        const state = readUpdateState(paths);
        if (state.rejected && state.tellRejected) {
            notify({ kind: "rolledBack", version: state.rejected });
            const { tellRejected: _told, ...rest } = state;
            writeUpdateState(paths, rest);
        }
        setTimeout(() => void this.check(), FIRST_CHECK_MS).unref();
        setInterval(() => void this.check(), CHECK_EVERY_MS).unref();
        let was = this.#enabled;
        settings.onChange(() => {
            const now = this.#enabled;
            if (now && !was) void this.check();
            was = now;
        });
    }

    /** One check, and the download when there is something new. Never throws: a failure waits for the next check. */
    async check(): Promise<void> {
        if (this.#busy || !this.#enabled) return;
        this.#busy = true;
        try {
            await this.#update();
        } catch (error) {
            this.#options.log.warn("Automatic update failed; trying again later", error);
        } finally {
            this.#busy = false;
        }
    }

    #tell(kind: UpdateNotice["kind"], version: string): void {
        if (this.#told === version) return;
        this.#told = version;
        this.#options.notify({ kind, version });
    }

    async #update(): Promise<void> {
        const { paths, log, fetch, current, customBuild, keys } = this.#options;
        const found = await checkForUpdate(fetch, { current, ...(keys ? { keys } : {}) });
        const { version } = found.manifest;
        const state = readUpdateState(paths);
        if (!found.newer || state.rejected === version) return;
        if (customBuild) return this.#tell("customBuild", version);
        if (state.staged?.version !== version || !existsSync(stagedDir(paths))) {
            const download = await downloadUpdate(fetch, found, null);
            const unpacked = join(paths.updateDir, `unpacking-${process.pid}`);
            try {
                mkdirSync(paths.updateDir, { recursive: true });
                await rm(unpacked, { recursive: true, force: true });
                await unpackRuntime(download.dir, found.manifest, unpacked);
                if (!this.#enabled) return; // Turned off during the download.
                await rm(stagedDir(paths), { recursive: true, force: true });
                await rename(unpacked, stagedDir(paths));
            } finally {
                await rm(unpacked, { recursive: true, force: true });
                await rm(download.dir, { recursive: true, force: true });
            }
            log.info(`Vantacord ${version} is downloaded and checked; it starts with the next Discord start`);
        }
        writeUpdateState(paths, { ...readUpdateState(paths), staged: { version, pid: process.pid } });
        this.#tell("ready", version);
    }
}
