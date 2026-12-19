// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdirSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import type { IpcMainInvokeEvent, WebContents } from "electron";
import { app, BrowserWindow, dialog, ipcMain, net, session, shell } from "electron";

import { createMemorySink, Logger } from "@vantacord/shared";

import type { BuildEvent, PluginInspection, Snapshot } from "./api";
import {
    CHANNELS,
    EVENTS,
    validateBackupId,
    validateBuildMode,
    validateChannel,
    validateFolder,
    validateInstallId,
    validateKnownPath,
    validateOperation,
    validateSettingsUpdate,
} from "./api";
import { BuildManager } from "./buildManager";
import { resolveManualPath } from "./detect";
import { deployRuntime } from "./install";
import { createFileSink } from "./logging";
import { currentEnvironment, defaultDataDir, resolvePaths } from "./paths";
import { closeDiscord, listDiscordProcesses, runSetup, startDiscord } from "./process";
import { installRelease } from "./release";
import { InjectorService, locateRuntime } from "./service";
import type { UpdateCheck } from "./update";
import { checkForUpdate, downloadUpdate } from "./update";
import { inspectPlugin, installPlugin, listUserPlugins, uninstallPlugin } from "./userPlugins";

// Inside Electron, fs treats .asar files as folders. The injector must see them as plain files.
process.noAsar = true;

const UI_DIR = join(__dirname, "ui");
const UI_INDEX = join(UI_DIR, "index.html");

const env = currentEnvironment();
const paths = resolvePaths(defaultDataDir(env));
const memory = createMemorySink(2000);
const log = new Logger("Injector", { sinks: [memory.sink, createFileSink(paths.logsDir)] });
const { repoRoot, runtimeSource } = locateRuntime(__dirname);
const builder = repoRoot ? new BuildManager(repoRoot, log.child("Build")) : null;

let window: BrowserWindow | null = null;

function send(channel: string, payload: unknown): void {
    if (window && !window.isDestroyed()) window.webContents.send(channel, payload);
}
log.addSink(entry => send(EVENTS.log, entry));

/** Only our own page, loaded from the app folder, may call the injector. */
function assertTrustedSender(event: IpcMainInvokeEvent): void {
    const url = event.senderFrame?.url ?? "";
    if (
        event.sender !== window?.webContents ||
        !url.startsWith("file://") ||
        !decodeURIComponent(new URL(url).pathname).replace(/\\/g, "/").endsWith("/ui/index.html")
    )
        throw new Error("Rejected IPC call from an untrusted sender");
}

function handle(channel: string, handler: (...args: unknown[]) => unknown): void {
    ipcMain.handle(channel, async (event, ...args: unknown[]) => {
        assertTrustedSender(event);
        return handler(...args);
    });
}

async function main(): Promise<void> {
    if (!app.requestSingleInstanceLock()) {
        app.quit();
        return;
    }
    app.on("second-instance", () => {
        if (window?.isMinimized()) window.restore();
        window?.focus();
    });

    const service = await InjectorService.create({
        env,
        paths,
        log,
        runtimeSource,
    });
    log.info(`Vantacord injector ${service.version} started. Data folder: ${paths.dataDir}`);

    const snapshot = async (): Promise<Snapshot> => ({
        version: service.version,
        platform: env.platform,
        dataDir: paths.dataDir,
        installations: await service.detect(),
        processes: await listDiscordProcesses().catch(() => []),
        settings: service.settings,
        runtimeDeployed: service.runtimeDeployed(),
        repoRoot,
        plugins: await service.plugins(),
        building: builder?.running ?? false,
        userPlugins: repoRoot ? await listUserPlugins(join(repoRoot, "userplugins")) : [],
    });

    handle(CHANNELS.snapshot, snapshot);
    handle(CHANNELS.operation, (operation, installId) => {
        const op = validateOperation(operation);
        const id = validateInstallId(installId, service.knownIds());
        return service.run(op, id, step => send(EVENTS.progress, { installId: id, step }));
    });
    handle(CHANNELS.restore, (installId, backupId) =>
        service.restore(validateInstallId(installId, service.knownIds()), validateBackupId(backupId)),
    );
    handle(CHANNELS.backups, installId => service.backups(validateInstallId(installId, service.knownIds())));
    handle(CHANNELS.closeDiscord, async channel => {
        try {
            await closeDiscord(validateChannel(channel), log);
            return { ok: true, message: "Discord closed." };
        } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
    });
    handle(CHANNELS.startDiscord, async installId => {
        const installation = service.find(validateInstallId(installId, service.knownIds()));
        try {
            await startDiscord(installation, log);
            return { ok: true, message: `${installation.name} started.` };
        } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
    });
    handle(CHANNELS.addPath, async () => {
        if (!window) return { ok: false, message: "No window" };
        const picked = await dialog.showOpenDialog(window, {
            title: "Select a Discord installation folder",
            properties: ["openDirectory", "dontAddToRecent"],
        });
        const selected = picked.filePaths[0];
        if (picked.canceled || !selected) return { ok: false, message: "Cancelled." };
        const resources = await resolveManualPath(selected);
        if (!resources) return { ok: false, message: "No Discord app archive was found in that folder." };
        if (!service.settings.manualPaths.includes(resources))
            await service.updateSettings({
                ...service.settings,
                manualPaths: [...service.settings.manualPaths, resources],
            });
        return { ok: true, message: `Added ${resources}` };
    });
    handle(CHANNELS.removePath, async path => {
        const target = validateKnownPath(path, service.settings.manualPaths);
        return service.updateSettings({
            ...service.settings,
            manualPaths: service.settings.manualPaths.filter(p => p !== target),
        });
    });
    handle(CHANNELS.setSettings, settings =>
        service.updateSettings(validateSettingsUpdate(settings, service.settings)),
    );
    // PluginInstaller: the picked plugin is kept here between review and install, so the page can
    // only install what the user reviewed, never name a path itself.
    let pendingPlugin: PluginInspection | undefined;
    const userPluginsDir = () => {
        if (!repoRoot) throw new Error("Installing plugins needs a Vantacord source checkout to build them.");
        return join(repoRoot, "userplugins");
    };
    handle(CHANNELS.pickPlugin, async kind => {
        pendingPlugin = undefined;
        if (!window) throw new Error("No window");
        const folder = kind === "folder";
        const picked = await dialog.showOpenDialog(window, {
            title: folder ? "Select a plugin folder" : "Select a plugin file",
            properties: [folder ? "openDirectory" : "openFile", "dontAddToRecent"],
            filters: folder ? undefined : [{ name: "Plugin", extensions: ["ts", "tsx"] }],
        });
        const selected = picked.filePaths[0];
        if (picked.canceled || !selected) return { cancelled: true };
        pendingPlugin = await inspectPlugin(selected, userPluginsDir());
        log.info(`Reviewing user plugin ${pendingPlugin.id} from ${selected}`);
        return pendingPlugin;
    });
    handle(CHANNELS.installPlugin, async () => {
        const plugin = pendingPlugin;
        pendingPlugin = undefined;
        if (!plugin) return { ok: false, message: "Pick a plugin first." };
        await service.exclusive("install plugin", () => installPlugin(plugin, userPluginsDir()));
        log.info(`Installed user plugin ${plugin.id} (${plugin.files.length} files)`);
        return { ok: true, message: `Installed ${plugin.id}. Build to add it to Discord.` };
    });
    handle(CHANNELS.uninstallPlugin, async id => {
        await service.exclusive("uninstall plugin", () => uninstallPlugin(id, userPluginsDir()));
        log.info(`Removed user plugin ${String(id)}`);
        return { ok: true, message: `Removed ${String(id)}. Build to remove it from Discord.` };
    });
    handle(CHANNELS.logs, () => memory.entries());
    handle(CHANNELS.openFolder, async folder => {
        const which = validateFolder(folder);
        const target = which === "logs" ? paths.logsDir : which === "backups" ? paths.backupsDir : paths.dataDir;
        mkdirSync(target, { recursive: true });
        const error = await shell.openPath(target);
        if (error) throw new Error(error);
    });
    handle(CHANNELS.build, async mode => {
        if (!builder || !repoRoot)
            return { ok: false, message: "The build manager needs a Vantacord source checkout." };
        const emit = (event: BuildEvent) => send(EVENTS.build, event);
        const code = await service.exclusive("build", () =>
            builder.start(validateBuildMode(mode), service.settings.excludedPlugins, emit),
        );
        let deployed = false;
        let message = code === 0 ? "Build finished." : `Build failed with exit code ${String(code)}.`;
        if (code === 0) {
            const runtime = await deployRuntime(join(repoRoot, "dist", "runtime"), paths, log);
            await runtime.commit();
            deployed = runtime.deployed;
            message += deployed ? " Runtime deployed to the data folder." : " The build has no runtime to deploy yet.";
        }
        emit({ type: "done", ok: code === 0, code, deployed, message });
        return { ok: code === 0, message };
    });
    handle(CHANNELS.cancelBuild, () => builder?.cancel());
    // The folder comes from the system picker, never from the page.
    handle(CHANNELS.installRelease, async () => {
        if (!window) throw new Error("No window");
        const picked = await dialog.showOpenDialog(window, {
            title: "Select a downloaded Vantacord release folder",
            properties: ["openDirectory", "dontAddToRecent"],
        });
        const selected = picked.filePaths[0];
        if (picked.canceled || !selected) return { cancelled: true };
        try {
            const result = await service.exclusive("release", () => installRelease(selected, { paths, log }));
            return { ok: true, message: result.message };
        } catch (error) {
            log.error("Installing the release failed", error);
            return { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
    });

    // The release found by the last check: what "Update" installs (never a URL or file from the page).
    let found: UpdateCheck | null = null;
    const fetchUrl = (url: string) => net.fetch(url);
    handle(CHANNELS.checkUpdate, async () => {
        try {
            found = await checkForUpdate(fetchUrl);
            const { version } = found.manifest;
            return {
                ok: true,
                version,
                newer: found.newer,
                message: found.newer
                    ? `Vantacord ${version} is available.`
                    : `You have the latest version (${version}).`,
            };
        } catch (error) {
            found = null;
            log.error("Checking for updates failed", error);
            return { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
    });
    handle(CHANNELS.installUpdate, async () => {
        const check = found;
        if (!check?.newer) return { ok: false, message: "Check for updates first." };
        try {
            return await service.exclusive("release", async () => {
                const download = await downloadUpdate(fetchUrl, check);
                try {
                    await installRelease(download.dir, { paths, log });
                } catch (error) {
                    await rm(download.dir, { recursive: true, force: true });
                    throw error;
                }
                const { version } = check.manifest;
                if (!download.setup) {
                    await rm(download.dir, { recursive: true, force: true });
                    return { ok: true, message: `Installed Vantacord ${version}. Restart Discord to use it.` };
                }
                // The setup waits for this window to close, replaces the injector and opens the new one.
                runSetup(download.setup, log);
                setTimeout(() => app.quit(), 500);
                return { ok: true, message: `Installed Vantacord ${version}. The injector restarts to update itself.` };
            });
        } catch (error) {
            log.error("Updating failed", error);
            return { ok: false, message: error instanceof Error ? error.message : String(error) };
        }
    });

    await app.whenReady();

    // Deny every permission request (camera, notifications, ...) and any navigation away from the UI.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    app.on("web-contents-created", (_event, contents: WebContents) => {
        contents.setWindowOpenHandler(({ url }) => {
            if (/^https:\/\//.test(url)) void shell.openExternal(url);
            return { action: "deny" };
        });
        contents.on("will-navigate", event => event.preventDefault());
        contents.on("will-attach-webview", event => event.preventDefault());
    });

    window = new BrowserWindow({
        width: 1120,
        height: 740,
        minWidth: 900,
        minHeight: 600,
        title: "Vantacord Injector",
        icon: join(__dirname, "icon.ico"),
        backgroundColor: "#0f1115",
        show: false,
        autoHideMenuBar: true,
        webPreferences: {
            preload: join(__dirname, "preload.cjs"),
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            webSecurity: true,
            spellcheck: false,
        },
    });
    window.on("closed", () => {
        window = null;
    });
    // Renderer problems would otherwise only show in DevTools; put them in the injector log.
    const uiLog = log.child("UI");
    window.webContents.on("console-message", details => {
        if (details.level === "warning" || details.level === "error")
            uiLog[details.level === "error" ? "error" : "warn"](
                `${details.message} (${details.sourceId}:${details.lineNumber})`,
            );
    });
    window.webContents.on("preload-error", (_event, preloadPath, error) =>
        uiLog.error(`Preload ${preloadPath} failed`, error),
    );
    window.webContents.on("render-process-gone", (_event, details) =>
        uiLog.error(`Renderer exited: ${details.reason}`),
    );
    window.once("ready-to-show", () => window?.show());
    await window.loadFile(UI_INDEX);

    const captureDir = process.env["VANTACORD_INJECTOR_CAPTURE"];
    if (captureDir) await capture(window, captureDir);
}

/** Saves a screenshot of every page and quits. Used to check the UI without clicking through it. */
async function capture(win: BrowserWindow, dir: string): Promise<void> {
    mkdirSync(dir, { recursive: true });
    const pages = ["dashboard", "installations", "plugins", "build", "settings", "logs", "about"];
    await new Promise(resolve => setTimeout(resolve, 1500));
    for (const page of pages) {
        await win.webContents.executeJavaScript(`location.hash = "#/${page}"`);
        await new Promise(resolve => setTimeout(resolve, 1500));
        writeFileSync(join(dir, `${page}.png`), (await win.webContents.capturePage()).toPNG());
    }
    log.info(`Captured ${pages.length} pages to ${dir}`);
    app.quit();
}

app.on("window-all-closed", () => app.quit());

main().catch((error: unknown) => {
    log.error("Injector failed to start", error);
    dialog.showErrorBox("Vantacord Injector", error instanceof Error ? error.message : String(error));
    app.exit(1);
});
