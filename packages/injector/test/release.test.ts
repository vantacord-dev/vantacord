// SPDX-License-Identifier: GPL-3.0-or-later

import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { Logger } from "@vantacord/shared";
import type { ReleaseManifest } from "@vantacord/shared";

import { resolvePaths } from "../src/paths";
import type { InjectorPaths } from "../src/paths";
import type { OperationContext } from "../src/install";
import { deployBundledRuntime } from "../src/install";
import { installRelease } from "../src/release";
import { checkForUpdate, downloadUpdate } from "../src/update";
import { verifyReleaseSignature } from "../src/verify";
import { extractZip, isSafeEntryName, writeZip } from "../src/zip";
import { tempDir } from "./helpers";

const log = new Logger("Test", { sinks: [] });
const LIMITS = { maxEntries: 100, maxTotalBytes: 1024 * 1024 };

function keyPair() {
    const { privateKey } = generateKeyPairSync("ed25519");
    const publicKey = createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64");
    return { privateKey, publicKey };
}

let dir: string;
let cleanup: () => Promise<void>;
let paths: InjectorPaths;
beforeEach(async () => {
    ({ dir, cleanup } = await tempDir());
    paths = resolvePaths(join(dir, "data"));
});
afterEach(() => cleanup());

/** A release folder with a runtime archive, signed by `privateKey`. */
function makeRelease(
    version: string,
    privateKey: ReturnType<typeof keyPair>["privateKey"],
    runtime: Record<string, string> = { "patcher.js": "p", "preload.js": "pl", "renderer.js": `r${version}` },
): string {
    const src = join(dir, `src-${version}`);
    const out = join(dir, `release-${version}`);
    mkdirSync(src, { recursive: true });
    mkdirSync(out, { recursive: true });
    for (const [name, text] of Object.entries(runtime)) writeFileSync(join(src, name), text);
    const archive = join(out, "runtime.zip");
    writeZip(
        archive,
        Object.keys(runtime).map(name => ({ name, file: join(src, name) })),
    );
    const manifest: ReleaseManifest = {
        format: 1,
        name: "vantacord",
        version,
        commit: "abc",
        createdAt: "2026-12-12T00:00:00Z",
        buildHash: "x",
        files: [
            {
                name: "runtime.zip",
                kind: "runtime",
                size: statSync(archive).size,
                sha256: createHash("sha256").update(readFileSync(archive)).digest("hex"),
            },
        ],
    };
    const bytes = Buffer.from(JSON.stringify(manifest));
    writeFileSync(join(out, "release.json"), bytes);
    writeFileSync(join(out, "release.json.sig"), sign(null, bytes, privateKey).toString("base64"));
    return out;
}

describe("zip", () => {
    it("round-trips files and keeps names", () => {
        writeFileSync(join(dir, "a.txt"), "hello ".repeat(100));
        writeFileSync(join(dir, "b.bin"), Buffer.from([0, 1, 2, 3]));
        writeZip(join(dir, "x.zip"), [
            { name: "a.txt", file: join(dir, "a.txt") },
            { name: "sub/b.bin", file: join(dir, "b.bin") },
        ]);
        expect(extractZip(join(dir, "x.zip"), join(dir, "out"), LIMITS)).toEqual(["a.txt", "sub/b.bin"]);
        expect(readFileSync(join(dir, "out", "a.txt"), "utf8")).toBe("hello ".repeat(100));
        expect([...readFileSync(join(dir, "out", "sub", "b.bin"))]).toEqual([0, 1, 2, 3]);
    });

    it("refuses paths that leave the target, and oversized or damaged archives", () => {
        for (const bad of ["../x", "a/../../x", "/abs", "C:/x", "a\\b", "", "a//b"])
            expect(isSafeEntryName(bad)).toBe(false);
        writeFileSync(join(dir, "a.txt"), "x".repeat(5000));
        writeZip(join(dir, "x.zip"), [{ name: "a.txt", file: join(dir, "a.txt") }]);
        expect(() => extractZip(join(dir, "x.zip"), join(dir, "o1"), { maxEntries: 5, maxTotalBytes: 100 })).toThrow(
            /allowed size/,
        );
        // A crafted entry name that climbs out of the folder.
        const zip = readFileSync(join(dir, "x.zip"));
        const evil = Buffer.from(zip.toString("latin1").replaceAll("a.txt", "../ax"), "latin1");
        writeFileSync(join(dir, "evil.zip"), evil);
        expect(() => extractZip(join(dir, "evil.zip"), join(dir, "o2"), LIMITS)).toThrow(/Unsafe/);
        // Flipped data byte: checksum or inflate error, never silent.
        const damaged = Buffer.from(zip);
        damaged[40] = (damaged[40] ?? 0) ^ 0xff;
        writeFileSync(join(dir, "bad.zip"), damaged);
        expect(() => extractZip(join(dir, "bad.zip"), join(dir, "o3"), LIMITS)).toThrow();
    });
});

describe("installing a release", () => {
    it("verifies the signature and hash, deploys the runtime and keeps settings", async () => {
        const { privateKey, publicKey } = keyPair();
        mkdirSync(dirname(paths.settingsFile), { recursive: true });
        writeFileSync(paths.settingsFile, '{"keep":true}');
        const result = await installRelease(makeRelease("1.2.0", privateKey), { paths, log, keys: [publicKey] });
        expect(result.version).toBe("1.2.0");
        expect(readFileSync(join(paths.runtimeDir, "renderer.js"), "utf8")).toBe("r1.2.0");
        expect(JSON.parse(readFileSync(join(paths.runtimeDir, "release.json"), "utf8")).version).toBe("1.2.0");
        expect(readFileSync(paths.settingsFile, "utf8")).toBe('{"keep":true}');
    });

    it("refuses an unknown key, a missing signature, no trusted keys, and tampered files", async () => {
        const signer = keyPair();
        const other = keyPair();
        const release = makeRelease("1.0.0", signer.privateKey);
        await expect(installRelease(release, { paths, log, keys: [other.publicKey] })).rejects.toThrow(/signature/);
        await expect(installRelease(release, { paths, log, keys: [] })).rejects.toThrow(/no release signing key/);

        writeFileSync(join(release, "runtime.zip"), "tampered");
        await expect(installRelease(release, { paths, log, keys: [signer.publicKey] })).rejects.toThrow(
            /wrong size|SHA-256/,
        );

        const edited = makeRelease("1.0.1", signer.privateKey);
        const manifest = JSON.parse(readFileSync(join(edited, "release.json"), "utf8")) as ReleaseManifest;
        writeFileSync(join(edited, "release.json"), JSON.stringify({ ...manifest, version: "9.9.9" }));
        await expect(installRelease(edited, { paths, log, keys: [signer.publicKey] })).rejects.toThrow(/signature/);
        expect(verifyReleaseSignature(Buffer.from("x"), "not base64 at all", [signer.publicKey])).toBe(false);
    });

    it("refuses a downgrade unless asked, and a runtime without its files", async () => {
        const { privateKey, publicKey } = keyPair();
        await installRelease(makeRelease("2.0.0", privateKey), { paths, log, keys: [publicKey] });
        const older = makeRelease("1.9.0", privateKey);
        await expect(installRelease(older, { paths, log, keys: [publicKey] })).rejects.toThrow(/older/);
        await installRelease(older, { paths, log, keys: [publicKey], allowDowngrade: true });
        expect(readFileSync(join(paths.runtimeDir, "renderer.js"), "utf8")).toBe("r1.9.0");

        const empty = makeRelease("3.0.0", privateKey, { "readme.txt": "no runtime" });
        await expect(installRelease(empty, { paths, log, keys: [publicKey] })).rejects.toThrow(/no patcher\.js/);
        expect(readFileSync(join(paths.runtimeDir, "renderer.js"), "utf8")).toBe("r1.9.0");
    });
});

describe("updating from GitHub", () => {
    /** Serves a release folder by file name, the way GitHub serves release downloads. */
    const serve = (folder: string, edit: (name: string, bytes: Buffer) => Buffer = (_n, b) => b) => {
        const asked: string[] = [];
        const fetch = async (url: string) => {
            asked.push(url);
            const name = url.split("/").pop() ?? "";
            try {
                return new Response(new Uint8Array(edit(name, readFileSync(join(folder, name)))));
            } catch {
                return new Response("missing", { status: 404 });
            }
        };
        return { fetch, asked };
    };

    it("checks the signature, downloads by version and installs a newer release", async () => {
        const { privateKey, publicKey } = keyPair();
        const { fetch, asked } = serve(makeRelease("1.3.0", privateKey));
        const check = await checkForUpdate(fetch, { keys: [publicKey], current: "1.2.0" });
        expect(check).toMatchObject({ newer: true, manifest: { version: "1.3.0" } });
        const download = await downloadUpdate(fetch, check);
        expect(download.setup).toBeNull();
        expect(asked.at(-1)).toMatch(/\/releases\/download\/v1\.3\.0\/runtime\.zip$/);
        await installRelease(download.dir, { paths, log, keys: [publicKey] });
        expect(readFileSync(join(paths.runtimeDir, "renderer.js"), "utf8")).toBe("r1.3.0");
        expect((await checkForUpdate(fetch, { keys: [publicKey], current: "1.3.0" })).newer).toBe(false);
    });

    it("refuses another key and a file that does not match the manifest", async () => {
        const { privateKey, publicKey } = keyPair();
        const folder = makeRelease("1.3.0", privateKey);
        await expect(checkForUpdate(serve(folder).fetch, { keys: [keyPair().publicKey] })).rejects.toThrow(
            /not signed/,
        );
        const tampered = serve(folder, (name, bytes) =>
            name === "runtime.zip" ? Buffer.concat([bytes, Buffer.from("x")]) : bytes,
        );
        const check = await checkForUpdate(tampered.fetch, { keys: [publicKey], current: "1.0.0" });
        await expect(downloadUpdate(tampered.fetch, check)).rejects.toThrow(/larger than the release says/);
    });

    it("keeps a newer installed runtime when the injector redeploys its own older one", async () => {
        const { privateKey, publicKey } = keyPair();
        await installRelease(makeRelease("9.0.0", privateKey), { paths, log, keys: [publicKey] });
        const ctx = {
            paths,
            log,
            version: "1.0.0",
            runtimeSource: join(dir, "nothing-here"),
        } as unknown as OperationContext;
        const result = await deployBundledRuntime(ctx);
        expect(result.deployed).toBe(true);
        expect(readFileSync(join(paths.runtimeDir, "renderer.js"), "utf8")).toBe("r9.0.0");
    });
});
