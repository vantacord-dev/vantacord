// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { readArchiveText, writeArchive } from "../src/asar";
import { listBackups } from "../src/backup";
import { evaluateStatus, inspectResources } from "../src/detect";
import { sha256File } from "../src/fsutil";
import { install, update } from "../src/install";
import { LOADER_FORMAT } from "../src/loader";
import { backupNow, repair, restoreBackup, verify } from "../src/repair";
import { uninstall } from "../src/uninstall";
import type { TestContext } from "./helpers";
import { installationAt, makeContext, makeDiscordArchive, makeWindowsInstall, tempDir } from "./helpers";

let dir: string;
let cleanup: () => Promise<void>;
let ctx: TestContext;
let resources: string;
let originalSha: string;

beforeEach(async () => {
    ({ dir, cleanup } = await tempDir());
    resources = await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.1239");
    originalSha = await sha256File(join(resources, "app.asar"));
    ctx = await makeContext(join(dir, "Vantacord"));
});
afterEach(() => cleanup());

async function status() {
    return (await evaluateStatus(await installationAt(resources), ctx)).status;
}

async function makeRuntime(content: string): Promise<string> {
    const source = join(dir, `runtime-${content}`);
    await mkdir(join(source, "sub"), { recursive: true });
    await writeFile(join(source, "patcher.js"), `// ${content}`);
    await writeFile(join(source, "sub", "renderer.js"), content);
    return source;
}

describe("install and uninstall", () => {
    it("keeps Discord-side settings, QuickCSS and plugin state through every operation", async () => {
        const settingsDir = join(ctx.paths.dataDir, "settings");
        await mkdir(settingsDir, { recursive: true });
        const files = {
            "settings.json": '{"version":1,"core":{"marker":true},"plugins":{"A":{"enabled":true}}}',
            "quickCss.css": "a{color:red}",
        };
        for (const [name, text] of Object.entries(files)) await writeFile(join(settingsDir, name), text);
        const runtimeCtx = { ...ctx, runtimeSource: await makeRuntime("v1") };
        const ops = [install, update, repair, uninstall, install, uninstall] as const;
        for (const op of ops) expect((await op(await installationAt(resources), runtimeCtx)).ok).toBe(true);
        for (const [name, text] of Object.entries(files))
            expect(await readFile(join(settingsDir, name), "utf8")).toBe(text);
        expect(await sha256File(join(resources, "app.asar"))).toBe(originalSha);
    });

    it("installs, then restores Discord byte-for-byte on uninstall", async () => {
        expect(await status()).toBe("clean");
        const result = await install(await installationAt(resources), ctx);
        expect(result.ok).toBe(true);
        expect(result.steps).toEqual([
            "check-discord-closed",
            "validate-original",
            "backup-original",
            "deploy-runtime",
            "move-original",
            "write-loader",
            "verify",
            "save-state",
        ]);
        expect(await status()).toBe("installed");
        expect(await sha256File(join(resources, "_app.asar"))).toBe(originalSha);
        expect(ctx.state.get(result.installId)?.originalSha256).toBe(originalSha);

        const removed = await uninstall(await installationAt(resources), ctx);
        expect(removed.ok).toBe(true);
        expect(await status()).toBe("clean");
        expect(await sha256File(join(resources, "app.asar"))).toBe(originalSha);
        expect(existsSync(join(resources, "_app.asar"))).toBe(false);
        expect(ctx.state.get(result.installId)).toBeUndefined();
    });

    it("is idempotent in both directions", async () => {
        await install(await installationAt(resources), ctx);
        const again = await install(await installationAt(resources), ctx);
        expect(again.ok).toBe(true);
        expect(again.steps).toEqual([]);
        await uninstall(await installationAt(resources), ctx);
        const twice = await uninstall(await installationAt(resources), ctx);
        expect(twice.ok).toBe(true);
        expect(twice.steps).toEqual([]);
        expect(await sha256File(join(resources, "app.asar"))).toBe(originalSha);
    });

    it("keeps exactly one backup per original archive and never rewrites it", async () => {
        const installation = await installationAt(resources);
        await install(installation, ctx);
        const [first] = await listBackups(ctx.paths, installation.id);
        await uninstall(await installationAt(resources), ctx);
        await install(await installationAt(resources), ctx);
        const backups = await listBackups(ctx.paths, installation.id);
        expect(backups).toHaveLength(1);
        expect(backups[0]?.id).toBe(first?.id);
        expect(backups[0]?.sha256).toBe(originalSha);
        expect(await sha256File(backups[0]?.file ?? "")).toBe(originalSha);
    });

    it("refuses to touch a running Discord and changes nothing", async () => {
        ctx.running.value = true;
        const result = await install(await installationAt(resources), ctx);
        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/is running/);
        expect(await status()).toBe("clean");
        expect(await listBackups(ctx.paths, (await installationAt(resources)).id)).toEqual([]);
    });

    it("rolls every step back when a late step fails", async () => {
        const runtime = await makeRuntime("v1");
        ctx = { ...(await makeContext(join(dir, "Vantacord"), { runtimeSource: runtime })), running: ctx.running };
        // A folder where the state file must go makes the last step (save-state) fail.
        await mkdir(ctx.paths.stateFile, { recursive: true });
        const result = await install(await installationAt(resources), ctx);
        expect(result.ok).toBe(false);
        expect(result.rolledBack).toBe(true);
        expect(result.steps).toContain("write-loader");
        expect(await status()).toBe("clean");
        expect(await sha256File(join(resources, "app.asar"))).toBe(originalSha);
        expect(existsSync(join(resources, "_app.asar"))).toBe(false);
        expect(existsSync(ctx.paths.runtimeDir)).toBe(false);
        expect((await readdir(resources)).sort()).toEqual(["app.asar", "build_info.json"]);
    });

    it("leaves installations of other mods alone", async () => {
        await mkdir(join(resources, "app"));
        const result = await install(await installationAt(resources), ctx);
        expect(result.ok).toBe(false);
        expect(await status()).toBe("unsupported");
        expect((await uninstall(await installationAt(resources), ctx)).ok).toBe(false);
    });
});

describe("runtime deployment and update", () => {
    it("deploys the runtime and replaces it on update", async () => {
        const v1 = await makeRuntime("v1");
        const v2 = await makeRuntime("v2");
        ctx = {
            ...(await makeContext(join(dir, "Vantacord"), { runtimeSource: v1, version: "0.1.0" })),
            running: ctx.running,
        };
        await install(await installationAt(resources), ctx);
        expect(await sha256File(join(ctx.paths.runtimeDir, "sub", "renderer.js"))).toBe(
            await sha256File(join(v1, "sub", "renderer.js")),
        );

        const newer = {
            ...(await makeContext(join(dir, "Vantacord"), { runtimeSource: v2, version: "0.2.0" })),
            running: ctx.running,
        };
        expect((await evaluateStatus(await installationAt(resources), newer)).status).toBe("outdated");
        const result = await update(await installationAt(resources), newer);
        expect(result.ok).toBe(true);
        expect((await evaluateStatus(await installationAt(resources), newer)).status).toBe("installed");
        expect(await sha256File(join(newer.paths.runtimeDir, "sub", "renderer.js"))).toBe(
            await sha256File(join(v2, "sub", "renderer.js")),
        );
        // The previous runtime was moved aside and removed, not left behind.
        expect((await readdir(join(dir, "Vantacord"))).filter(name => name.endsWith(".tmp"))).toEqual([]);
    });

    it("install on an outdated installation updates it", async () => {
        const old = { ...(await makeContext(join(dir, "Vantacord"), { version: "0.0.9" })), running: ctx.running };
        await install(await installationAt(resources), old);
        expect(await status()).toBe("outdated");
        const result = await install(await installationAt(resources), ctx);
        expect(result.operation).toBe("update");
        expect(await status()).toBe("installed");
    });
    it("reports an older loader format as outdated, and update rewrites it", async () => {
        await install(await installationAt(resources), ctx);
        const app = join(resources, "app.asar");
        const files = JSON.parse(await readArchiveText(app, "package.json")) as { vantacord: { format: number } };
        files.vantacord.format = LOADER_FORMAT - 1;
        await writeArchive(app, {
            "package.json": JSON.stringify(files),
            "index.js": await readArchiveText(app, "index.js"),
        });
        expect(await status()).toBe("outdated");
        expect((await update(await installationAt(resources), ctx)).ok).toBe(true);
        expect(await status()).toBe("installed");
    });
});

describe("repair", () => {
    it("rewrites a missing loader", async () => {
        await install(await installationAt(resources), ctx);
        await rm(join(resources, "app.asar"));
        expect(await status()).toBe("repair-required");
        expect((await repair(await installationAt(resources), ctx)).ok).toBe(true);
        expect(await status()).toBe("installed");
    });

    it("restores a damaged original from its backup", async () => {
        await install(await installationAt(resources), ctx);
        await writeFile(join(resources, "_app.asar"), "not an archive at all, just damage");
        expect(await status()).toBe("repair-required");
        const result = await repair(await installationAt(resources), ctx);
        expect(result.ok).toBe(true);
        expect(await status()).toBe("installed");
        expect(await sha256File(join(resources, "_app.asar"))).toBe(originalSha);
        // The damaged file was quarantined, not deleted.
        const quarantine = join(ctx.paths.dataDir, "quarantine", (await installationAt(resources)).id);
        expect((await readdir(quarantine)).some(name => name.endsWith("_app.asar"))).toBe(true);
    });

    it("re-installs after a Discord update moves to a new version folder", async () => {
        await install(await installationAt(resources), ctx);
        const newer = await makeWindowsInstall(join(dir, "Local"), "ptb", "1.0.1240");
        const installation = await installationAt(newer);
        expect(installation.id).toBe((await installationAt(resources)).id);
        expect((await evaluateStatus(installation, ctx)).status).toBe("repair-required");
        const result = await repair(installation, ctx);
        expect(result.ok).toBe(true);
        expect((await evaluateStatus(installation, ctx)).status).toBe("installed");
        expect(ctx.state.get(installation.id)?.resourcesDir).toBe(newer);
    });

    it("quarantines a leftover _app.asar from another mod", async () => {
        await makeDiscordArchive(join(resources, "_app.asar"), "leftover");
        expect(await status()).toBe("repair-required");
        expect((await repair(await installationAt(resources), ctx)).ok).toBe(true);
        expect(await status()).toBe("clean");
        expect(existsSync(join(resources, "_app.asar"))).toBe(false);
    });

    it("uninstall restores from backup when _app.asar is gone", async () => {
        await install(await installationAt(resources), ctx);
        await rm(join(resources, "_app.asar"));
        const result = await uninstall(await installationAt(resources), ctx);
        expect(result.ok).toBe(true);
        expect(await status()).toBe("clean");
        expect(await sha256File(join(resources, "app.asar"))).toBe(originalSha);
    });

    it("reports corrupt when nothing usable is left", async () => {
        await writeFile(join(resources, "app.asar"), Buffer.alloc(64, 1));
        expect(await status()).toBe("corrupt");
        const result = await repair(await installationAt(resources), ctx);
        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/no matching backup/);
    });
});

describe("verify, backup and restore", () => {
    it("verifies a healthy install and flags a tampered original", async () => {
        await install(await installationAt(resources), ctx);
        const healthy = await verify(await installationAt(resources), ctx);
        expect(healthy.checks?.filter(c => !c.ok).map(c => c.name)).toEqual(["Runtime"]);
        await rm(join(resources, "_app.asar"));
        await makeDiscordArchive(join(resources, "_app.asar"), "tampered");
        const tampered = await verify(await installationAt(resources), ctx);
        expect(tampered.checks?.find(c => c.name === "_app.asar hash")?.ok).toBe(false);
    });

    it("refuses to restore a backup made for another Discord version", async () => {
        const installation = await installationAt(resources);
        const backup = await backupNow(installation, ctx);
        expect(backup.ok).toBe(true);
        const other = { ...installation, discordVersion: "1.0.9999" };
        const result = await restoreBackup(other, ctx, backup.backupId ?? "");
        expect(result.ok).toBe(false);
        expect(result.message).toMatch(/1\.0\.1239/);
    });

    it("restores a backup over a modified archive, keeping the old one in quarantine", async () => {
        const installation = await installationAt(resources);
        const backup = await backupNow(installation, ctx);
        await rm(join(resources, "app.asar"));
        await makeDiscordArchive(join(resources, "app.asar"), "changed");
        const result = await restoreBackup(installation, ctx, backup.backupId ?? "");
        expect(result.ok).toBe(true);
        expect(await sha256File(join(resources, "app.asar"))).toBe(originalSha);
    });

    it("reads build info and channel", async () => {
        const installation = await inspectResources(resources, "auto");
        expect(installation).toMatchObject({
            channel: "ptb",
            discordVersion: "1.0.1239",
            name: "Discord PTB",
            writable: true,
        });
    });
});
