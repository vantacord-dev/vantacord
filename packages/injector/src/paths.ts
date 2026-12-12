// SPDX-License-Identifier: GPL-3.0-or-later

import { homedir } from "node:os";
import { join } from "node:path";

import { APP_NAME } from "@vantacord/shared";

export interface InjectorPaths {
    /** Root of everything Vantacord stores; survives reinstalls and updates. */
    dataDir: string;
    /** Deployed runtime (patcher, preload, renderer) that the loader starts. */
    runtimeDir: string;
    /** Entry point the loader requires. */
    patcherFile: string;
    backupsDir: string;
    logsDir: string;
    /** Written by the loader inside Discord's process. */
    loaderLog: string;
    stateFile: string;
    settingsFile: string;
}

export interface Environment {
    platform: NodeJS.Platform;
    env: NodeJS.ProcessEnv;
    home: string;
}

export function currentEnvironment(): Environment {
    return { platform: process.platform, env: process.env, home: homedir() };
}

/** Per-user data folder: %APPDATA%\Vantacord, ~/Library/Application Support/Vantacord or $XDG_CONFIG_HOME/Vantacord. */
export function defaultDataDir({ platform, env, home }: Environment): string {
    const override = env["VANTACORD_DATA_DIR"];
    if (override) return override;
    switch (platform) {
        case "win32":
            return join(env["APPDATA"] ?? join(home, "AppData", "Roaming"), APP_NAME);
        case "darwin":
            return join(home, "Library", "Application Support", APP_NAME);
        default:
            return join(env["XDG_CONFIG_HOME"] ?? join(home, ".config"), APP_NAME);
    }
}

export function resolvePaths(dataDir: string): InjectorPaths {
    const runtimeDir = join(dataDir, "dist");
    const logsDir = join(dataDir, "logs");
    return {
        dataDir,
        runtimeDir,
        patcherFile: join(runtimeDir, "patcher.js"),
        backupsDir: join(dataDir, "backups"),
        logsDir,
        loaderLog: join(logsDir, "loader.log"),
        stateFile: join(dataDir, "injector", "state.json"),
        settingsFile: join(dataDir, "injector", "settings.json"),
    };
}
