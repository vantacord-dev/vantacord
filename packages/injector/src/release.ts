// SPDX-License-Identifier: GPL-3.0-or-later

// Installs the runtime from a downloaded release folder (security rule 3): the manifest must carry
// a valid Ed25519 signature from a key built into this injector, the runtime archive must match
// the manifest's size and SHA-256, and it is unpacked into a staging folder and swapped in as one
// unit by deployRuntime. Nothing here downloads anything; the user picks the folder.

import { createPublicKey, verify } from "node:crypto";
import { readFile, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { Logger, ReleaseManifest } from "@vantacord/shared";
import {
    compareVersions,
    parseReleaseManifest,
    RELEASE_MANIFEST_FILE,
    RELEASE_PUBLIC_KEYS,
    RELEASE_SIGNATURE_FILE,
} from "@vantacord/shared";

import { exists, readJsonFile, sha256File, tempSibling } from "./fsutil";
import { deployRuntime } from "./install";
import type { InjectorPaths } from "./paths";
import { extractZip } from "./zip";

const MAX_MANIFEST_BYTES = 64 * 1024;
const RUNTIME_LIMITS = { maxEntries: 200, maxTotalBytes: 128 * 1024 * 1024 };
const RUNTIME_FILES = ["patcher.js", "preload.js", "renderer.js"];

/** True when any trusted key signed exactly these bytes. */
export function verifyReleaseSignature(manifest: Uint8Array, signature: string, keys: readonly string[]): boolean {
    const sig = Buffer.from(signature.trim(), "base64");
    if (sig.length !== 64) return false;
    return keys.some(key => {
        try {
            const publicKey = createPublicKey({ key: Buffer.from(key, "base64"), format: "der", type: "spki" });
            return publicKey.asymmetricKeyType === "ed25519" && verify(null, manifest, publicKey, sig);
        } catch {
            return false;
        }
    });
}

/** Reads and checks a release folder's signed manifest. */
export async function readSignedRelease(dir: string, keys: readonly string[]): Promise<ReleaseManifest> {
    if (!keys.length)
        throw new Error("This injector has no release signing key, so it cannot verify downloaded releases.");
    const manifestPath = join(dir, RELEASE_MANIFEST_FILE);
    if (!(await exists(manifestPath))) throw new Error(`${RELEASE_MANIFEST_FILE} not found in the selected folder`);
    if ((await stat(manifestPath)).size > MAX_MANIFEST_BYTES) throw new Error("Release manifest is too large");
    const bytes = await readFile(manifestPath);
    const signature = await readFile(join(dir, RELEASE_SIGNATURE_FILE), "utf8").catch(() => null);
    if (signature === null) throw new Error("The release is not signed");
    if (!verifyReleaseSignature(bytes, signature, keys))
        throw new Error("The release signature is not valid for this injector's key");
    return parseReleaseManifest(JSON.parse(bytes.toString("utf8")));
}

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
    const entry = manifest.files.find(f => f.kind === "runtime");
    if (!entry) throw new Error("The release has no runtime archive");

    const deployed = await readJsonFile<{ version?: unknown }>(join(paths.runtimeDir, RELEASE_MANIFEST_FILE)).catch(
        () => null,
    );
    if (
        !allowDowngrade &&
        typeof deployed?.version === "string" &&
        compareVersions(manifest.version, deployed.version) < 0
    )
        throw new Error(`Version ${manifest.version} is older than the deployed ${deployed.version}`);

    const archive = join(dir, entry.name);
    if (!(await exists(archive))) throw new Error(`${entry.name} is missing from the release folder`);
    if ((await stat(archive)).size !== entry.size) throw new Error(`${entry.name} has the wrong size`);
    if ((await sha256File(archive)) !== entry.sha256) throw new Error(`${entry.name} does not match its SHA-256`);

    const staging = tempSibling(paths.runtimeDir);
    try {
        extractZip(archive, staging, RUNTIME_LIMITS);
        for (const file of RUNTIME_FILES)
            if (!(await exists(join(staging, file)))) throw new Error(`The runtime archive has no ${file}`);
        // Kept with the runtime, so the next update can refuse a downgrade.
        await writeFile(join(staging, RELEASE_MANIFEST_FILE), JSON.stringify(manifest, null, 4) + "\n");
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
