// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { Logger, ReleaseChannel } from "@vantacord/shared";
import { VERSION } from "@vantacord/shared";

import type { PluginSummary } from "./api";
import { listBackups } from "./backup";
import { detectInstallations } from "./detect";
import { readJsonFile } from "./fsutil";
import type { OperationContext } from "./install";
import { install, update } from "./install";
import type { Environment, InjectorPaths } from "./paths";
import { closeDiscord, listDiscordProcesses, startDiscord } from "./process";
import { backupNow, repair, restoreBackup, verify } from "./repair";
import { InstallState, loadSettings, saveSettings } from "./state";
import type { BackupInfo, InjectorSettings, InstallationInfo, OperationName, OperationResult } from "./types";
import { uninstall } from "./uninstall";

/** Walks up from `start` to the Vantacord source checkout, if the injector runs from one. */
/**
 * Where the runtime to deploy comes from. A packaged injector carries one in `runtime/` next to its
 * code and ignores any checkout around it; run from a checkout, it deploys the checkout's build.
 */
export function locateRuntime(codeDir: string): { repoRoot: string | null; runtimeSource: string | null } {
    const bundled = join(codeDir, "runtime");
    if (existsSync(join(bundled, "patcher.js"))) return { repoRoot: null, runtimeSource: bundled };
    const repoRoot = findRepoRoot(codeDir);
    return { repoRoot, runtimeSource: repoRoot ? join(repoRoot, "dist", "runtime") : null };
}

export function findRepoRoot(start: string): string | null {
    let dir = start;
    for (;;) {
        const pkg = join(dir, "package.json");
        if (existsSync(join(dir, "pnpm-workspace.yaml")) && existsSync(pkg)) {
            try {
                if ((JSON.parse(readFileSync(pkg, "utf8")) as { name?: unknown }).name === "vantacord") return dir;
            } catch {
                // Not ours; keep walking.
            }
        }
        const parent = dirname(dir);
        if (parent === dir) return null;
        dir = parent;
    }
}

export interface ServiceOptions {
    env: Environment;
    paths: InjectorPaths;
    log: Logger;
    /** Folder with the built runtime to deploy, or null. */
    runtimeSource: string | null;
    version?: string;
    isDiscordRunning?: OperationContext["isDiscordRunning"];
}

/** Everything the window and the CLI can do, over one state file and one settings file. */
export class InjectorService {
    readonly env: Environment;
    readonly paths: InjectorPaths;
    readonly log: Logger;
    readonly version: string;
    runtimeSource: string | null;
    settings!: InjectorSettings;
    state!: InstallState;
    installations: InstallationInfo[] = [];
    #isDiscordRunning: OperationContext["isDiscordRunning"];
    #busy: string | null = null;

    private constructor(options: ServiceOptions) {
        this.env = options.env;
        this.paths = options.paths;
        this.log = options.log;
        this.version = options.version ?? VERSION;
        this.runtimeSource = options.runtimeSource;
        this.#isDiscordRunning = options.isDiscordRunning;
    }

    static async create(options: ServiceOptions): Promise<InjectorService> {
        const service = new InjectorService(options);
        service.settings = await loadSettings(options.paths);
        service.state = await InstallState.load(options.paths);
        service.log.setLevel(service.settings.logLevel);
        return service;
    }

    get busy(): string | null {
        return this.#busy;
    }

    /** Runs one exclusive task; a second one while another runs is refused rather than queued. */
    async exclusive<T>(name: string, task: () => Promise<T>): Promise<T> {
        if (this.#busy) throw new Error(`Busy: ${this.#busy} is still running`);
        this.#busy = name;
        try {
            return await task();
        } finally {
            this.#busy = null;
        }
    }

    context(onStep?: (step: string) => void): OperationContext {
        return {
            paths: this.paths,
            version: this.version,
            state: this.state,
            log: this.log,
            runtimeSource: this.runtimeSource,
            ...(onStep ? { onStep } : {}),
            ...(this.#isDiscordRunning ? { isDiscordRunning: this.#isDiscordRunning } : {}),
        };
    }

    async detect(): Promise<InstallationInfo[]> {
        this.installations = await detectInstallations(this.env, this.settings.manualPaths, {
            paths: this.paths,
            version: this.version,
            state: this.state,
        });
        return this.installations;
    }

    knownIds(): Set<string> {
        return new Set(this.installations.map(i => i.id));
    }

    find(id: string): InstallationInfo {
        const installation = this.installations.find(i => i.id === id);
        if (!installation) throw new Error("Unknown installation; refresh and try again");
        return installation;
    }

    findByChannel(channel: ReleaseChannel): InstallationInfo[] {
        return this.installations.filter(i => i.channel === channel);
    }

    /**
     * Runs an operation. When Discord is running and closeDiscordAutomatically is on, closes it
     * first; when restartDiscordAfter is on and Discord was closed here, starts it again afterwards.
     */
    async run(
        operation: Exclude<OperationName, "restore">,
        id: string,
        onStep?: (step: string) => void,
    ): Promise<OperationResult> {
        return this.exclusive(operation, async () => {
            const installation = this.find(id);
            const ctx = this.context(onStep);
            const mutates = operation !== "verify" && operation !== "backup";
            const closed = mutates ? await this.#closeIfAllowed(installation) : false;
            let result: OperationResult;
            switch (operation) {
                case "install":
                    result = await install(installation, ctx);
                    break;
                case "update":
                    result = await update(installation, ctx);
                    break;
                case "uninstall":
                    result = await uninstall(installation, ctx);
                    break;
                case "repair":
                    result = await repair(installation, ctx);
                    break;
                case "verify":
                    result = await verify(installation, ctx);
                    break;
                case "backup":
                    result = await backupNow(installation, ctx);
                    break;
            }
            if (closed && this.settings.restartDiscordAfter)
                await startDiscord(installation, this.log).catch(() => undefined);
            await this.detect();
            return result;
        });
    }

    async restore(id: string, backupId: string): Promise<OperationResult> {
        return this.exclusive("restore", async () => {
            const installation = this.find(id);
            const closed = await this.#closeIfAllowed(installation);
            const result = await restoreBackup(installation, this.context(), backupId);
            if (closed && this.settings.restartDiscordAfter)
                await startDiscord(installation, this.log).catch(() => undefined);
            await this.detect();
            return result;
        });
    }

    async #closeIfAllowed(installation: InstallationInfo): Promise<boolean> {
        if (!this.settings.closeDiscordAutomatically || !installation.channel) return false;
        const running = (await listDiscordProcesses()).some(p => p.channel === installation.channel);
        if (!running) return false;
        await closeDiscord(installation.channel, this.log);
        return true;
    }

    backups(id: string): Promise<BackupInfo[]> {
        return listBackups(this.paths, this.find(id).id);
    }

    async updateSettings(next: InjectorSettings): Promise<InjectorSettings> {
        this.settings = await saveSettings(this.paths, next);
        this.log.setLevel(this.settings.logLevel);
        return this.settings;
    }

    runtimeDeployed(): boolean {
        return existsSync(this.paths.patcherFile);
    }

    /**
     * The plugin catalog (plugins.json, written by `pnpm build`): the deployed runtime's, or before
     * the first deploy, the one the injector would deploy.
     */
    async plugins(): Promise<PluginSummary[]> {
        const read = (dir: string | null) =>
            dir ? readJsonFile<unknown>(join(dir, "plugins.json")).catch(() => null) : Promise.resolve(null);
        const raw = (await read(this.paths.runtimeDir)) ?? (await read(this.runtimeSource));
        if (!Array.isArray(raw)) return [];
        return raw
            .filter((p): p is Record<string, unknown> => !!p && typeof p === "object")
            .filter(p => typeof p["name"] === "string")
            .map(p => ({
                name: String(p["name"]),
                description: typeof p["description"] === "string" ? p["description"] : "",
                authors: Array.isArray(p["authors"])
                    ? p["authors"].filter((a): a is string => typeof a === "string")
                    : [],
                required: p["required"] === true,
                included: p["included"] !== false,
            }));
    }
}
