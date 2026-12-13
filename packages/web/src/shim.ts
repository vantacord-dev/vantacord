// SPDX-License-Identifier: GPL-3.0-or-later

// The browser's stand-in for the desktop bridge (VantacordNative). It runs in Discord's page before
// Discord's own scripts, so the shared renderer finds it exactly where the preload puts it on desktop.
// Settings and QuickCSS live in the page's localStorage under Vantacord's own keys; nothing else in
// that storage is read. Desktop-only features (plugin helpers, DevTools) report that they need the app.

import type { JsonObject, ReleaseChannel, RuntimeInfo, VantacordNative } from "@vantacord/shared";
import { IPC_LIMITS, VERSION } from "@vantacord/shared";

export const SETTINGS_KEY = "VantacordSettings";
export const QUICKCSS_KEY = "VantacordQuickCss";

/** Discord removes window.localStorage once its code runs; this runs first and keeps the reference. */
function captureStorage(): Storage | undefined {
    try {
        return window.localStorage;
    } catch {
        return undefined; // Storage disabled by the browser: settings last until the page reloads.
    }
}

export function channelFromHost(host: string): ReleaseChannel {
    if (host.startsWith("ptb.")) return "ptb";
    if (host.startsWith("canary.")) return "canary";
    return "stable";
}

function byteLength(text: string): number {
    return new TextEncoder().encode(text).length;
}

export function createWebNative(storage = captureStorage(), location: Location = window.location): VantacordNative {
    const memory = new Map<string, string>();
    const read = (key: string) => (storage ? storage.getItem(key) : (memory.get(key) ?? null));
    const write = (key: string, value: string) => (storage ? storage.setItem(key, value) : memory.set(key, value));
    const cssListeners = new Set<(css: string) => void>();

    // Another Discord tab saved QuickCSS: apply it here too.
    window.addEventListener("storage", event => {
        if (event.key === QUICKCSS_KEY) for (const l of cssListeners) l(event.newValue ?? "");
    });

    const info: RuntimeInfo = {
        vantacordVersion: VERSION,
        host: "web",
        platform: navigator.userAgent,
        electron: "",
        chrome: "",
        node: "",
        discord: { channel: channelFromHost(location.hostname), version: null },
        // The browser runs whatever Discord serves; each patch reports whether it found its code.
        compatibility: { level: "untested", reasons: ["Running in a browser tab"] },
        safeMode: false,
    };

    return {
        settings: {
            get(): JsonObject {
                try {
                    const value: unknown = JSON.parse(read(SETTINGS_KEY) ?? "{}");
                    return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonObject) : {};
                } catch {
                    return {}; // Damaged settings: start from the defaults rather than not at all.
                }
            },
            async set(settings: JsonObject) {
                const text = JSON.stringify(settings);
                if (byteLength(text) > IPC_LIMITS.settingsBytes) throw new Error("Settings are too large to save");
                write(SETTINGS_KEY, text);
            },
            // Other tabs' saves arrive as storage events, so one tab does not put back its old copy.
            onChange(listener: (settings: JsonObject) => void) {
                const onStorage = (event: StorageEvent) => {
                    if (event.key !== SETTINGS_KEY || !event.newValue) return;
                    try {
                        const value: unknown = JSON.parse(event.newValue);
                        if (value && typeof value === "object" && !Array.isArray(value)) listener(value as JsonObject);
                    } catch {
                        // A damaged value is ignored; this tab keeps its settings.
                    }
                };
                window.addEventListener("storage", onStorage);
                return () => window.removeEventListener("storage", onStorage);
            },
        },
        quickCss: {
            async get() {
                return read(QUICKCSS_KEY) ?? "";
            },
            async set(css: string) {
                if (byteLength(css) > IPC_LIMITS.quickCssBytes) throw new Error("QuickCSS is too large to save");
                write(QUICKCSS_KEY, css);
                for (const l of cssListeners) l(css);
            },
            onChange(listener) {
                cssListeners.add(listener);
                return () => void cssListeners.delete(listener);
            },
        },
        runtime: {
            getVersion: () => VERSION,
            getInfo: () => info,
        },
        // The renderer's logger already writes to the console; there is no log file in a browser.
        log: () => undefined,
        async openExternal(url: string) {
            const parsed = new URL(url);
            if (parsed.protocol !== "https:" && parsed.protocol !== "http:")
                throw new Error("Only web links can be opened");
            window.open(parsed.href, "_blank", "noopener,noreferrer");
        },
        async pluginHelper(plugin: string) {
            throw new Error(`${plugin} needs the Vantacord desktop app for this feature`);
        },
    };
}
