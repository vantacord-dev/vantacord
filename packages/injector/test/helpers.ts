// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as asar from "@electron/asar";

import { Logger } from "@vantacord/shared";
import type { LogEntry, ReleaseChannel } from "@vantacord/shared";

import { inspectResources } from "../src/detect";
import type { OperationContext } from "../src/install";
import type { InjectorPaths } from "../src/paths";
import { resolvePaths } from "../src/paths";
import { InstallState } from "../src/state";
import type { DiscordInstallation } from "../src/types";

export const WIN_FOLDERS: Record<ReleaseChannel, string> = {
    stable: "Discord",
    ptb: "DiscordPTB",
    canary: "DiscordCanary",
};

export async function tempDir(): Promise<{ dir: string; cleanup: () => Promise<void> }> {
    const dir = await mkdtemp(join(tmpdir(), "vantacord-test-"));
    return { dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}

/** Builds an archive laid out like Discord's real app.asar; `marker` makes each one's hash unique. */
export async function makeDiscordArchive(dest: string, marker = "1"): Promise<void> {
    const src = await mkdtemp(join(tmpdir(), "vantacord-fixture-"));
    try {
        await writeFile(
            join(src, "package.json"),
            JSON.stringify({ name: "discord", main: "bundle.js", description: "Bootstrapper" }),
        );
        await writeFile(join(src, "bundle.js"), `module.exports = ${JSON.stringify(marker)};`);
        await writeFile(join(src, "splashScreenPreload.js"), "// splash");
        await mkdir(join(src, "data"));
        await writeFile(join(src, "data", "strings.json"), "{}");
        await asar.createPackage(src, dest);
        asar.uncache(dest);
    } finally {
        await rm(src, { recursive: true, force: true });
    }
}

/** A two-file loader like other client mods use (package.json + index.js requiring the mod). */
export async function makeForeignLoader(dest: string, source: string): Promise<void> {
    const src = await mkdtemp(join(tmpdir(), "vantacord-fixture-"));
    try {
        await writeFile(join(src, "package.json"), JSON.stringify({ name: "discord", main: "index.js" }));
        await writeFile(join(src, "index.js"), source);
        await asar.createPackage(src, dest);
        asar.uncache(dest);
    } finally {
        await rm(src, { recursive: true, force: true });
    }
}

/** Writes a Squirrel-style Windows install: <root>/<Folder>/app-<version>/resources/{app.asar,build_info.json}. */
export async function makeWindowsInstall(
    root: string,
    channel: ReleaseChannel,
    version: string,
    marker = version,
): Promise<string> {
    const resources = join(root, WIN_FOLDERS[channel], `app-${version}`, "resources");
    await mkdir(resources, { recursive: true });
    await writeFile(join(resources, "build_info.json"), JSON.stringify({ releaseChannel: channel, version }));
    await makeDiscordArchive(join(resources, "app.asar"), marker);
    return resources;
}

export async function installationAt(resourcesDir: string): Promise<DiscordInstallation> {
    const installation = await inspectResources(resourcesDir, "manual");
    if (!installation) throw new Error(`No installation at ${resourcesDir}`);
    return installation;
}

export function memoryLogger(): { log: Logger; entries: LogEntry[] } {
    const entries: LogEntry[] = [];
    return { log: new Logger("Test", { level: "debug", sinks: [entry => entries.push(entry)] }), entries };
}

export interface TestContext extends OperationContext {
    paths: InjectorPaths;
    running: { value: boolean };
}

export async function makeContext(
    dataDir: string,
    options: { version?: string; runtimeSource?: string | null } = {},
): Promise<TestContext> {
    const paths = resolvePaths(dataDir);
    const running = { value: false };
    return {
        paths,
        version: options.version ?? "0.1.0",
        state: await InstallState.load(paths),
        log: memoryLogger().log,
        runtimeSource: options.runtimeSource ?? null,
        isDiscordRunning: async () => running.value,
        running,
    };
}

/** Builds an archive byte-for-byte from a header, to test malformed and hostile archives. */
export function rawArchive(header: unknown, data: Buffer = Buffer.alloc(0)): Buffer {
    const json = Buffer.from(JSON.stringify(header));
    const padded = Math.ceil(json.length / 4) * 4;
    const headerPickle = Buffer.alloc(8 + padded);
    headerPickle.writeUInt32LE(4 + padded, 0);
    headerPickle.writeUInt32LE(json.length, 4);
    json.copy(headerPickle, 8);
    const sizePickle = Buffer.alloc(8);
    sizePickle.writeUInt32LE(4, 0);
    sizePickle.writeUInt32LE(headerPickle.length, 4);
    return Buffer.concat([sizePickle, headerPickle, data]);
}
