// SPDX-License-Identifier: GPL-3.0-or-later

// End-to-end start of the built runtime: the injector's real loader requires the real
// dist/runtime/patcher.js inside Electron's own Node (ELECTRON_RUN_AS_NODE), with a fake
// "electron" module standing in for the browser parts. A stand-in Discord main script creates
// its default session, a splash window and an app window the way Discord does.

import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { IPC_CHANNELS, VERSION } from "@vantacord/shared";

import { loaderFiles } from "../../injector/src/loader";
import { CRASH_LOOP_THRESHOLD } from "../src/bootstrap";
import { tempDir } from "./helpers";

const RUNTIME = resolve(__dirname, "..", "..", "..", "dist", "runtime");
const ELECTRON = createRequire(__filename)("electron") as string;

const FAKE_ELECTRON = `
const fs = require("fs");
const { EventEmitter } = require("events");
const record = { windows: [], appPath: null, channels: [], quitHooks: 0, preloads: [] };
process.on("exit", () => fs.writeFileSync(process.env.VC_RESULT, JSON.stringify(record)));
class BrowserWindow {
    constructor(options) { record.windows.push(options); }
}
const app = new EventEmitter();
app.setAppPath = p => (record.appPath = p);
app.whenReady = () => Promise.resolve();
app.on("newListener", e => e === "before-quit" && record.quitHooks++);
const session = {
    registerPreloadScript: script => (record.preloads.push(script), script.id),
    webRequest: { onHeadersReceived() {} },
};
session.defaultSession = session;
module.exports = {
    BrowserWindow,
    app,
    session,
    ipcMain: { on: c => record.channels.push(c), handle: c => record.channels.push(c) },
    shell: { openExternal: async () => {} },
};
`;

// Discord's start, reduced: the default session appears, then the splash and the app window.
const DISCORD_MAIN = `
const { app, session, BrowserWindow } = require("electron");
app.emit("session-created", session);
new BrowserWindow({ width: 300, webPreferences: { preload: "C:/discord/splashScreenPreload.js", contextIsolation: true } });
new BrowserWindow({ title: "Discord", webPreferences: { preload: "C:/discord/core/mainScreenPreload.js", contextIsolation: true, sandbox: true } });
global.appSettings = { set: (k, v) => require("fs").writeFileSync(process.env.VC_APPSETTINGS, JSON.stringify([k, v])) };
`;

interface BootRecord {
    windows: { title?: string; webPreferences: { preload: string; sandbox?: boolean } }[];
    preloads: { id: string; type: string; filePath: string }[];
    appPath: string | null;
    channels: string[];
    quitHooks: number;
}

let dir: string;
let cleanup: () => void;
beforeEach(() => ({ dir, cleanup } = tempDir()));
afterEach(() => cleanup());

function setUpInstall(settings?: unknown) {
    if (!existsSync(join(RUNTIME, "patcher.js"))) throw new Error("dist/runtime is missing: run `pnpm build` first");
    const resources = join(dir, "resources");
    const data = join(dir, "data");
    // One fake electron, found from both the runtime and Discord's code, like the real built-in module.
    mkdirSync(join(dir, "node_modules", "electron"), { recursive: true });
    writeFileSync(join(dir, "node_modules", "electron", "index.js"), FAKE_ELECTRON);
    mkdirSync(join(dir, "node_modules", "original-fs"), { recursive: true });
    writeFileSync(join(dir, "node_modules", "original-fs", "index.js"), 'module.exports = require("fs");');

    mkdirSync(join(resources, "app"), { recursive: true });
    const loader = loaderFiles({
        version: VERSION,
        patcherFile: join(data, "dist", "patcher.js"),
        loaderLog: join(data, "logs", "loader.log"),
    });
    for (const [name, content] of Object.entries(loader)) writeFileSync(join(resources, "app", name), content);
    mkdirSync(join(resources, "_app.asar"), { recursive: true });
    writeFileSync(join(resources, "_app.asar", "package.json"), JSON.stringify({ name: "discord", main: "bundle.js" }));
    writeFileSync(join(resources, "_app.asar", "bundle.js"), DISCORD_MAIN);
    writeFileSync(join(resources, "build_info.json"), JSON.stringify({ releaseChannel: "ptb", version: "1.0.1239" }));

    mkdirSync(join(data, "dist"), { recursive: true });
    for (const file of ["patcher.js", "preload.js"]) copyFileSync(join(RUNTIME, file), join(data, "dist", file));
    if (settings) {
        mkdirSync(join(data, "settings"), { recursive: true });
        writeFileSync(join(data, "settings", "settings.json"), JSON.stringify(settings));
    }
    return { resources, data };
}

function boot(resources: string): BootRecord {
    const result = join(dir, "result.json");
    execFileSync(ELECTRON, [join(resources, "app", "index.js")], {
        env: {
            ...process.env,
            ELECTRON_RUN_AS_NODE: "1",
            VANTACORD_DISABLE: "",
            VC_RESULT: result,
            VC_APPSETTINGS: join(dir, "appSettings.json"),
        },
        stdio: "pipe",
    });
    return JSON.parse(readFileSync(result, "utf8")) as BootRecord;
}

describe("built runtime, started by the loader", () => {
    it("registers the preload, leaves Discord's windows as they are, registers IPC and starts Discord", () => {
        const { resources, data } = setUpInstall({ core: { enableDevTools: true } });
        const record = boot(resources);

        expect(record.appPath).toBe(join(resources, "_app.asar"));
        expect(record.preloads).toEqual([
            { id: "vantacord-preload", type: "frame", filePath: join(data, "dist", "preload.js") },
        ]);
        expect(record.windows).toEqual([
            { width: 300, webPreferences: { preload: "C:/discord/splashScreenPreload.js", contextIsolation: true } },
            {
                title: "Discord",
                webPreferences: {
                    preload: "C:/discord/core/mainScreenPreload.js",
                    contextIsolation: true,
                    sandbox: true,
                },
            },
        ]);
        for (const channel of Object.values(IPC_CHANNELS)) {
            if (channel !== IPC_CHANNELS.quickCssChanged && channel !== IPC_CHANNELS.settingsChanged)
                expect(record.channels).toContain(channel);
        }
        expect(record.quitHooks).toBe(process.platform === "win32" ? 1 : 0);
        expect(JSON.parse(readFileSync(join(dir, "appSettings.json"), "utf8"))).toEqual([
            "DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING",
            true,
        ]);

        const log = readFileSync(join(data, "logs", "vantacord.log"), "utf8");
        expect(log).toContain(`Vantacord ${VERSION} starting in Discord ptb 1.0.1239`);
        expect(log).toMatch(/Main-process integration ready/);
        expect(existsSync(join(data, "logs", "loader.log"))).toBe(false); // no fallback happened
    });

    it("does not touch DevTools unless the setting is on", () => {
        const { resources } = setUpInstall();
        boot(resources);
        expect(existsSync(join(dir, "appSettings.json"))).toBe(false);
    });

    it("starts Discord without Vantacord after repeated failed starts, then tries again", () => {
        const { resources, data } = setUpInstall();
        // No page ever reports ready here, so every start counts as failed.
        for (let i = 0; i < CRASH_LOOP_THRESHOLD; i++) expect(boot(resources).preloads).toHaveLength(1);
        const safe = boot(resources);
        expect(safe.preloads).toEqual([]);
        expect(safe.channels).toEqual([]);
        expect(safe.appPath).toBe(join(resources, "_app.asar"));
        expect(readFileSync(join(data, "logs", "vantacord.log"), "utf8")).toMatch(/Starting without it this time/);
        expect(boot(resources).preloads).toHaveLength(1);
    });

    it("falls back through the loader when Discord's original archive is unusable", () => {
        const { resources, data } = setUpInstall();
        writeFileSync(join(resources, "_app.asar", "package.json"), "{}");
        expect(() => boot(resources)).toThrow();
        expect(readFileSync(join(data, "logs", "loader.log"), "utf8")).toMatch(/Runtime failed to start.*no main/s);
    });
});
