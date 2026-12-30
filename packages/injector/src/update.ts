// SPDX-License-Identifier: GPL-3.0-or-later

// Updates from GitHub, when the user clicks in the injector or turned on automatic updates (the patcher's
// autoUpdate.ts uses this through "@vantacord/injector/update"): the latest release's manifest must carry a valid signature
// from a key built into Vantacord, and every downloaded file must match the manifest's size and
// SHA-256 before it is used. In the injector the runtime goes in through installRelease; on Windows the verified
// setup is then run to update the injector itself.

import { createWriteStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { ReleaseFile, ReleaseManifest } from "@vantacord/shared";
import {
    compareVersions,
    GITHUB_REPO_URL,
    parseReleaseManifest,
    RELEASE_MANIFEST_FILE,
    RELEASE_PUBLIC_KEYS,
    RELEASE_SIGNATURE_FILE,
    VERSION,
} from "@vantacord/shared";

import { sha256File } from "./fsutil";
import { verifyReleaseSignature } from "./verify";

export type Fetch = (url: string) => Promise<Response>;

const LATEST = `${GITHUB_REPO_URL}/releases/latest/download`;
const MAX_MANIFEST_BYTES = 64 * 1024;

export interface UpdateCheck {
    manifest: ReleaseManifest;
    /** The manifest's exact signed bytes and its signature, written next to the downloads. */
    bytes: Uint8Array;
    signature: string;
    newer: boolean;
}

async function getSmall(fetch: Fetch, url: string, maxBytes: number): Promise<Uint8Array> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`GitHub answered ${response.status} for ${url.split("/").pop() ?? url}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > maxBytes) throw new Error(`${url.split("/").pop() ?? url} is too large`);
    return bytes;
}

/** Asks GitHub for the latest release and checks its signature. */
export async function checkForUpdate(
    fetch: Fetch,
    { keys = RELEASE_PUBLIC_KEYS, current = VERSION }: { keys?: readonly string[]; current?: string } = {},
): Promise<UpdateCheck> {
    const bytes = await getSmall(fetch, `${LATEST}/${RELEASE_MANIFEST_FILE}`, MAX_MANIFEST_BYTES);
    const signature = new TextDecoder().decode(await getSmall(fetch, `${LATEST}/${RELEASE_SIGNATURE_FILE}`, 1024));
    if (!verifyReleaseSignature(bytes, signature, keys))
        throw new Error("The latest release on GitHub is not signed with Vantacord's key, so it was not used.");
    const manifest = parseReleaseManifest(JSON.parse(new TextDecoder().decode(bytes)));
    return { manifest, bytes, signature, newer: compareVersions(manifest.version, current) > 0 };
}

/** Streams one release file to disk, refusing more bytes than the manifest promised, then checks its hash. */
async function download(fetch: Fetch, version: string, file: ReleaseFile, dir: string): Promise<string> {
    const response = await fetch(`${GITHUB_REPO_URL}/releases/download/v${version}/${file.name}`);
    if (!response.ok || !response.body) throw new Error(`GitHub answered ${response.status} for ${file.name}`);
    const target = join(dir, file.name);
    let seen = 0;
    const limit = new Transform({
        transform(chunk: Buffer, _encoding, done) {
            seen += chunk.length;
            done(seen > file.size ? new Error(`${file.name} is larger than the release says`) : null, chunk);
        },
    });
    await pipeline(Readable.fromWeb(response.body as never), limit, createWriteStream(target));
    if (seen !== file.size) throw new Error(`${file.name} has the wrong size`);
    if ((await sha256File(target)) !== file.sha256) throw new Error(`${file.name} does not match its SHA-256`);
    return target;
}

/**
 * Downloads a checked release's runtime (and, when there is one for this platform, its setup) into a new
 * temporary folder laid out like a release folder. The caller installs from it and removes it. `platform` null: only the runtime.
 */
export async function downloadUpdate(
    fetch: Fetch,
    check: UpdateCheck,
    platform: string | null = `${process.platform}-${process.arch}`,
): Promise<{ dir: string; setup: string | null }> {
    const { manifest } = check;
    const runtime = manifest.files.find(f => f.kind === "runtime");
    if (!runtime) throw new Error("The release has no runtime archive");
    const setupFile = platform
        ? manifest.files.find(f => f.kind === "injector-setup" && f.platform === platform)
        : undefined;
    const dir = await mkdtemp(join(tmpdir(), "vantacord-update-"));
    try {
        await writeFile(join(dir, RELEASE_MANIFEST_FILE), check.bytes);
        await writeFile(join(dir, RELEASE_SIGNATURE_FILE), check.signature);
        await download(fetch, manifest.version, runtime, dir);
        const setup = setupFile ? await download(fetch, manifest.version, setupFile, dir) : null;
        return { dir, setup };
    } catch (error) {
        await rm(dir, { recursive: true, force: true });
        throw error;
    }
}
