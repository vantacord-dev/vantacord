// SPDX-License-Identifier: GPL-3.0-or-later

// Installs the runtime from a downloaded release folder (security rule 3): the manifest must carry
// a valid Ed25519 signature from a key built into this injector, the runtime archive must match
// the manifest's size and SHA-256, and it is unpacked into a staging folder and swapped in as one
// unit by deployRuntime. Nothing here downloads anything; the user picks the folder.

import { rm } from "node:fs/promises";
import { join } from "node:path";

import type { Logger } from "@vantacord/shared";
import { compareVersions, RELEASE_MANIFEST_FILE, RELEASE_PUBLIC_KEYS } from "@vantacord/shared";

import { readJsonFile, tempSibling } from "./fsutil";
import { deployRuntime } from "./install";
import type { InjectorPaths } from "./paths";
import { readSignedRelease, unpackRuntime } from "./verify";

export interface InstallReleaseOptions {
    paths: InjectorPaths;
    log: Logger;
    keys?: readonly string[];
    /** Install a version older than the deployed one. */
    allowDowngrade?: boolean;
}

/** Verifies a release folder and deploys its runtime. Settings and Discord's files are not touched. */
export async function installRelease(
    dir: string,
    { paths, log, keys = RELEASE_PUBLIC_KEYS, allowDowngrade = false }: InstallReleaseOptions,
): Promise<{ version: string; message: string }> {
    const manifest = await readSignedRelease(dir, keys);
    const deployed = await readJsonFile<{ version?: unknown }>(join(paths.runtimeDir, RELEASE_MANIFEST_FILE)).catch(
        () => null,
    );
    if (
        !allowDowngrade &&
        typeof deployed?.version === "string" &&
        compareVersions(manifest.version, deployed.version) < 0
    )
        throw new Error(`Version ${manifest.version} is older than the deployed ${deployed.version}`);

    const staging = tempSibling(paths.runtimeDir);
    try {
        await unpackRuntime(dir, manifest, staging);
        const runtime = await deployRuntime(staging, paths, log);
        await runtime.commit();
    } finally {
        await rm(staging, { recursive: true, force: true });
    }
    log.info(`Installed Vantacord ${manifest.version} from a verified release`);
    return {
        version: manifest.version,
        message: `Installed Vantacord ${manifest.version}. Restart Discord to use it.`,
    };
}
