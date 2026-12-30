// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from "node:path";

/**
 * Everything lives in the Vantacord data folder. The runtime itself is deployed to <data>/dist, so
 * the data folder is the runtime folder's parent: no configuration needs to reach Discord's process.
 */
export interface RuntimePaths {
    runtimeDir: string;
    dataDir: string;
    preloadFile: string;
    rendererFile: string;
    settingsDir: string;
    settingsFile: string;
    settingsBackupsDir: string;
    quickCssFile: string;
    logsDir: string;
    stateDir: string;
    bootStateFile: string;
    /** Automatic updates: the next runtime (staged), the last one (previous) and state.json. */
    updateDir: string;
}

export function runtimePaths(runtimeDir: string): RuntimePaths {
    const dataDir = join(runtimeDir, "..");
    const settingsDir = join(dataDir, "settings");
    const stateDir = join(dataDir, "state");
    return {
        runtimeDir,
        dataDir,
        preloadFile: join(runtimeDir, "preload.js"),
        rendererFile: join(runtimeDir, "renderer.js"),
        settingsDir,
        settingsFile: join(settingsDir, "settings.json"),
        settingsBackupsDir: join(settingsDir, "backups"),
        quickCssFile: join(settingsDir, "quickCss.css"),
        logsDir: join(dataDir, "logs"),
        stateDir,
        bootStateFile: join(stateDir, "boot.json"),
        updateDir: join(dataDir, "update"),
    };
}
