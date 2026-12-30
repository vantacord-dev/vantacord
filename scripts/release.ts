// SPDX-License-Identifier: GPL-3.0-or-later

// pnpm release: validates the repository (which type-checks and builds every package), makes a
// production build, packs the runtime, the browser extensions and the injector for this platform
// into release/<version>/, and writes a SHA-256 list and a signed release.json.
//
//   pnpm release --key <private key file>     signed release (or VANTACORD_RELEASE_KEY=<file>)
//   pnpm release --unsigned                    for testing; the injector will not install it
//   pnpm release keygen <folder>               creates the project's signing key, outside the repository
//   pnpm release version <x.y.z>               sets the version everywhere it is recorded
//
// Other flags: --allow-dirty (uncommitted changes), --force (replace an existing release folder).

import { spawnSync } from "node:child_process";
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import type { KeyObject } from "node:crypto";
import {
    cpSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, relative, resolve, sep } from "node:path";

import type { ReleaseFile, ReleaseManifest } from "../packages/shared/src/index";
import {
    parseReleaseManifest,
    RELEASE_MANIFEST_FILE,
    RELEASE_PUBLIC_KEYS,
    RELEASE_SIGNATURE_FILE,
} from "../packages/shared/src/index";
import { writeZip } from "../packages/injector/src/zip";
import { ALL_PLUGINS, buildAll, isCustomBuild, MANIFEST_PATH } from "./build";
import { isMain, listFiles, log, readRootPackage, ROOT, runBin, sha256 } from "./utils";

/** The public half of a private key, as RELEASE_PUBLIC_KEYS lists it (SPKI DER, base64). */
export function publicKeyOf(privateKey: KeyObject): string {
    return createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64");
}

/** Signs the manifest's exact bytes with Ed25519; base64. */
export function signManifest(manifest: Uint8Array, privateKey: KeyObject): string {
    if (privateKey.asymmetricKeyType !== "ed25519") throw new Error("The release key must be an Ed25519 key");
    return sign(null, manifest, privateKey).toString("base64");
}

function isInside(child: string, parent: string): boolean {
    const rel = relative(resolve(parent), resolve(child));
    return rel === "" || (!rel.startsWith("..") && !rel.includes(":"));
}

/** Writes a new Ed25519 key pair into `dir`, which must be outside the repository. Never overwrites. */
export function keygen(dir: string): { privateFile: string; publicKey: string } {
    if (isInside(dir, ROOT)) throw new Error("Keep the signing key outside the repository");
    const privateFile = join(dir, "vantacord-release-key.pem");
    if (existsSync(privateFile)) throw new Error(`${privateFile} already exists; not overwriting it`);
    mkdirSync(dir, { recursive: true });
    const { privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(privateFile, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600, flag: "wx" });
    const publicKey = publicKeyOf(privateKey);
    writeFileSync(join(dir, "vantacord-release-key.pub.txt"), publicKey + "\n", { flag: "wx" });
    return { privateFile, publicKey };
}

/** Sets the version in the root package.json, every workspace package and VERSION, which must all agree. */
export function setVersion(version: string, root = ROOT): string[] {
    if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) throw new Error(`Not a version: ${version}`);
    const changed: string[] = [];
    const packageFiles = [
        join(root, "package.json"),
        ...readdirSync(join(root, "packages"), { withFileTypes: true })
            .filter(d => d.isDirectory() && existsSync(join(root, "packages", d.name, "package.json")))
            .map(d => join(root, "packages", d.name, "package.json")),
    ];
    for (const file of packageFiles) {
        const text = readFileSync(file, "utf8");
        const next = text.replace(/^(\s*"version":\s*)"[^"]*"/m, `$1"${version}"`);
        if (next === text) continue;
        writeFileSync(file, next);
        changed.push(file);
    }
    const constants = join(root, "packages", "shared", "src", "constants.ts");
    const text = readFileSync(constants, "utf8");
    const next = text.replace(/export const VERSION = "[^"]*";/, `export const VERSION = "${version}";`);
    if (next === text && !text.includes(`VERSION = "${version}"`)) throw new Error("VERSION not found in constants.ts");
    if (next !== text) {
        writeFileSync(constants, next);
        changed.push(constants);
    }
    return changed;
}

function git(args: string[]): string {
    const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", shell: false });
    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);
    return result.stdout.trim();
}

function zipFolder(target: string, dir: string, prefix = "", extra: { name: string; file: string }[] = []): void {
    writeZip(target, [
        ...listFiles(dir).map(file => ({ name: prefix + relative(dir, file).split(sep).join("/"), file })),
        ...extra,
    ]);
}

/** Where the installed Electron keeps its prebuilt app for this platform. */
function electronDist(): string {
    const require = createRequire(join(ROOT, "packages", "injector", "package.json"));
    const dist = join(dirname(require.resolve("electron/package.json")), "dist");
    if (!existsSync(dist)) throw new Error("Electron's prebuilt app is missing; run pnpm install");
    return dist;
}

/**
 * The injector as a standalone app for this platform: Electron's prebuilt binary with the
 * injector in resources/app. Other platforms are packed on their own machines (no cross builds).
 */
function packInjector(stage: string, version: string): string {
    const dir = join(stage, "Vantacord Injector");
    cpSync(electronDist(), dir, { recursive: true });
    const resources =
        process.platform === "darwin" ? join(dir, "Electron.app", "Contents", "Resources") : join(dir, "resources");
    rmSync(join(resources, "default_app.asar"), { force: true });
    const app = join(resources, "app");
    const injectorDist = join(ROOT, "packages", "injector", "dist");
    mkdirSync(app, { recursive: true });
    for (const file of ["main.cjs", "preload.cjs", "cli.cjs", "icon.ico"])
        cpSync(join(injectorDist, file), join(app, file));
    cpSync(join(injectorDist, "ui"), join(app, "ui"), { recursive: true });
    cpSync(join(ROOT, "dist", "runtime"), join(app, "runtime"), { recursive: true });
    cpSync(join(ROOT, "LICENSE"), join(app, "LICENSE"));
    writeFileSync(
        join(app, "package.json"),
        JSON.stringify(
            { name: "vantacord-injector", version, private: true, license: "GPL-3.0-or-later", main: "main.cjs" },
            null,
            4,
        ) + "\n",
    );
    if (process.platform === "win32") renameSync(join(dir, "electron.exe"), join(dir, "Vantacord Injector.exe"));
    else if (process.platform === "linux") renameSync(join(dir, "electron"), join(dir, "vantacord-injector"));
    return dir;
}

/** The .NET Framework compiler that ships with Windows; builds the setup without extra downloads. */
const CSC = join(process.env["WINDIR"] ?? "C:\\Windows", "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");

/**
 * Windows only: a single-file "Vantacord Injector Setup.exe" that carries the injector zip
 * (packages/injector/setup/Setup.cs installs it for the current user).
 */
export function buildSetupExe(target: string, injectorZip: string, version: string): void {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Bad version for the setup: ${version}`);
    if (!existsSync(CSC)) throw new Error(`The .NET Framework compiler was not found at ${CSC}`);
    const info = join(dirname(target), `setup-info-${process.pid}.cs`);
    writeFileSync(
        info,
        [
            "using System.Reflection;",
            '[assembly: AssemblyTitle("Vantacord Injector Setup")]',
            '[assembly: AssemblyProduct("Vantacord")]',
            `[assembly: AssemblyVersion("${version}.0")]`,
            `[assembly: AssemblyFileVersion("${version}.0")]`,
            `static class SetupInfo { public const string Version = "${version}"; }`,
            "",
        ].join("\n"),
    );
    try {
        const result = spawnSync(
            CSC,
            [
                "/nologo",
                "/target:winexe",
                "/optimize+",
                `/win32icon:${join(ROOT, "packages", "injector", "assets", "icon.ico")}`,
                `/out:${target}`,
                "/r:System.IO.Compression.dll",
                "/r:System.IO.Compression.FileSystem.dll",
                "/r:System.Windows.Forms.dll",
                `/resource:${injectorZip},injector.zip`,
                join(ROOT, "packages", "injector", "setup", "Setup.cs"),
                info,
            ],
            { encoding: "utf8", shell: false },
        );
        if (result.status !== 0) throw new Error(`Compiling the setup failed:\n${result.stdout}${result.stderr}`);
    } finally {
        rmSync(info, { force: true });
    }
}

interface ReleaseOptions {
    keyFile: string | null;
    unsigned: boolean;
    allowDirty: boolean;
    force: boolean;
}

export async function release(options: ReleaseOptions): Promise<string> {
    const { version } = readRootPackage();
    const out = join(ROOT, "release", version);

    // Everything that can be refused is checked before the long part.
    let privateKey: KeyObject | null = null;
    if (options.keyFile) {
        privateKey = createPrivateKey(readFileSync(options.keyFile));
        const publicKey = publicKeyOf(privateKey);
        if (!RELEASE_PUBLIC_KEYS.includes(publicKey))
            throw new Error(
                `This key is not in RELEASE_PUBLIC_KEYS (packages/shared/src/release.ts), so injectors could not ` +
                    `verify the release. Add its public key first: ${publicKey}`,
            );
    } else if (!options.unsigned) {
        throw new Error(
            "No signing key. Pass --key <file> or set VANTACORD_RELEASE_KEY; create one with " +
                "`pnpm release keygen <folder outside the repository>`, or pass --unsigned for a test release.",
        );
    }
    const commit = git(["rev-parse", "HEAD"]);
    if (git(["status", "--porcelain"]) && !options.allowDirty)
        throw new Error("The working tree has uncommitted changes; commit them or pass --allow-dirty");
    if (existsSync(out)) {
        if (!options.force) throw new Error(`${relative(ROOT, out)} already exists; pass --force to replace it`);
        rmSync(out, { recursive: true, force: true });
    }

    log.info("Validating (type check, build, lint, tests)");
    if (!runBin("tsx", ["scripts/validate.ts"])) throw new Error("Validation failed; no release was made");
    log.info("Production build");
    // Would also ship them to everyone, and switch automatic updates off in this release.
    if (isCustomBuild("production", ALL_PLUGINS))
        throw new Error("userplugins/ has plugins in it; move them out before a release");
    const build = await buildAll("production");

    const stage = join(out, ".stage");
    mkdirSync(stage, { recursive: true });
    const platform = `${process.platform}-${process.arch}`;
    const archives: { name: string; kind: ReleaseFile["kind"]; platform?: string; make: (file: string) => void }[] = [
        {
            name: `vantacord-${version}-runtime.zip`,
            kind: "runtime",
            // GPL: the licence travels with every copy (the injector ignores extra files here).
            make: f =>
                zipFolder(f, join(ROOT, "dist", "runtime"), "", [{ name: "LICENSE", file: join(ROOT, "LICENSE") }]),
        },
        {
            name: `vantacord-${version}-chrome.zip`,
            kind: "extension-chrome",
            make: f => zipFolder(f, join(ROOT, "dist", "web", "chrome")),
        },
        {
            name: `vantacord-${version}-firefox.xpi`,
            kind: "extension-firefox",
            make: f => zipFolder(f, join(ROOT, "dist", "web", "firefox")),
        },
        {
            name: `vantacord-${version}-injector-${platform}.zip`,
            kind: "injector",
            platform,
            make: f => zipFolder(f, packInjector(stage, version), "Vantacord Injector/"),
        },
        ...(process.platform === "win32"
            ? [
                  {
                      name: `vantacord-${version}-injector-setup.exe`,
                      kind: "injector-setup" as const,
                      platform,
                      // Runs after the injector zip above, which it embeds.
                      make: (f: string) =>
                          buildSetupExe(f, join(out, `vantacord-${version}-injector-${platform}.zip`), version),
                  },
              ]
            : []),
    ];
    const files: ReleaseFile[] = [];
    for (const archive of archives) {
        const file = join(out, archive.name);
        archive.make(file);
        files.push({
            name: archive.name,
            kind: archive.kind,
            ...(archive.platform ? { platform: archive.platform } : {}),
            size: statSync(file).size,
            sha256: sha256(readFileSync(file)),
        });
        log.info(`Packed ${archive.name}`);
    }
    rmSync(stage, { recursive: true, force: true });

    const manifest: ReleaseManifest = {
        format: 1,
        name: "vantacord",
        version,
        commit,
        createdAt: new Date().toISOString(),
        buildHash: build.buildHash,
        files,
    };
    parseReleaseManifest(manifest); // the injector's own check, before anything is signed
    const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 4) + "\n");
    writeFileSync(join(out, RELEASE_MANIFEST_FILE), manifestBytes);
    writeFileSync(join(out, "SHA256SUMS"), files.map(f => `${f.sha256}  ${f.name}\n`).join(""));
    cpSync(MANIFEST_PATH, join(out, "build-manifest.json"));
    if (privateKey) writeFileSync(join(out, RELEASE_SIGNATURE_FILE), signManifest(manifestBytes, privateKey) + "\n");
    else log.warn("Unsigned release: the injector will refuse to install it");
    return out;
}

function flagValue(args: string[], flag: string): string | null {
    const i = args.indexOf(flag);
    return i >= 0 ? (args[i + 1] ?? null) : null;
}

if (isMain(import.meta.url)) {
    const args = process.argv.slice(2);
    const run = async () => {
        if (args[0] === "version") {
            const version = args[1];
            if (!version) throw new Error("Usage: pnpm release version <x.y.z>");
            for (const file of setVersion(version)) log.info(`Set ${version} in ${relative(ROOT, file)}`);
            return;
        }
        if (args[0] === "keygen") {
            const dir = args[1];
            if (!dir) throw new Error("Usage: pnpm release keygen <folder outside the repository>");
            const { privateFile, publicKey } = keygen(resolve(dir));
            log.info(`Private key: ${privateFile}. Keep it secret and backed up; it is never committed.`);
            log.info(`Add this public key to RELEASE_PUBLIC_KEYS in packages/shared/src/release.ts: ${publicKey}`);
            return;
        }
        const out = await release({
            keyFile: flagValue(args, "--key") ?? process.env["VANTACORD_RELEASE_KEY"] ?? null,
            unsigned: args.includes("--unsigned"),
            allowDirty: args.includes("--allow-dirty"),
            force: args.includes("--force"),
        });
        log.info(`Release written to ${relative(ROOT, out)}`);
    };
    run().catch((error: unknown) => {
        log.error("Release failed", error);
        process.exitCode = 1;
    });
}
