// SPDX-License-Identifier: GPL-3.0-or-later

// The contract between Discord's renderer (through the preload bridge) and Vantacord's code in
// Discord's main process. Every channel is listed here; the main process validates each payload.

import type { JsonValue, LogLevel, ReleaseChannel } from "./types";

export const IPC_CHANNELS = {
    /** sendSync → JsonObject. The renderer needs settings before plugins start. */
    getSettings: "vantacord:settings:get",
    /** invoke(JsonObject) → void */
    setSettings: "vantacord:settings:set",
    /** main → renderer: JsonObject, when another Discord window saved the settings */
    settingsChanged: "vantacord:settings:changed",
    /** invoke → SettingsBackup[], newest first */
    listSettingsBackups: "vantacord:settings:backups",
    /** invoke(name) → void. Every window gets settingsChanged with the restored settings. */
    restoreSettingsBackup: "vantacord:settings:restore",
    /** invoke → string | null: the version of the latest release on GitHub. Only when the user turned it on. */
    latestRelease: "vantacord:release:latest",
    /** main → renderer: UpdateNotice, once each, to one window */
    updateNotice: "vantacord:update:notice",
    /** invoke → string */
    getQuickCss: "vantacord:quickcss:get",
    /** invoke(string) → void */
    setQuickCss: "vantacord:quickcss:set",
    /** main → renderer: string, when the QuickCSS file changes on disk */
    quickCssChanged: "vantacord:quickcss:changed",
    /** sendSync → RuntimeInfo */
    getRuntimeInfo: "vantacord:runtime:info",
    /** send(level, scope, message, data[]), fire and forget */
    log: "vantacord:log",
    /** invoke(url) → void */
    openExternal: "vantacord:open-external",
    /** sendSync → string | null. Preload only: the renderer bundle to run in the page. */
    getRendererJs: "vantacord:renderer:js",
    /** send(): the page loaded with Vantacord; clears the crash-loop counter */
    rendererReady: "vantacord:renderer:ready",
    /** invoke(plugin, method, args[]) → unknown. A plugin's main-process helper; the plugin must be enabled. */
    pluginHelper: "vantacord:plugin-helper",
} as const;

export type IpcChannel = (typeof IPC_CHANNELS)[keyof typeof IPC_CHANNELS];

/** Upper bounds for renderer-supplied data, so a buggy or hostile page cannot fill the disk or the log. */
export const IPC_LIMITS = {
    settingsBytes: 1024 * 1024,
    settingsDepth: 32,
    quickCssBytes: 1024 * 1024,
    logScopeLength: 120,
    logMessageLength: 4000,
    logDataItems: 8,
    urlLength: 2048,
    pluginHelperArgs: 8,
    /** JSON part of a helper call; savedMessages' vault and base64 media pass through here. */
    pluginHelperArgsBytes: 64 * 1024 * 1024,
    /** Binary (ArrayBuffer, typed array) part of a helper call: BigFileUpload's file. */
    pluginHelperBinaryBytes: 1024 * 1024 * 1024,
} as const;

/** Protocols openExternal accepts. Anything else (file:, javascript:, custom schemes) is refused. */
export const EXTERNAL_URL_PROTOCOLS = ["https:", "http:", "mailto:"] as const;

export type JsonObject = { [key: string]: JsonValue };

export type CompatibilityLevel = "supported" | "untested" | "unsupported";

export interface RuntimeInfo {
    vantacordVersion: string;
    /** Where Vantacord runs: Discord's desktop app, or a browser tab through the extension. */
    host: "desktop" | "web";
    platform: string;
    electron: string;
    chrome: string;
    node: string;
    discord: { channel: ReleaseChannel | null; version: string | null };
    compatibility: { level: CompatibilityLevel; reasons: string[] };
    /** True when Vantacord skipped its own setup this start (crash-loop guard). */
    safeMode: boolean;
}

/** An automatic copy of the settings file. */
export interface SettingsBackup {
    name: string;
    /** When it was made, in ms since 1970. */
    time: number;
    bytes: number;
}

/** Something automatic updates want the user to know. */
export interface UpdateNotice {
    /** ready: starts with the next Discord start. rolledBack: it did not start, the old version is back. customBuild: not installed over the user's own build. */
    kind: "ready" | "rolledBack" | "customBuild";
    version: string;
}

/** What the preload exposes to Discord's page as `window.VantacordNative`. */
export interface VantacordNative {
    settings: {
        get(): JsonObject;
        set(settings: JsonObject): Promise<void>;
        /** Called with the whole settings when another Discord window saved them; returns an unsubscribe function. */
        onChange(listener: (settings: JsonObject) => void): () => void;
        /** Desktop only. */
        backups?(): Promise<SettingsBackup[]>;
        restore?(name: string): Promise<void>;
    };
    quickCss: {
        get(): Promise<string>;
        set(css: string): Promise<void>;
        /** Called with the new CSS when the file changes; returns an unsubscribe function. */
        onChange(listener: (css: string) => void): () => void;
    };
    runtime: {
        getVersion(): string;
        getInfo(): RuntimeInfo;
    };
    log(level: LogLevel, scope: string, message: string, ...data: JsonValue[]): void;
    openExternal(url: string): Promise<void>;
    /** Asks GitHub for the latest release's version; null when it cannot tell. */
    latestRelease?(): Promise<string | null>;
    /** Desktop only: called with news from automatic updates. */
    onUpdateNotice?(listener: (notice: UpdateNotice) => void): void;
    /** Calls a plugin's main-process helper (its native.ts). Refused unless the plugin is enabled. */
    pluginHelper(plugin: string, method: string, ...args: JsonValue[]): Promise<unknown>;
}
