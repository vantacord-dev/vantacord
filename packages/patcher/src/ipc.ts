// SPDX-License-Identifier: GPL-3.0-or-later

import type { FSWatcher } from "node:fs";
import { existsSync, mkdirSync, readFileSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename, dirname } from "node:path";

import type { IpcMain, IpcMainEvent, IpcMainInvokeEvent, WebContents } from "electron";

import type { JsonObject, JsonValue, Logger, RuntimeInfo } from "@vantacord/shared";
import { EXTERNAL_URL_PROTOCOLS, IPC_CHANNELS, IPC_LIMITS, isLogLevel } from "@vantacord/shared";

import { isDiscordUrl } from "./browserWindow";
import { writeFileAtomicSync } from "./files";
import type { RuntimePaths } from "./paths";
import type { SettingsStore } from "./settings";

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

export interface IpcDeps {
    ipcMain: IpcMain;
    paths: RuntimePaths;
    settings: SettingsStore;
    runtimeInfo: RuntimeInfo;
    log: Logger;
    openExternal: (url: string) => Promise<void>;
    onRendererReady: (sender: WebContents) => void;
}

/** Only the top frame of a page showing Discord may call the bridge; iframes and other pages may not. */
export function isTrustedSender(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
    const frame = event.senderFrame;
    return !!frame && frame === event.sender.mainFrame && isDiscordUrl(frame.url);
}

export function registerIpc(deps: IpcDeps): { broadcastQuickCss: () => Promise<void> } {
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

    sync(IPC_CHANNELS.getSettings, () => settings.get());
    handle(IPC_CHANNELS.setSettings, value => settings.set(validateSettings(value)));
    handle(IPC_CHANNELS.getQuickCss, () => readFile(paths.quickCssFile, "utf8").catch(() => ""));
    handle(IPC_CHANNELS.setQuickCss, value => writeFileAtomicSync(paths.quickCssFile, validateCss(value)));
    sync(IPC_CHANNELS.getRuntimeInfo, () => deps.runtimeInfo);
    sync(IPC_CHANNELS.getRendererJs, () =>
        existsSync(paths.rendererFile) ? readFileSync(paths.rendererFile, "utf8") : null,
    );
    handle(IPC_CHANNELS.openExternal, value => deps.openExternal(validateExternalUrl(value)));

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
    const subscribers = new Set<WebContents>();
    const broadcastQuickCss = async () => {
        const css = await readFile(paths.quickCssFile, "utf8").catch(() => "");
        for (const contents of subscribers)
            if (!contents.isDestroyed()) contents.send(IPC_CHANNELS.quickCssChanged, css);
    };
    let watcher: FSWatcher | null = null;
    let timer: NodeJS.Timeout | undefined;
    ipcMain.on(IPC_CHANNELS.rendererReady, event => {
        if (!isTrustedSender(event)) return;
        subscribers.add(event.sender);
        event.sender.once("destroyed", () => subscribers.delete(event.sender));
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

    return { broadcastQuickCss };
}
