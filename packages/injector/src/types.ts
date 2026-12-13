// SPDX-License-Identifier: GPL-3.0-or-later

import type { InstallStatus, ReleaseChannel } from "@vantacord/shared";

/** A Discord installation found on disk, before its Vantacord status is evaluated. */
export interface DiscordInstallation {
    /** Stable identifier derived from installDir; survives Discord updates on Windows. */
    id: string;
    /** Display name, e.g. "Discord PTB". */
    name: string;
    channel: ReleaseChannel | null;
    /** Discord host version from build_info.json, e.g. "1.0.1239". */
    discordVersion: string | null;
    /** Folder that identifies the installation across updates (on Windows, the folder holding app-* versions). */
    installDir: string;
    /** Folder containing app.asar for the active version. */
    resourcesDir: string;
    source: "auto" | "manual";
    writable: boolean;
}

export type Compatibility = "compatible" | "unknown" | "incompatible";

export interface InstallationStatus {
    status: InstallStatus;
    /** Human-readable explanation of the status. */
    reason: string;
    /** Version of the installed Vantacord loader, when one is present. */
    vantacordVersion: string | null;
    /** Name of another client mod occupying the installation, when detected. */
    otherMod: string | null;
    compatibility: Compatibility;
}

export type InstallationInfo = DiscordInstallation & InstallationStatus;

export interface BackupInfo {
    id: string;
    installId: string;
    channel: ReleaseChannel | null;
    discordVersion: string | null;
    createdAt: string;
    reason: string;
    sha256: string;
    size: number;
    /** Absolute path of the stored archive. */
    file: string;
}

export type OperationName = "install" | "update" | "uninstall" | "repair" | "verify" | "backup" | "restore";

export interface VerifyCheck {
    name: string;
    ok: boolean;
    detail: string;
}

export interface OperationResult {
    ok: boolean;
    operation: OperationName;
    installId: string;
    message: string;
    /** Step names that completed, in order. */
    steps: string[];
    /** True when a failure was rolled back completely; false when rollback itself failed. */
    rolledBack?: boolean;
    status?: InstallationStatus;
    backupId?: string;
    checks?: VerifyCheck[];
}

/** Persisted record of a Vantacord installation, used to detect Discord updates and to restore originals. */
export interface InstallRecord {
    installId: string;
    channel: ReleaseChannel | null;
    installDir: string;
    resourcesDir: string;
    discordVersion: string | null;
    vantacordVersion: string;
    /** sha256 of the original Discord app.asar that _app.asar must match. */
    originalSha256: string;
    backupId: string;
    installedAt: string;
    updatedAt: string;
}

export interface InjectorSettings {
    /** Close running Discord automatically instead of asking. */
    closeDiscordAutomatically: boolean;
    /** Start Discord again after a successful operation. */
    restartDiscordAfter: boolean;
    logLevel: "debug" | "info" | "warn" | "error";
    /** Installation folders the user added by hand. */
    manualPaths: string[];
    /** Built-in plugins the Build manager leaves out of the build. */
    excludedPlugins: string[];
}

/** A plugin name as builds accept it (`--exclude`). */
export const PLUGIN_NAME_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;
export const MAX_EXCLUDED_PLUGINS = 500;

export const DEFAULT_SETTINGS: InjectorSettings = {
    closeDiscordAutomatically: false,
    restartDiscordAfter: true,
    logLevel: "info",
    manualPaths: [],
    excludedPlugins: [],
};

export interface RunningProcess {
    pid: number;
    name: string;
    channel: ReleaseChannel;
}
