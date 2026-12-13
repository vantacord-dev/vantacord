// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Nightcord (https://source.nightcord.st/nightcord/nightcord) src/nightcordplugins/macOsButtons/native.ts at d3cca3f
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Nightcord, a Discord client mod
 * Copyright (c) 2024 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { BrowserWindow } from "electron";

function getWin(event: any) {
    // On récupère la fenêtre qui a envoyé l'événement IPC
    return BrowserWindow.fromWebContents(event.sender);
}

export function closeWindow(event: any) {
    getWin(event)?.close();
}

export function minimizeWindow(event: any) {
    getWin(event)?.minimize();
}

export function maximizeWindow(event: any) {
    const win = getWin(event);
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
}

export function isMaximized(event: any): boolean {
    return getWin(event)?.isMaximized() ?? false;
}
