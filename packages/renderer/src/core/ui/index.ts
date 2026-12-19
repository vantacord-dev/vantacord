// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's UI layer: one React root (Discord's React DOM) in a container of its own, rendering
// "layers" such as the floating toolbar and the settings window. Nothing here touches Discord's
// own component tree, so it keeps working when Discord's UI code changes.

import type { ReactNode } from "react";

import { injectStyles } from "../../styles";
import { logger } from "../logger";
import { activePlugins } from "../plugins";
import { activeSettings } from "../settings";
import { showToast } from "../toast";
import type { ReactRoot } from "../webpack/common";
import { Common } from "../webpack/common";
import { React } from "./react";

const log = logger.child("UI");

export const HOST_ID = "vantacord-ui";

const layers = new Map<string, ReactNode>();
const layerListeners = new Set<() => void>();
let layerVersion = 0;
let root: ReactRoot | undefined;

function notifyLayers(): void {
    layerVersion++;
    for (const listener of layerListeners) listener();
}

/** Shows `node` as the layer named `key` (replacing an earlier one of that name). */
export function setLayer(key: string, node: ReactNode): void {
    layers.set(key, node);
    notifyLayers();
}

export function removeLayer(key: string): void {
    if (layers.delete(key)) notifyLayers();
}

export function hasLayer(key: string): boolean {
    return layers.has(key);
}

function Layers() {
    React.useSyncExternalStore(
        listener => {
            layerListeners.add(listener);
            return () => void layerListeners.delete(listener);
        },
        () => layerVersion,
    );
    return React.createElement(
        "div",
        { className: "vc-root" },
        [...layers].map(([key, node]) => React.createElement(React.Fragment, { key }, node)),
    );
}

/** Mounts the UI layer. Needs Discord's React and React DOM; returns false when they are missing. */
export function startUi(): boolean {
    if (root) return true;
    if (!Common.React || !Common.createRoot) {
        log.error("Discord's React DOM was not found; the Vantacord UI is unavailable");
        return false;
    }
    injectStyles();
    const host = document.createElement("div");
    host.id = HOST_ID;
    document.body.appendChild(host);
    root = Common.createRoot(host);
    root.render(React.createElement(Layers));
    return true;
}

export function stopUi(): void {
    root?.unmount();
    root = undefined;
    document.getElementById(HOST_ID)?.remove();
    layers.clear();
}

export function uiReady(): boolean {
    return !!root;
}

/** Re-renders whenever settings or plugin state change; returns the current stores. */
export function useVantacord() {
    const settings = activeSettings();
    const manager = activePlugins();
    React.useSyncExternalStore(
        listener => {
            const a = settings.subscribe("*", listener);
            const b = manager?.subscribe(listener);
            return () => {
                a();
                b?.();
            };
        },
        () => `${settings.version}:${manager?.version ?? 0}`,
    );
    return { settings, manager };
}

export type SettingsTab = "plugins" | "profiles" | "quickcss" | "health" | "vantacord";

type SettingsOpener = (tab: SettingsTab, plugin?: string) => void;
let opener: SettingsOpener | undefined;

/** Set by the settings UI module, which owns the window's component (kept apart to avoid an import cycle). */
export function setSettingsOpener(fn: SettingsOpener): void {
    opener = fn;
}

/** Opens Vantacord's settings window, optionally on a tab or a plugin's settings. */
export function openSettings(tab: SettingsTab = "plugins", plugin?: string): void {
    if (!root || !opener) {
        showToast("Vantacord's settings are not available yet (Discord has not finished loading).", {
            type: "failure",
        });
        return;
    }
    opener(tab, plugin);
}
