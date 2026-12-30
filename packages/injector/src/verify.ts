// SPDX-License-Identifier: GPL-3.0-or-later

// Checks a release folder and unpacks its runtime (security rule 3). Shared by the injector and, through the
// "@vantacord/injector/verify" export, the automatic updates inside Discord: nothing here may start a process
// or touch an installation.

import { createPublicKey, verify } from "node:crypto";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { ReleaseManifest } from "@vantacord/shared";
import { parseReleaseManifest, RELEASE_MANIFEST_FILE, RELEASE_SIGNATURE_FILE } from "@vantacord/shared";

import { exists, sha256File } from "./fsutil";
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
        throw new Error("This Vantacord has no release signing key, so it cannot verify downloaded releases.");
    const manifestPath = join(dir, RELEASE_MANIFEST_FILE);
    if (!(await exists(manifestPath))) throw new Error(`${RELEASE_MANIFEST_FILE} not found in the selected folder`);
    if ((await stat(manifestPath)).size > MAX_MANIFEST_BYTES) throw new Error("Release manifest is too large");
    const bytes = await readFile(manifestPath);
    const signature = await readFile(join(dir, RELEASE_SIGNATURE_FILE), "utf8").catch(() => null);
    if (signature === null) throw new Error("The release is not signed");
    if (!verifyReleaseSignature(bytes, signature, keys))
        throw new Error("The release signature is not valid for Vantacord's key");
    return parseReleaseManifest(JSON.parse(bytes.toString("utf8")));
}

/** Checks the runtime archive of a release folder against its (already checked) manifest and unpacks it into a new folder. */
export async function unpackRuntime(dir: string, manifest: ReleaseManifest, target: string): Promise<void> {
    const entry = manifest.files.find(f => f.kind === "runtime");
    if (!entry) throw new Error("The release has no runtime archive");
    const archive = join(dir, entry.name);
    if (!(await exists(archive))) throw new Error(`${entry.name} is missing from the release folder`);
    if ((await stat(archive)).size !== entry.size) throw new Error(`${entry.name} has the wrong size`);
    if ((await sha256File(archive)) !== entry.sha256) throw new Error(`${entry.name} does not match its SHA-256`);
    extractZip(archive, target, RUNTIME_LIMITS);
    for (const file of RUNTIME_FILES)
        if (!(await exists(join(target, file)))) throw new Error(`The runtime archive has no ${file}`);
    // Kept with the runtime, so the next update can refuse a downgrade.
    await writeFile(join(target, RELEASE_MANIFEST_FILE), JSON.stringify(manifest, null, 4) + "\n");
}
