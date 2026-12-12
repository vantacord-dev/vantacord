// SPDX-License-Identifier: GPL-3.0-or-later

// Entry point of renderer.js. The preload runs it in Discord's page before Discord's own scripts.
// Order matters: settings and plugin patches must be in place before the webpack hook catches
// Discord's modules. Any failure here is logged and leaves Discord running unmodified.

import type { JsonObject } from "@vantacord/shared";
import { VERSION } from "@vantacord/shared";

import plugins, { installVencordCompat, startVencordCompat } from "~plugins";

import * as Api from "./api";
import { detectCapabilities, unappliedPatches } from "./compat";
import { logger } from "./core/logger";
import { getNative } from "./core/native";
import { patchStatuses } from "./core/patcher/source";
import { PluginManager, setActivePlugins } from "./core/plugins";
import { startQuickCss } from "./core/quickcss";
import type { SettingsBackend } from "./core/settings";
import { memoryBackend, setActiveSettings, SettingsStore } from "./core/settings";
import { startUi } from "./core/ui";
import { installWebpackHook } from "./core/webpack";
import { commonsReady, createRootReady, watchCommons } from "./core/webpack/common";
// Registers the settings window with openSettings().
import "./components/SettingsSection";

/** How long after React and Flux load to report patches that found no module. */
const PATCH_REPORT_DELAY_MS = 30_000;

export interface VantacordGlobal {
    version: string;
    /** Plugin objects by name: patched Discord code calls into them through `$self`. */
    plugins: Record<string, unknown>;
    manager: PluginManager;
    settings: SettingsStore;
    api: typeof Api;
}

declare global {
    interface Window {
        Vantacord?: VantacordGlobal;
    }
}

function start(): void {
    const native = getNative();
    const capabilities = detectCapabilities();
    logger.info(`Vantacord ${VERSION} starting in the page`, capabilities);

    const backend: SettingsBackend = native
        ? { load: () => native.settings.get(), save: (s: JsonObject) => native.settings.set(s) }
        : memoryBackend();
    if (!native) logger.warn("No desktop bridge: settings last only until the page reloads");
    const settings = new SettingsStore(backend);
    setActiveSettings(settings);
    installVencordCompat();
    startVencordCompat();

    const manager = new PluginManager(settings);
    setActivePlugins(manager);
    for (const plugin of plugins) manager.register(plugin);

    window.Vantacord = { version: VERSION, plugins: manager.plugins, manager, settings, api: Api };

    if (capabilities.eval) manager.applyPatches();
    else logger.error("The page does not allow eval; plugin patches to Discord's code are off");

    installWebpackHook();
    watchCommons();

    void commonsReady.then(async () => {
        await manager.startAll();
        setTimeout(() => {
            for (const patch of unappliedPatches(patchStatuses()))
                logger.warn(`Patch by ${patch.plugin} found no module (find: ${patch.find}); Discord may have changed`);
        }, PATCH_REPORT_DELAY_MS);
    });

    void Promise.all([commonsReady, createRootReady]).then(() => {
        if (!capabilities.constructedStyles)
            return logger.error("This page has no constructed stylesheets; the Vantacord UI is off");
        if (document.body) startUi();
        else document.addEventListener("DOMContentLoaded", () => startUi(), { once: true });
    });

    if (native && capabilities.constructedStyles) {
        startQuickCss(native.quickCss, settings).catch((error: unknown) =>
            logger.error("QuickCSS failed to start", error),
        );
    }
}

if (window.Vantacord) {
    logger.warn("Vantacord is already running in this page");
} else {
    try {
        start();
    } catch (error) {
        logger.error("Vantacord failed to start; Discord continues without it", error);
    }
}
