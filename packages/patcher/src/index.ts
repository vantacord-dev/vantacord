// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's code in Discord's main process. The loader (resources/app.asar) requires this file.
// Contract with the loader: either start Discord ourselves, or throw before doing so, in which case
// the loader starts Discord unmodified. Problems in Vantacord's own setup never stop Discord.

import { join } from "node:path";

import type { WebContents } from "electron";
import { app, ipcMain, shell } from "electron";
import originalFs from "original-fs";

import type { RuntimeInfo } from "@vantacord/shared";
import { consoleSink, Logger, VERSION } from "@vantacord/shared";

import { readArchivePackageJson } from "./archive";
import type { BootContext } from "./bootstrap";
import {
    checkCompatibility,
    decideBoot,
    readBootState,
    resolveBootContext,
    startDiscord,
    writeBootState,
} from "./bootstrap";
import { onceGlobalDefined, preloadEverySession, watchDiscordPages } from "./browserWindow";
import { createFileSink } from "./files";
import { registerIpc } from "./ipc";
import { runtimePaths } from "./paths";
import { coreFlag, SettingsStore } from "./settings";
import { installHostUpdateHook } from "./updater";

/** A window that loads and stays up this long counts as a good start for the crash-loop guard. */
const HEALTHY_AFTER_MS = 20_000;

const mainModule = require.main;
if (!mainModule) throw new Error("Vantacord must be started by its loader");

// Throws (and lets the loader take over) when Discord's original archive cannot be found.
const ctx: BootContext = resolveBootContext(mainModule.filename);

const paths = runtimePaths(__dirname);
const log = new Logger("Vantacord", { sinks: [consoleSink, createFileSink(join(paths.logsDir, "vantacord.log"))] });

function setUp(): void {
    log.info(
        `Vantacord ${VERSION} starting in Discord ${ctx.discord.channel ?? "?"} ${ctx.discord.version ?? "?"} (Electron ${process.versions.electron ?? "?"})`,
    );
    const settings = new SettingsStore(paths.settingsFile, log.child("Settings"));
    const compatibility = checkCompatibility(process.versions.electron);
    const boot = decideBoot(readBootState(paths.bootStateFile));
    writeBootState(paths.bootStateFile, boot.next);

    const runtimeInfo: RuntimeInfo = {
        vantacordVersion: VERSION,
        platform: process.platform,
        electron: process.versions.electron ?? "",
        chrome: process.versions.chrome ?? "",
        node: process.versions.node,
        discord: ctx.discord,
        compatibility,
        safeMode: boot.safeMode,
    };

    if (boot.safeMode) {
        log.error("Discord failed to load several times in a row with Vantacord. Starting without it this time.");
        return;
    }
    if (compatibility.level === "unsupported") {
        log.error(`Runtime not supported, starting Discord without Vantacord: ${compatibility.reasons.join("; ")}`);
        return;
    }
    for (const reason of compatibility.reasons) log.warn(reason);

    const onRendererReady = (sender: WebContents) => {
        log.info(`Discord page loaded with Vantacord (${sender.getURL()})`);
        const timer = setTimeout(() => {
            if (!sender.isDestroyed()) writeBootState(paths.bootStateFile, { pending: 0 });
        }, HEALTHY_AFTER_MS);
        sender.once("destroyed", () => clearTimeout(timer));
    };

    registerIpc({
        ipcMain,
        paths,
        settings,
        runtimeInfo,
        log: log.child("IPC"),
        openExternal: url => shell.openExternal(url),
        onRendererReady,
    });

    preloadEverySession(app, paths.preloadFile, log.child("Window"));
    watchDiscordPages(app, log.child("Window"));

    if (coreFlag(settings.get(), "enableDevTools")) {
        // FRAGILE: Discord's desktop core only opens DevTools when this appSettings key is set.
        onceGlobalDefined<{ set(key: string, value: unknown): void }>("appSettings", appSettings => {
            appSettings.set("DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING", true);
            log.info("DevTools enabled (core.enableDevTools)");
        });
    }

    installHostUpdateHook(
        app,
        process.execPath,
        {
            readdir: dir => originalFs.readdirSync(dir),
            exists: path => originalFs.existsSync(path),
            rename: (from, to) => originalFs.renameSync(from, to),
            copyFile: (from, to) => originalFs.copyFileSync(from, to),
            unlink: path => originalFs.unlinkSync(path),
        },
        archive => readArchivePackageJson(archive, originalFs),
        log.child("Updater"),
    );
    log.info("Main-process integration ready");
}

try {
    setUp();
} catch (error) {
    log.error("Vantacord setup failed; Discord starts, but parts of Vantacord may be inactive this session", error);
}

// app.setAppPath exists at runtime but is missing from Electron's type definitions.
startDiscord(ctx, app as unknown as { setAppPath(path: string): void }, mainModule);
