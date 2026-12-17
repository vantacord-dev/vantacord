// SPDX-License-Identifier: GPL-3.0-or-later

// Release manifests: what `pnpm release` writes next to the archives and the injector checks
// before installing a downloaded runtime (security rule 3). The manifest's exact bytes are signed
// with Ed25519; release.json.sig holds the base64 signature.

export const RELEASE_MANIFEST_FILE = "release.json";
export const RELEASE_SIGNATURE_FILE = "release.json.sig";

/**
 * Public keys allowed to sign releases: Ed25519, SPKI DER, base64. The project owner's key, made with
 * `pnpm release keygen` on 2026-12-17; its private half is kept outside the repository.
 */
export const RELEASE_PUBLIC_KEYS: readonly string[] = ["MCowBQYDK2VwAyEAgeF0JFETbr3W8xfmLjuhtrh1U+z1jLlyxYAoXziOFso="];

export const RELEASE_FILE_KINDS = [
    "runtime",
    "injector",
    "injector-setup",
    "extension-chrome",
    "extension-firefox",
] as const;
export type ReleaseFileKind = (typeof RELEASE_FILE_KINDS)[number];

export interface ReleaseFile {
    /** File name in the release folder. */
    name: string;
    kind: ReleaseFileKind;
    /** `win32-x64` and similar, for the injector. */
    platform?: string;
    size: number;
    sha256: string;
}

export interface ReleaseManifest {
    format: 1;
    name: string;
    version: string;
    /** Git commit the release was built from. */
    commit: string;
    createdAt: string;
    /** The production build's buildHash (dist/build-manifest.json). */
    buildHash: string;
    files: ReleaseFile[];
}

const SAFE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** Checks the shape of a parsed release.json; throws with the first problem found. */
export function parseReleaseManifest(value: unknown): ReleaseManifest {
    const fail = (why: string): never => {
        throw new Error(`Invalid release manifest: ${why}`);
    };
    if (!value || typeof value !== "object" || Array.isArray(value)) fail("not an object");
    const m = value as Record<string, unknown>;
    if (m["format"] !== 1) fail("unknown format");
    if (m["name"] !== "vantacord") fail("not a Vantacord release");
    if (typeof m["version"] !== "string" || !VERSION.test(m["version"])) fail("bad version");
    for (const key of ["commit", "createdAt", "buildHash"]) if (typeof m[key] !== "string") fail(`${key} missing`);
    if (!Array.isArray(m["files"]) || m["files"].length > 64) fail("files missing");
    const names = new Set<string>();
    for (const f of m["files"] as unknown[]) {
        const file = (f ?? {}) as Record<string, unknown>;
        if (typeof file["name"] !== "string" || !SAFE_NAME.test(file["name"])) fail("bad file name");
        if (names.has(file["name"] as string)) fail("duplicate file name");
        names.add(file["name"] as string);
        if (!(RELEASE_FILE_KINDS as readonly unknown[]).includes(file["kind"])) fail("bad file kind");
        if (typeof file["size"] !== "number" || !Number.isSafeInteger(file["size"]) || file["size"] < 0)
            fail("bad file size");
        if (typeof file["sha256"] !== "string" || !SHA256.test(file["sha256"])) fail("bad file hash");
        if (file["platform"] !== undefined && typeof file["platform"] !== "string") fail("bad platform");
    }
    return value as ReleaseManifest;
}
