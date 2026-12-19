// SPDX-License-Identifier: GPL-3.0-or-later

// The contract between the injector window and its main process. Everything the window sends is
// untrusted: each request is checked here before the main process acts on it.

import type { LogEntry, ReleaseChannel } from "@vantacord/shared";
import { isReleaseChannel } from "@vantacord/shared";

import type { BackupInfo, InjectorSettings, InstallationInfo, OperationResult, RunningProcess } from "./types";
import { MAX_EXCLUDED_PLUGINS, PLUGIN_NAME_PATTERN } from "./types";

export const CHANNELS = {
    snapshot: "vantacord:snapshot",
    operation: "vantacord:operation",
    restore: "vantacord:restore",
    backups: "vantacord:backups",
    closeDiscord: "vantacord:close-discord",
    startDiscord: "vantacord:start-discord",
    addPath: "vantacord:add-path",
    removePath: "vantacord:remove-path",
    setSettings: "vantacord:set-settings",
    logs: "vantacord:logs",
    openFolder: "vantacord:open-folder",
    build: "vantacord:build",
    cancelBuild: "vantacord:cancel-build",
    pickPlugin: "vantacord:pick-plugin",
    installPlugin: "vantacord:install-plugin",
    uninstallPlugin: "vantacord:uninstall-plugin",
    installRelease: "vantacord:install-release",
    checkUpdate: "vantacord:check-update",
    installUpdate: "vantacord:install-update",
} as const;

export const EVENTS = {
    log: "vantacord:event-log",
    progress: "vantacord:event-progress",
    build: "vantacord:event-build",
} as const;

export const OPERATIONS = ["install", "update", "uninstall", "repair", "verify", "backup"] as const;
export type UiOperation = (typeof OPERATIONS)[number];

export const FOLDERS = ["data", "logs", "backups"] as const;
export type Folder = (typeof FOLDERS)[number];

export interface PluginFile {
    path: string;
    size: number;
    source: string;
}

/** A plugin the user picked, as PluginInstaller will copy it into userplugins. */
export interface PluginInspection {
    /** Folder name it will get in userplugins. */
    id: string;
    files: PluginFile[];
    /** Things worth a closer look. Hints only: a plugin can do harm without matching any of them. */
    warnings: string[];
    alreadyInstalled: boolean;
}

export interface PluginSummary {
    name: string;
    description: string;
    authors: string[];
    required: boolean;
    /** False when the deployed build left the plugin out (plugin selection). Older catalogs omit it. */
    included?: boolean;
}

export interface Snapshot {
    version: string;
    platform: string;
    dataDir: string;
    installations: InstallationInfo[];
    processes: RunningProcess[];
    settings: InjectorSettings;
    /** True when a deployed runtime exists in the data folder. */
    runtimeDeployed: boolean;
    /** Source checkout the build manager uses, or null when the injector runs outside one. */
    repoRoot: string | null;
    /** Plugins listed by the deployed runtime; empty until a runtime with plugins is deployed. */
    plugins: PluginSummary[];
    /** True while a build is running. */
    building: boolean;
    /** Folders in <repo>/userplugins; empty outside a source checkout. */
    userPlugins: string[];
}

export type BuildEvent =
    | { type: "output"; stream: "stdout" | "stderr"; text: string }
    | { type: "done"; ok: boolean; code: number | null; deployed: boolean; message: string };

export interface ProgressEvent {
    installId: string;
    step: string;
}

/** The API the preload script exposes to the window as `window.vantacord`. */
export interface InjectorApi {
    snapshot(): Promise<Snapshot>;
    operation(operation: UiOperation, installId: string): Promise<OperationResult>;
    restore(installId: string, backupId: string): Promise<OperationResult>;
    backups(installId: string): Promise<BackupInfo[]>;
    closeDiscord(channel: ReleaseChannel): Promise<{ ok: boolean; message: string }>;
    startDiscord(installId: string): Promise<{ ok: boolean; message: string }>;
    addPath(): Promise<{ ok: boolean; message: string }>;
    removePath(path: string): Promise<InjectorSettings>;
    setSettings(settings: InjectorSettings): Promise<InjectorSettings>;
    logs(): Promise<LogEntry[]>;
    openFolder(folder: Folder): Promise<void>;
    build(mode: "development" | "production"): Promise<{ ok: boolean; message: string }>;
    cancelBuild(): Promise<void>;
    /** Opens a picker and returns what would be installed, for review. Nothing is copied yet. */
    pickPlugin(kind: "file" | "folder"): Promise<PluginInspection | { cancelled: true }>;
    /** Installs the plugin from the last pickPlugin, exactly as reviewed. */
    installPlugin(): Promise<{ ok: boolean; message: string }>;
    uninstallPlugin(id: string): Promise<{ ok: boolean; message: string }>;
    /** Opens a folder picker and installs the runtime of the signed release found there. */
    installRelease(): Promise<{ ok: boolean; message: string } | { cancelled: true }>;
    /** Asks GitHub for the latest signed release. Only when the user clicks. */
    checkUpdate(): Promise<{ ok: boolean; message: string; version?: string; newer?: boolean }>;
    /** Downloads and installs the release the last checkUpdate found; on Windows the injector then updates itself. */
    installUpdate(): Promise<{ ok: boolean; message: string }>;
    onLog(listener: (entry: LogEntry) => void): () => void;
    onProgress(listener: (event: ProgressEvent) => void): () => void;
    onBuild(listener: (event: BuildEvent) => void): () => void;
}

export class ValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "ValidationError";
    }
}

function record(value: unknown, what: string): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value))
        throw new ValidationError(`${what} must be an object`);
    return value as Record<string, unknown>;
}

/** An installation id must be well formed and belong to an installation the main process detected itself. */
export function validateInstallId(value: unknown, known: ReadonlySet<string>): string {
    if (typeof value !== "string" || !/^[0-9a-f]{12}$/.test(value))
        throw new ValidationError("Invalid installation id");
    if (!known.has(value)) throw new ValidationError("Unknown installation; refresh and try again");
    return value;
}

export function validateOperation(value: unknown): UiOperation {
    if (typeof value !== "string" || !(OPERATIONS as readonly string[]).includes(value))
        throw new ValidationError("Unknown operation");
    return value as UiOperation;
}

export function validateBackupId(value: unknown): string {
    // Backup ids are folder names; this keeps them from naming anything outside the backups folder.
    if (typeof value !== "string" || !/^[\w.-]{1,128}$/.test(value) || value.startsWith("."))
        throw new ValidationError("Invalid backup id");
    return value;
}

export function validateChannel(value: unknown): ReleaseChannel {
    if (!isReleaseChannel(value)) throw new ValidationError("Invalid release channel");
    return value;
}

export function validateFolder(value: unknown): Folder {
    if (typeof value !== "string" || !(FOLDERS as readonly string[]).includes(value))
        throw new ValidationError("Invalid folder");
    return value as Folder;
}

export function validateBuildMode(value: unknown): "development" | "production" {
    if (value !== "development" && value !== "production") throw new ValidationError("Invalid build mode");
    return value;
}

/** A manual path may only be removed, never added, through this check: it must already be in the settings. */
export function validateKnownPath(value: unknown, manualPaths: readonly string[]): string {
    if (typeof value !== "string" || !manualPaths.includes(value))
        throw new ValidationError("Path is not in the manual path list");
    return value;
}

/** Settings from the window may not change manualPaths; paths are added only through the folder picker. */
export function validateSettingsUpdate(value: unknown, current: InjectorSettings): InjectorSettings {
    const raw = record(value, "Settings");
    const bool = (key: "closeDiscordAutomatically" | "restartDiscordAfter") => {
        const v = raw[key];
        if (v === undefined) return current[key];
        if (typeof v !== "boolean") throw new ValidationError(`${key} must be a boolean`);
        return v;
    };
    const excluded = raw["excludedPlugins"] ?? current.excludedPlugins;
    if (
        !Array.isArray(excluded) ||
        excluded.length > MAX_EXCLUDED_PLUGINS ||
        !excluded.every(n => typeof n === "string" && PLUGIN_NAME_PATTERN.test(n))
    )
        throw new ValidationError("excludedPlugins must be a list of plugin names");
    const level = raw["logLevel"] ?? current.logLevel;
    if (level !== "debug" && level !== "info" && level !== "warn" && level !== "error")
        throw new ValidationError("Invalid log level");
    return {
        closeDiscordAutomatically: bool("closeDiscordAutomatically"),
        restartDiscordAfter: bool("restartDiscordAfter"),
        logLevel: level,
        manualPaths: current.manualPaths,
        excludedPlugins: [...new Set(excluded as string[])],
    };
}
