// SPDX-License-Identifier: GPL-3.0-or-later

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { identifyMod, loaderFiles, parseLoaderInfo } from "../src/loader";
import { tempDir } from "./helpers";

let dir: string;
let cleanup: () => Promise<void>;

beforeEach(async () => {
    ({ dir, cleanup } = await tempDir());
});
afterEach(() => cleanup());

/**
 * Lays out resources/ with the loader unpacked into a folder, a fake "_app.asar" folder whose main
 * script records that Discord started, and a fake electron module, then runs the loader with Node.
 */
async function runLoader(patcherSource: string | null, env: Record<string, string> = {}) {
    const resources = join(dir, "resources");
    const loaderDir = join(resources, "app");
    const patcherFile = join(dir, "data", "dist", "patcher.js");
    const loaderLog = join(dir, "data", "logs", "loader.log");
    const marker = join(dir, "events.txt");
    await mkdir(loaderDir, { recursive: true });
    for (const [name, content] of Object.entries(loaderFiles({ version: "0.1.0", patcherFile, loaderLog })))
        await writeFile(join(loaderDir, name), content);

    await mkdir(join(resources, "_app.asar"), { recursive: true });
    await writeFile(join(resources, "_app.asar", "package.json"), JSON.stringify({ main: "bundle.js" }));
    await writeFile(
        join(resources, "_app.asar", "bundle.js"),
        `require("fs").appendFileSync(${JSON.stringify(marker)}, "discord\\n");`,
    );
    await mkdir(join(resources, "node_modules", "electron"), { recursive: true });
    await writeFile(
        join(resources, "node_modules", "electron", "index.js"),
        `module.exports = { app: { setAppPath: p => require("fs").appendFileSync(${JSON.stringify(marker)}, "appPath " + require("path").basename(p) + "\\n") } };`,
    );
    if (patcherSource !== null) {
        await mkdir(join(dir, "data", "dist"), { recursive: true });
        await writeFile(patcherFile, patcherSource.replace("MARKER", JSON.stringify(marker)));
    }

    execFileSync(process.execPath, [join(loaderDir, "index.js")], {
        env: { ...process.env, VANTACORD_DISABLE: "", ...env },
        stdio: "pipe", // keeps the deliberate crash in one test from printing a stack trace
    });
    const events = existsSync(marker) ? (await readFile(marker, "utf8")).trim().split("\n") : [];
    const log = existsSync(loaderLog) ? await readFile(loaderLog, "utf8") : "";
    return { events, log };
}

describe("generated loader", () => {
    it("starts Discord unmodified and logs why when the runtime is missing", async () => {
        const { events, log } = await runLoader(null);
        expect(events).toEqual(["appPath _app.asar", "discord"]);
        expect(log).toMatch(/Runtime not found at .* \(ENOENT\)/);
    });

    it("hands over to the runtime when it loads", async () => {
        const { events, log } = await runLoader(`require("fs").appendFileSync(MARKER, "patcher\\n");`);
        expect(events).toEqual(["patcher"]);
        expect(log).toBe("");
    });

    it("falls back to Discord when the runtime throws", async () => {
        const { events, log } = await runLoader(`throw new Error("boom");`);
        expect(events).toEqual(["appPath _app.asar", "discord"]);
        expect(log).toMatch(/Runtime failed to start.*boom/s);
    });

    it("does not start Discord twice when Discord itself fails after the hand-over", async () => {
        const source = `require("fs").appendFileSync(MARKER, "discord via patcher\\n"); global.__vantacordDiscordStarted = true; throw new Error("discord crashed");`;
        await expect(runLoader(source)).rejects.toThrow(/discord crashed/);
        const events = (await readFile(join(dir, "events.txt"), "utf8")).trim().split("\n");
        expect(events).toEqual(["discord via patcher"]);
    });

    it("skips the runtime when VANTACORD_DISABLE is set", async () => {
        const { events, log } = await runLoader(`require("fs").appendFileSync(MARKER, "patcher\\n");`, {
            VANTACORD_DISABLE: "1",
        });
        expect(events).toEqual(["appPath _app.asar", "discord"]);
        expect(log).toMatch(/VANTACORD_DISABLE/);
    });

    it("escapes paths safely into the script", () => {
        const files = loaderFiles({
            version: "0.1.0",
            patcherFile: 'C:\\a "b"\\patcher.js',
            loaderLog: "C:\\x\\loader.log",
        });
        expect(files["index.js"]).toContain(JSON.stringify('C:\\a "b"\\patcher.js'));
    });
});

describe("loader metadata", () => {
    it("parses its own marker and rejects incomplete ones", () => {
        const pkg = JSON.parse(
            loaderFiles({ version: "1.2.3", patcherFile: "/p", loaderLog: "/l" })["package.json"] ?? "{}",
        ) as Record<string, unknown>;
        expect(parseLoaderInfo(pkg)).toEqual({ format: 3, version: "1.2.3", patcherFile: "/p", loaderLog: "/l" });
        expect(parseLoaderInfo({ vantacord: { version: "1" } })).toBeNull();
        expect(parseLoaderInfo(null)).toBeNull();
        expect(pkg["name"]).toBe("discord");
    });

    it("names known mods", () => {
        expect(identifyMod("require('C:/Users/x/AppData/Roaming/Vencord/dist/patcher.js')")).toBe("Vencord");
        expect(identifyMod("require('/home/x/.config/BetterDiscord/data/betterdiscord.asar')")).toBe("BetterDiscord");
        expect(identifyMod("require('./something')")).toBe("another client mod");
    });
});
