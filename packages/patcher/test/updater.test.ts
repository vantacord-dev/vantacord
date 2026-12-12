// SPDX-License-Identifier: GPL-3.0-or-later

import * as fs from "node:fs";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as asar from "@electron/asar";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readArchivePackageJson } from "../src/archive";
import type { FileOps } from "../src/updater";
import { repatchLatest } from "../src/updater";
import { must, tempDir } from "./helpers";

const ops: FileOps = {
    readdir: d => fs.readdirSync(d),
    exists: p => fs.existsSync(p),
    rename: (a, b) => fs.renameSync(a, b),
    copyFile: (a, b) => fs.copyFileSync(a, b),
    unlink: p => fs.unlinkSync(p),
};
const readPackage = (file: string) => readArchivePackageJson(file, fs);

let dir: string;
let cleanup: () => void;
beforeEach(() => ({ dir, cleanup } = tempDir()));
afterEach(() => cleanup());

async function makeArchive(dest: string, pkg: unknown): Promise<void> {
    const src = mkdtempSync(join(tmpdir(), "vantacord-src-"));
    try {
        writeFileSync(join(src, "package.json"), JSON.stringify(pkg));
        writeFileSync(join(src, "index.js"), "// fixture");
        await asar.createPackage(src, dest);
    } finally {
        rmSync(src, { recursive: true, force: true });
    }
}

const LOADER_PKG = { name: "discord", main: "index.js", vantacord: { format: 2, version: "0.1.0" } };
const DISCORD_PKG = { name: "discord", main: "bundle.js" };

/** A Squirrel install with the running version patched by Vantacord. */
async function install(versions: { name: string; app?: unknown; original?: boolean; appFolder?: boolean }[]) {
    for (const v of versions) {
        const resources = join(dir, v.name, "resources");
        mkdirSync(resources, { recursive: true });
        if (v.app) await makeArchive(join(resources, "app.asar"), v.app);
        if (v.original) await makeArchive(join(resources, "_app.asar"), DISCORD_PKG);
        if (v.appFolder) mkdirSync(join(resources, "app"));
    }
    return join(dir, must(versions[0]).name, "DiscordPTB.exe");
}

describe("readArchivePackageJson", () => {
    it("reads package.json from a real archive and rejects anything else", async () => {
        const file = join(dir, "a.asar");
        await makeArchive(file, DISCORD_PKG);
        expect(readArchivePackageJson(file, fs)).toEqual(DISCORD_PKG);
        writeFileSync(join(dir, "junk.asar"), "not an archive at all");
        expect(readArchivePackageJson(join(dir, "junk.asar"), fs)).toBeNull();
        expect(readArchivePackageJson(join(dir, "missing.asar"), fs)).toBeNull();
    });
});

describe("repatchLatest", () => {
    it("moves the new version's original aside and copies the loader in", async () => {
        const exe = await install([
            { name: "app-1.0.1239", app: LOADER_PKG, original: true },
            { name: "app-1.0.1240", app: DISCORD_PKG },
        ]);
        expect(repatchLatest(exe, ops, readPackage)).toEqual({
            action: "patched",
            from: "app-1.0.1239",
            to: "app-1.0.1240",
        });
        const resources = join(dir, "app-1.0.1240", "resources");
        expect(readPackage(join(resources, "_app.asar"))).toEqual(DISCORD_PKG);
        expect(readPackage(join(resources, "app.asar"))).toEqual(LOADER_PKG);
        expect(readFileSync(join(resources, "app.asar"))).toEqual(
            readFileSync(join(dir, "app-1.0.1239", "resources", "app.asar")),
        );
        // Running it again changes nothing.
        expect(repatchLatest(exe, ops, readPackage).action).toBe("skipped");
    });

    it("compares versions numerically", async () => {
        const exe = await install([
            { name: "app-1.0.9", app: LOADER_PKG, original: true },
            { name: "app-1.0.10", app: DISCORD_PKG },
        ]);
        expect(repatchLatest(exe, ops, readPackage)).toMatchObject({ action: "patched", to: "app-1.0.10" });
    });

    it("does nothing without a newer version or outside a Squirrel install", async () => {
        const exe = await install([{ name: "app-1.0.1239", app: LOADER_PKG, original: true }]);
        expect(repatchLatest(exe, ops, readPackage).action).toBe("none");
        expect(repatchLatest(join(dir, "Discord.exe"), ops, readPackage).action).toBe("none");
    });

    it("skips when anything looks unexpected", async () => {
        let exe = await install([
            { name: "app-1.0.1", app: DISCORD_PKG, original: true },
            { name: "app-1.0.2", app: DISCORD_PKG },
        ]);
        expect(repatchLatest(exe, ops, readPackage)).toMatchObject({
            action: "skipped",
            reason: /not a Vantacord loader/,
        });
        cleanup();
        ({ dir, cleanup } = tempDir());

        exe = await install([
            { name: "app-1.0.1", app: LOADER_PKG, original: true },
            { name: "app-1.0.2", app: { name: "something-else", main: "x.js" } },
        ]);
        expect(repatchLatest(exe, ops, readPackage)).toMatchObject({
            action: "skipped",
            reason: /not an original Discord/,
        });
        cleanup();
        ({ dir, cleanup } = tempDir());

        exe = await install([
            { name: "app-1.0.1", app: LOADER_PKG, original: true },
            { name: "app-1.0.2", app: DISCORD_PKG, appFolder: true },
        ]);
        expect(repatchLatest(exe, ops, readPackage)).toMatchObject({ action: "skipped", reason: /another mod/ });
        cleanup();
        ({ dir, cleanup } = tempDir());

        exe = await install([{ name: "app-1.0.1", app: LOADER_PKG, original: true }, { name: "app-1.0.2" }]);
        expect(repatchLatest(exe, ops, readPackage)).toMatchObject({ action: "skipped", reason: /no app.asar yet/ });
    });

    it("puts the original back when copying the loader fails", async () => {
        const exe = await install([
            { name: "app-1.0.1", app: LOADER_PKG, original: true },
            { name: "app-1.0.2", app: DISCORD_PKG },
        ]);
        const failing: FileOps = {
            ...ops,
            copyFile: () => {
                throw new Error("disk full");
            },
        };
        expect(() => repatchLatest(exe, failing, readPackage)).toThrow(/disk full/);
        const resources = join(dir, "app-1.0.2", "resources");
        expect(readPackage(join(resources, "app.asar"))).toEqual(DISCORD_PKG);
        expect(fs.existsSync(join(resources, "_app.asar"))).toBe(false);
    });
});
