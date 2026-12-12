// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    candidateResourceDirs,
    detectInstallations,
    evaluateStatus,
    installationId,
    resolveManualPath,
} from "../src/detect";
import type { Environment } from "../src/paths";
import { defaultDataDir, resolvePaths } from "../src/paths";
import {
    installationAt,
    makeContext,
    makeDiscordArchive,
    makeForeignLoader,
    makeWindowsInstall,
    tempDir,
} from "./helpers";

let dir: string;
let cleanup: () => Promise<void>;

beforeEach(async () => {
    ({ dir, cleanup } = await tempDir());
});
afterEach(() => cleanup());

function winEnv(): Environment {
    return { platform: "win32", env: { LOCALAPPDATA: join(dir, "Local") }, home: dir };
}

describe("discovery", () => {
    it("picks the newest app-* folder numerically", async () => {
        await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.9");
        const newest = await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.10");
        expect(await candidateResourceDirs(winEnv())).toEqual([newest]);
    });

    it("finds every channel plus manual paths, without duplicates", async () => {
        await makeWindowsInstall(join(dir, "Local"), "stable", "1.0.9273");
        const ptb = await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.1239");
        const elsewhere = await makeWindowsInstall(join(dir, "Portable"), "canary", "1.0.500");
        const ctx = await makeContext(join(dir, "data"));
        const found = await detectInstallations(winEnv(), [join(dir, "Portable", "DiscordCanary"), ptb], ctx);
        expect(found.map(i => [i.channel, i.source, i.status])).toEqual([
            ["stable", "auto", "clean"],
            ["ptb", "auto", "clean"],
            ["canary", "manual", "clean"],
        ]);
        expect(found[2]?.resourcesDir).toBe(elsewhere);
    });

    it("resolves manual selections of different folder levels", async () => {
        const resources = await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.1239");
        for (const pick of [resources, join(resources, ".."), join(dir, "Local", "DiscordPTB")])
            expect(await resolveManualPath(pick)).toBe(resources);
        expect(await resolveManualPath(dir)).toBeNull();
    });

    it("derives a stable id from the install folder, not the version folder", async () => {
        const a = await installationAt(await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.1"));
        const b = await installationAt(await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.2"));
        expect(a.id).toBe(b.id);
        expect(installationId("C:\\X\\Discord", "win32")).toBe(installationId("c:\\x\\discord", "win32"));
    });
});

describe("status", () => {
    it("flags other client mods by name", async () => {
        const resources = await makeWindowsInstall(join(dir, "Local"), "stable", "1.0.9273");
        await makeDiscordArchive(join(resources, "_app.asar"));
        await writeFile(join(resources, "app.asar"), "");
        await makeForeignLoader(
            join(resources, "app.asar"),
            'require("C:/Users/me/AppData/Roaming/Vencord/dist/patcher.js")',
        );
        const status = await evaluateStatus(await installationAt(resources), await makeContext(join(dir, "data")));
        expect(status).toMatchObject({ status: "unsupported", otherMod: "Vencord", compatibility: "incompatible" });
    });

    it("flags a loader pointing at another data folder", async () => {
        const resources = await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.1239");
        const { install } = await import("../src/install");
        await install(await installationAt(resources), await makeContext(join(dir, "data-a")));
        const status = await evaluateStatus(await installationAt(resources), await makeContext(join(dir, "data-b")));
        expect(status.status).toBe("repair-required");
        expect(status.reason).toMatch(/different Vantacord data folder/);
    });

    it("marks installs without build info as compatibility unknown", async () => {
        const resources = join(dir, "custom", "resources");
        await mkdir(resources, { recursive: true });
        await makeDiscordArchive(join(resources, "app.asar"));
        const installation = await installationAt(resources);
        expect(installation.discordVersion).toBeNull();
        expect((await evaluateStatus(installation, await makeContext(join(dir, "data")))).compatibility).toBe(
            "unknown",
        );
    });
});

describe("paths", () => {
    it("uses the platform's per-user config folder", () => {
        expect(
            defaultDataDir({
                platform: "win32",
                env: { APPDATA: "C:\\Users\\u\\AppData\\Roaming" },
                home: "C:\\Users\\u",
            }),
        ).toMatch(/Roaming[\\/]Vantacord$/);
        expect(defaultDataDir({ platform: "darwin", env: {}, home: "/Users/u" })).toMatch(
            /Library[\\/]Application Support[\\/]Vantacord$/,
        );
        expect(defaultDataDir({ platform: "linux", env: { XDG_CONFIG_HOME: "/x" }, home: "/home/u" })).toMatch(
            /x[\\/]Vantacord$/,
        );
        expect(defaultDataDir({ platform: "linux", env: { VANTACORD_DATA_DIR: "/override" }, home: "/home/u" })).toBe(
            "/override",
        );
        expect(resolvePaths("/d").patcherFile).toMatch(/dist[\\/]patcher\.js$/);
    });
});
