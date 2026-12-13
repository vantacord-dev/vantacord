// SPDX-License-Identifier: GPL-3.0-or-later

import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { verifyReleaseSignature } from "../../packages/injector/src/release";
import { keygen, publicKeyOf, setVersion, signManifest } from "../release";
import { ROOT } from "../utils";

describe("release signing", () => {
    it("signs in the form the injector verifies", () => {
        const { privateKey } = generateKeyPairSync("ed25519");
        const bytes = Buffer.from('{"version":"1.0.0"}\n');
        const signature = signManifest(bytes, privateKey);
        expect(verifyReleaseSignature(bytes, signature, [publicKeyOf(privateKey)])).toBe(true);
        expect(verifyReleaseSignature(Buffer.from("other"), signature, [publicKeyOf(privateKey)])).toBe(false);
    });

    it("refuses keys that are not Ed25519", () => {
        const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
        expect(() => signManifest(Buffer.from("x"), privateKey)).toThrow(/Ed25519/);
    });

    it("creates keys only outside the repository and never overwrites one", () => {
        expect(() => keygen(join(ROOT, "keys"))).toThrow(/outside the repository/);
        expect(existsSync(join(ROOT, "keys"))).toBe(false);
        const dir = mkdtempSync(join(tmpdir(), "vantacord-key-"));
        try {
            const { privateFile, publicKey } = keygen(dir);
            expect(readFileSync(join(dir, "vantacord-release-key.pub.txt"), "utf8").trim()).toBe(publicKey);
            expect(readFileSync(privateFile, "utf8")).toContain("PRIVATE KEY");
            expect(() => keygen(dir)).toThrow(/already exists/);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    });

    it("sets the version in every package and in VERSION", () => {
        const root = mkdtempSync(join(tmpdir(), "vantacord-version-"));
        try {
            const pkg = (name: string) =>
                JSON.stringify({ name, version: "0.1.0", dependencies: { x: "1.0.0" } }, null, 4);
            writeFileSync(join(root, "package.json"), pkg("vantacord"));
            for (const dir of ["shared", "web"]) {
                mkdirSync(join(root, "packages", dir, "src"), { recursive: true });
                writeFileSync(join(root, "packages", dir, "package.json"), pkg(`@vantacord/${dir}`));
            }
            writeFileSync(join(root, "packages", "shared", "src", "constants.ts"), 'export const VERSION = "0.1.0";\n');
            expect(setVersion("0.2.0", root)).toHaveLength(4);
            const web = JSON.parse(readFileSync(join(root, "packages", "web", "package.json"), "utf8"));
            expect([web.version, web.dependencies.x]).toEqual(["0.2.0", "1.0.0"]);
            expect(readFileSync(join(root, "packages", "shared", "src", "constants.ts"), "utf8")).toContain('"0.2.0"');
            expect(() => setVersion("2", root)).toThrow(/Not a version/);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
