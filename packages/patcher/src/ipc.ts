// SPDX-License-Identifier: GPL-3.0-or-later

import type { FSWatcher } from "node:fs";
import { existsSync, mkdirSync, readFileSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname } from "node:path";

import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";

import type { JsonObject, JsonValue, Logger, RuntimeInfo, UpdateNotice } from "@vantacord/shared";
import {
    EXTERNAL_URL_PROTOCOLS,
    GITHUB_REPO_URL,
    IPC_CHANNELS,
    IPC_LIMITS,
    isLogLevel,
    parseReleaseManifest,
    RELEASE_MANIFEST_FILE,
} from "@vantacord/shared";

import { isDiscordUrl } from "./browserWindow";
import { writeFileAtomicSync } from "./files";
import type { RuntimePaths } from "./paths";
import type { SettingsStore } from "./settings";
import { coreFlag } from "./settings";

export class IpcValidationError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "IpcValidationError";
    }
}

/** Must be a plain JSON object within the size and depth limits. Returns a deep copy. */
export function validateSettings(value: unknown): JsonObject {
    if (!value || typeof value !== "object" || Object.getPrototypeOf(value) !== Object.prototype)
        throw new IpcValidationError("Settings must be an object");
    const check = (v: unknown, depth: number): void => {
        if (depth > IPC_LIMITS.settingsDepth) throw new IpcValidationError("Settings are nested too deeply");
        if (v === null || typeof v === "string" || typeof v === "boolean") return;
        if (typeof v === "number") {
            if (!Number.isFinite(v)) throw new IpcValidationError("Settings may only contain finite numbers");
            return;
        }
        if (Array.isArray(v)) return v.forEach(item => check(item, depth + 1));
        if (typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype) {
            for (const item of Object.values(v)) check(item, depth + 1);
            return;
        }
        throw new IpcValidationError(`Settings may not contain ${typeof v}`);
    };
    check(value, 0);
    const json = JSON.stringify(value);
    if (json.length > IPC_LIMITS.settingsBytes) throw new IpcValidationError("Settings are too large");
    return JSON.parse(json) as JsonObject;
}

export function validateCss(value: unknown): string {
    if (typeof value !== "string") throw new IpcValidationError("CSS must be a string");
    if (value.length > IPC_LIMITS.quickCssBytes) throw new IpcValidationError("CSS is too large");
    return value;
}

export function validateExternalUrl(value: unknown): string {
    if (typeof value !== "string" || value.length > IPC_LIMITS.urlLength) throw new IpcValidationError("Invalid URL");
    let url: URL;
    try {
        url = new URL(value);
    } catch {
        throw new IpcValidationError("Malformed URL");
    }
    if (!(EXTERNAL_URL_PROTOCOLS as readonly string[]).includes(url.protocol))
        throw new IpcValidationError(`Protocol ${url.protocol} is not allowed`);
    return url.href;
}

export function validateLog(level: unknown, scope: unknown, message: unknown, data: unknown) {
    if (!isLogLevel(level)) throw new IpcValidationError("Invalid log level");
    if (typeof scope !== "string" || typeof message !== "string") throw new IpcValidationError("Invalid log entry");
    const items = Array.isArray(data) ? (data as JsonValue[]).slice(0, IPC_LIMITS.logDataItems) : [];
    return {
        level,
        scope: scope.slice(0, IPC_LIMITS.logScopeLength).replace(/[^\w.-]/g, "_") || "Renderer",
        message: message.slice(0, IPC_LIMITS.logMessageLength),
        data: items,
    };
}

/** A plugin's main-process helpers: functions called with the IPC event, then the plugin's arguments. */
export type PluginHelpers = Record<string, Record<string, unknown>>;

/**
 * Checks a helper call: a known plugin and function, the plugin enabled in the user's settings, and
 * JSON arguments within the limits. Returns the function to call.
 */
export function validatePluginHelperCall(
    helpers: PluginHelpers,
    settings: JsonObject,
    plugin: unknown,
    method: unknown,
    args: unknown,
): (...args: unknown[]) => unknown {
    if (typeof plugin !== "string" || typeof method !== "string") throw new IpcValidationError("Invalid helper name");
    const module = Object.hasOwn(helpers, plugin) ? helpers[plugin] : undefined;
    const fn = module && Object.hasOwn(module, method) ? module[method] : undefined;
    if (typeof fn !== "function") throw new IpcValidationError(`${plugin} has no helper ${method}`);
    const plugins = settings["plugins"];
    const entry = plugins && typeof plugins === "object" && !Array.isArray(plugins) ? plugins[plugin] : undefined;
    const enabled = entry && typeof entry === "object" && !Array.isArray(entry) ? entry["enabled"] : undefined;
    if (enabled !== true) throw new IpcValidationError(`${plugin} is not enabled`);
    if (!Array.isArray(args) || args.length > IPC_LIMITS.pluginHelperArgs)
        throw new IpcValidationError("Invalid helper arguments");
    let json: string;
    let binaryBytes = 0;
    try {
        // Binary values (a file to upload) are counted, not serialized.
        json = JSON.stringify(args, (_key, value: unknown) => {
            if (!isBinary(value)) return value;
            binaryBytes += value.byteLength;
            return null;
        });
    } catch {
        throw new IpcValidationError("Helper arguments must be JSON");
    }
    if (json.length > IPC_LIMITS.pluginHelperArgsBytes || binaryBytes > IPC_LIMITS.pluginHelperBinaryBytes)
        throw new IpcValidationError("Helper arguments are too large");
    if (JSON.stringify(JSON.parse(json)) !== json || !isPlainJson(args))
        throw new IpcValidationError("Helper arguments must be JSON");
    return fn as (...args: unknown[]) => unknown;
}

function isBinary(value: unknown): value is ArrayBuffer | ArrayBufferView {
    return value instanceof ArrayBuffer || ArrayBuffer.isView(value);
}

/** Plain JSON values, plus binary leaves (ArrayBuffer, typed arrays) that IPC copies as they are. */
function isPlainJson(value: unknown): boolean {
    if (isBinary(value)) return true;
    if (value === null || ["string", "boolean"].includes(typeof value)) return true;
    if (typeof value === "number") return Number.isFinite(value);
    if (Array.isArray(value)) return value.every(isPlainJson);
    if (typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
        return Object.values(value as object).every(isPlainJson);
    return false;
}

export interface IpcDeps {
    ipcMain: IpcMain;
    paths: RuntimePaths;
    settings: SettingsStore;
    runtimeInfo: RuntimeInfo;
    log: Logger;
    openExternal: (url: string) => Promise<void>;
    onRendererReady: (sender: WebContents) => void;
    /** Plugins' main-process helpers, by plugin name. */
    pluginHelpers?: PluginHelpers;
    /** GET a URL as text (for the opt-in release check). */
    fetchText?: (url: string) => Promise<string>;
}

export const LATEST_RELEASE_URL = `${GITHUB_REPO_URL}/releases/latest/download/${RELEASE_MANIFEST_FILE}`;

/** The latest release's version, when the user turned the check on. Only shown, never installed, so the signature is not needed here. */
export async function latestReleaseVersion(
    settings: JsonObject,
    fetchText: ((url: string) => Promise<string>) | undefined,
): Promise<string | null> {
    if (!coreFlag(settings, "checkForUpdates") || !fetchText) return null;
    const text = await fetchText(LATEST_RELEASE_URL);
    if (text.length > 256 * 1024) return null;
    return parseReleaseManifest(JSON.parse(text)).version;
}

/** Only the top frame of a page showing Discord may call the bridge; iframes and other pages may not. */
export function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    const frame = event.senderFrame;
    return !!frame && frame === event.sender.mainFrame && isDiscordUrl(frame.url);
}

export function registerIpc(deps: IpcDeps): {
    broadcastQuickCss: () => Promise<void>;
    /** Tells one open window, or the first that opens. */
    sendUpdateNotice: (notice: UpdateNotice) => void;
} {
    const { ipcMain, paths, settings, log } = deps;
    const rendererLog = log.child("Renderer");

    const sync = (channel: string, handler: () => unknown) =>
        ipcMain.on(channel, event => {
            if (!isTrustedSender(event)) {
                log.warn(`Refused ${channel} from an untrusted sender`);
                event.returnValue = null; // a sendSync caller waits forever without a return value
                return;
            }
            try {
                event.returnValue = handler();
            } catch (error) {
                log.error(`${channel} failed`, error);
                event.returnValue = null;
            }
        });
    const handle = (channel: string, handler: (...args: unknown[]) => unknown) =>
        ipcMain.handle(channel, (event, ...args: unknown[]) => {
            if (!isTrustedSender(event)) throw new Error(`Refused ${channel} from an untrusted sender`);
            return handler(...args);
        });

    // Discord windows with Vantacord (the main window and popouts), told of each other's settings saves.
    const subscribers = new Set<WebContents>();

    sync(IPC_CHANNELS.getSettings, () => settings.get());
    ipcMain.handle(IPC_CHANNELS.setSettings, (event, value: unknown) => {
        if (!isTrustedSender(event)) throw new Error(`Refused ${IPC_CHANNELS.setSettings} from an untrusted sender`);
        const next = validateSettings(value);
        settings.set(next);
        for (const contents of subscribers)
            if (contents !== event.sender && !contents.isDestroyed()) contents.send(IPC_CHANNELS.settingsChanged, next);
    });
    handle(IPC_CHANNELS.listSettingsBackups, () => settings.backups());
    handle(IPC_CHANNELS.restoreSettingsBackup, name => {
        if (typeof name !== "string") throw new IpcValidationError("Backup name must be a string");
        const restored = settings.restore(name);
        for (const contents of subscribers)
            if (!contents.isDestroyed()) contents.send(IPC_CHANNELS.settingsChanged, restored);
    });
    handle(IPC_CHANNELS.latestRelease, () =>
        latestReleaseVersion(settings.get(), deps.fetchText).catch((error: unknown) => {
            log.warn("Could not check for a new release", error);
            return null;
        }),
    );
    handle(IPC_CHANNELS.getQuickCss, () => readFile(paths.quickCssFile, "utf8").catch(() => ""));
    handle(IPC_CHANNELS.setQuickCss, value => writeFileAtomicSync(paths.quickCssFile, validateCss(value)));
    sync(IPC_CHANNELS.getRuntimeInfo, () => deps.runtimeInfo);
    sync(IPC_CHANNELS.getRendererJs, () =>
        existsSync(paths.rendererFile) ? readFileSync(paths.rendererFile, "utf8") : null,
    );
    handle(IPC_CHANNELS.openExternal, value => deps.openExternal(validateExternalUrl(value)));
    ipcMain.handle(IPC_CHANNELS.pluginHelper, (event, plugin: unknown, method: unknown, args: unknown) => {
        if (!isTrustedSender(event)) throw new Error(`Refused ${IPC_CHANNELS.pluginHelper} from an untrusted sender`);
        const fn = validatePluginHelperCall(deps.pluginHelpers ?? {}, settings.get(), plugin, method, args);
        return fn(event, ...(args as unknown[]));
    });

    ipcMain.on(IPC_CHANNELS.log, (event, level: unknown, scope: unknown, message: unknown, data: unknown) => {
        if (!isTrustedSender(event)) return;
        try {
            const entry = validateLog(level, scope, message, data);
            rendererLog.child(entry.scope)[entry.level](entry.message, ...entry.data);
        } catch (error) {
            log.warn("Dropped an invalid log entry from the renderer", error);
        }
    });
    ipcMain.on(IPC_CHANNELS.rendererReady, event => {
        if (isTrustedSender(event)) deps.onRendererReady(event.sender);
    });

    // Push QuickCSS edits made on disk (any editor) to every injected window.
    const broadcastQuickCss = async () => {
        const css = await readFile(paths.quickCssFile, "utf8").catch(() => "");
        for (const contents of subscribers)
            if (!contents.isDestroyed()) contents.send(IPC_CHANNELS.quickCssChanged, css);
    };
    const notices: UpdateNotice[] = [];
    const deliverNotices = () => {
        const target = [...subscribers].find(contents => !contents.isDestroyed());
        if (target) for (const notice of notices.splice(0)) target.send(IPC_CHANNELS.updateNotice, notice);
    };
    const sendUpdateNotice = (notice: UpdateNotice) => {
        notices.push(notice);
        deliverNotices();
    };
    let watcher: FSWatcher | null = null;
    let timer: NodeJS.Timeout | undefined;
    ipcMain.on(IPC_CHANNELS.rendererReady, event => {
        if (!isTrustedSender(event)) return;
        subscribers.add(event.sender);
        event.sender.once("destroyed", () => subscribers.delete(event.sender));
        deliverNotices();
        if (watcher) return;
        try {
            mkdirSync(dirname(paths.quickCssFile), { recursive: true });
            if (!existsSync(paths.quickCssFile)) writeFileAtomicSync(paths.quickCssFile, "");
            // Watch the folder: editors and our own atomic writes replace the file, which ends a file watch.
            const name = basename(paths.quickCssFile);
            watcher = watch(dirname(paths.quickCssFile), { persistent: false }, (_event, changed) => {
                if (changed !== name) return;
                clearTimeout(timer);
                timer = setTimeout(() => void broadcastQuickCss(), 50);
            });
        } catch (error) {
            log.warn("Could not watch the QuickCSS file", error);
        }
    });

    return { broadcastQuickCss, sendUpdateNotice };
}
