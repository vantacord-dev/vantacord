// SPDX-License-Identifier: GPL-3.0-or-later

// Runs sandboxed: only "electron" can be required, and only this fixed API crosses to the page.

import { contextBridge, ipcRenderer } from "electron";

import type { InjectorApi } from "./api";
import { CHANNELS, EVENTS } from "./api";

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
    const wrapped = (_event: unknown, payload: T) => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
}

const api: InjectorApi = {
    snapshot: () => ipcRenderer.invoke(CHANNELS.snapshot),
    operation: (operation, installId) => ipcRenderer.invoke(CHANNELS.operation, operation, installId),
    restore: (installId, backupId) => ipcRenderer.invoke(CHANNELS.restore, installId, backupId),
    backups: installId => ipcRenderer.invoke(CHANNELS.backups, installId),
    closeDiscord: channel => ipcRenderer.invoke(CHANNELS.closeDiscord, channel),
    startDiscord: installId => ipcRenderer.invoke(CHANNELS.startDiscord, installId),
    addPath: () => ipcRenderer.invoke(CHANNELS.addPath),
    removePath: path => ipcRenderer.invoke(CHANNELS.removePath, path),
    setSettings: settings => ipcRenderer.invoke(CHANNELS.setSettings, settings),
    logs: () => ipcRenderer.invoke(CHANNELS.logs),
    openFolder: folder => ipcRenderer.invoke(CHANNELS.openFolder, folder),
    build: mode => ipcRenderer.invoke(CHANNELS.build, mode),
    cancelBuild: () => ipcRenderer.invoke(CHANNELS.cancelBuild),
    pickPlugin: kind => ipcRenderer.invoke(CHANNELS.pickPlugin, kind),
    installPlugin: () => ipcRenderer.invoke(CHANNELS.installPlugin),
    uninstallPlugin: id => ipcRenderer.invoke(CHANNELS.uninstallPlugin, id),
    installRelease: () => ipcRenderer.invoke(CHANNELS.installRelease),
    checkUpdate: () => ipcRenderer.invoke(CHANNELS.checkUpdate),
    installUpdate: () => ipcRenderer.invoke(CHANNELS.installUpdate),
    onLog: listener => subscribe(EVENTS.log, listener),
    onProgress: listener => subscribe(EVENTS.progress, listener),
    onBuild: listener => subscribe(EVENTS.build, listener),
};

contextBridge.exposeInMainWorld("vantacord", api);
