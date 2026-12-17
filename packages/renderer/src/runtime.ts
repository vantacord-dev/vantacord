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
import { startServerRules } from "./core/profiles";
import { startQuickCss } from "./core/quickcss";
import type { SettingsBackend } from "./core/settings";
import { memoryBackend, setActiveSettings, SettingsStore } from "./core/settings";
import { startUi } from "./core/ui";
import { runPatchReport } from "./core/patcher/report";
import { getWebpackRequire, installWebpackHook, seenRuntimes, webpackFound } from "./core/webpack";
import { Common, commonsReady, createRootReady, recheckCommons, watchCommons } from "./core/webpack/common";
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

const WEBPACK_REPORT_DELAY_MS = 10_000;
/** After webpack is found, how long React and the Flux dispatcher may take before the start counts as stalled. */
const COMMONS_REPORT_DELAY_MS = 15_000;

/** Webpack chunk arrays on the page (`webpackChunk<name>`), with how many chunks each holds. */
function webpackChunkGlobals(): Record<string, number> {
    const found: Record<string, number> = {};
    for (const key of Object.keys(window))
        if (key.startsWith("webpackChunk")) {
            const value = (window as unknown as Record<string, unknown>)[key];
            found[key] = Array.isArray(value) ? value.length : -1;
        }
    return found;
}

function start(): void {
    const native = getNative();
    const capabilities = detectCapabilities();
    logger.info(`Vantacord ${VERSION} starting in the page`, {
        ...capabilities,
        readyState: document.readyState,
        scripts: document.scripts.length,
        chunkArrays: webpackChunkGlobals(),
    });

    const backend: SettingsBackend = native
        ? {
              load: () => native.settings.get(),
              save: (s: JsonObject) => native.settings.set(s),
              onExternalChange: listener => void native.settings.onChange(listener),
          }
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
    setTimeout(() => {
        // Pages without Discord's bundle (popout windows) have nothing to find.
        if (getWebpackRequire() || Object.keys(webpackChunkGlobals()).length === 0) return;
        // Says what the page has, so a changed Discord bundle can be told apart from a late start.
        logger.error("Discord's webpack was not found", {
            readyState: document.readyState,
            chunkArrays: webpackChunkGlobals(),
            hookStillInstalled: Object.getOwnPropertyDescriptor(Function.prototype, "m") !== undefined,
            assetScripts: [...document.scripts].filter(s => s.src.includes("/assets/")).length,
            runtimes: seenRuntimes,
        });
    }, WEBPACK_REPORT_DELAY_MS);

    // A start that found webpack but never React or the Flux dispatcher used to stop without a word.
    void webpackFound.then(wreq =>
        setTimeout(() => {
            if (Common.React && Common.FluxDispatcher) return;
            const { foundLate, missing } = recheckCommons();
            const details = {
                foundLate,
                missing,
                modulesRun: Object.keys(wreq.c ?? {}).length,
                factories: Object.keys(wreq.m).length,
            };
            if (missing.length) logger.error("Plugins cannot start: Discord's shared modules were not found", details);
            else logger.warn("Found Discord's shared modules only in webpack's cache; starting plugins late", details);
        }, COMMONS_REPORT_DELAY_MS),
    );

    void commonsReady.then(async () => {
        await manager.startAll();
        startServerRules(settings, manager);
        // Development: a one-off report on every patch (see core/patcher/report.ts).
        if (settings.getCore("patchReportOnStart", false)) {
            settings.setCore("patchReportOnStart", false);
            setTimeout(() => {
                const wreq = getWebpackRequire();
                if (wreq) void runPatchReport(wreq, Object.values(manager.plugins));
            }, PATCH_REPORT_DELAY_MS / 3);
        }
        setTimeout(() => {
            // Most of these are features Discord loads on first use, so one line, not a warning per patch.
            const waiting = unappliedPatches(patchStatuses()).filter(p => !p.noWarn);
            if (waiting.length)
                logger.info(
                    `${waiting.length} patches are waiting for code Discord loads on first use (${[...new Set(waiting.map(p => p.plugin))].join(", ")}). ` +
                        'To check that none is broken, set "patchReportOnStart" under "core" and restart Discord.',
                );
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
