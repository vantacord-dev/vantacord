// SPDX-License-Identifier: GPL-3.0-or-later

// Registered as a session preload, so Electron runs it before each page's own preload, in the
// page's isolated world and with the page's own sandbox. It only acts in the top frame of
// Discord's own origins: there it exposes the VantacordNative bridge (a fixed set of IPC calls
// the main process validates, never Node itself) and starts the renderer bundle in the page.
// Discord's own preload still runs afterwards, as Electron would run it anyway.

import { contextBridge, ipcRenderer, webFrame } from "electron";

import type { JsonObject, RuntimeInfo, UpdateNotice, VantacordNative } from "@vantacord/shared";
import { IPC_CHANNELS, VERSION } from "@vantacord/shared";

// Keep in sync with DISCORD_ORIGINS in packages/patcher/src/browserWindow.ts.
const DISCORD_ORIGINS = ["https://discord.com", "https://ptb.discord.com", "https://canary.discord.com"];

function log(level: "debug" | "info" | "warn" | "error", message: string, ...data: unknown[]): void {
    ipcRenderer.send(
        IPC_CHANNELS.log,
        level,
        "Preload",
        message,
        data.map(d => (d instanceof Error ? (d.stack ?? d.message) : d)),
    );
}

const native: VantacordNative = {
    settings: {
        get: () => (ipcRenderer.sendSync(IPC_CHANNELS.getSettings) as JsonObject | null) ?? {},
        set: settings => ipcRenderer.invoke(IPC_CHANNELS.setSettings, settings),
        onChange: listener => {
            const wrapped = (_event: unknown, settings: unknown) => {
                if (settings && typeof settings === "object" && !Array.isArray(settings))
                    listener(settings as JsonObject);
            };
            ipcRenderer.on(IPC_CHANNELS.settingsChanged, wrapped);
            return () => void ipcRenderer.removeListener(IPC_CHANNELS.settingsChanged, wrapped);
        },
        backups: () => ipcRenderer.invoke(IPC_CHANNELS.listSettingsBackups),
        restore: name => ipcRenderer.invoke(IPC_CHANNELS.restoreSettingsBackup, name),
    },
    quickCss: {
        get: () => ipcRenderer.invoke(IPC_CHANNELS.getQuickCss),
        set: css => ipcRenderer.invoke(IPC_CHANNELS.setQuickCss, css),
        onChange: listener => {
            const wrapped = (_event: unknown, css: unknown) => {
                if (typeof css === "string") listener(css);
            };
            ipcRenderer.on(IPC_CHANNELS.quickCssChanged, wrapped);
            return () => void ipcRenderer.removeListener(IPC_CHANNELS.quickCssChanged, wrapped);
        },
    },
    runtime: {
        getVersion: () => VERSION,
        getInfo: () => ipcRenderer.sendSync(IPC_CHANNELS.getRuntimeInfo) as RuntimeInfo,
    },
    log: (level, scope, message, ...data) => ipcRenderer.send(IPC_CHANNELS.log, level, scope, message, data),
    openExternal: url => ipcRenderer.invoke(IPC_CHANNELS.openExternal, url),
    latestRelease: () => ipcRenderer.invoke(IPC_CHANNELS.latestRelease),
    onUpdateNotice: listener =>
        void ipcRenderer.on(IPC_CHANNELS.updateNotice, (_event, notice: UpdateNotice) => listener(notice)),
    pluginHelper: (plugin, method, ...args) => ipcRenderer.invoke(IPC_CHANNELS.pluginHelper, plugin, method, args),
};

function start(): void {
    contextBridge.exposeInMainWorld("VantacordNative", native);

    const rendererJs = ipcRenderer.sendSync(IPC_CHANNELS.getRendererJs) as string | null;
    if (rendererJs) {
        // Runs in the page itself, before Discord's scripts, so the renderer can hook Discord's modules.
        webFrame
            .executeJavaScript(`${rendererJs}\n//# sourceURL=vantacord://vantacord/renderer.js`)
            .catch((error: unknown) => log("error", "Renderer bundle failed", error));
    } else {
        log("info", "No renderer bundle deployed; the bridge is available without it");
    }

    window.addEventListener("load", () => {
        // Confirms both bridges reached the page: ours, and Discord's own (from Discord's preload, which runs after this one).
        webFrame
            .executeJavaScript("[typeof window.VantacordNative, typeof window.DiscordNative].join(',')")
            .then((result: unknown) => {
                const [ours, discords] = String(result).split(",");
                log("info", `Page sees VantacordNative: ${ours}, DiscordNative: ${discords}`);
                ipcRenderer.send(IPC_CHANNELS.rendererReady);
            })
            .catch((error: unknown) => log("error", "Bridge check failed", error));
    });
}

if (window.top === window && DISCORD_ORIGINS.includes(location.origin)) {
    try {
        start();
    } catch (error) {
        log("error", "Vantacord preload failed; Discord continues without it", error);
    }
}
