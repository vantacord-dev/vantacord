// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { build } from "esbuild";
import type { BuildOptions } from "esbuild";

import type { BuildFile, BuildManifest, BuildMode } from "../packages/shared/src/index";
import { isMain, listFiles, log, readRootPackage, ROOT, runBin, sha256, toRepoPath } from "./utils";

export interface BuildTarget {
    /** Short name used in logs. */
    name: string;
    /** Package directory relative to the repository root. */
    packageDir: string;
    /** Entry points relative to packageDir. */
    entryPoints: string[];
    /** Output file relative to packageDir. */
    outfile: string;
    platform: NonNullable<BuildOptions["platform"]>;
    format: NonNullable<BuildOptions["format"]>;
    external?: string[];
}

/** Every bundle the repository produces. Later phases add the injector, patcher, preload, renderer and web targets. */
export const TARGETS: BuildTarget[] = [
    {
        name: "shared",
        packageDir: "packages/shared",
        entryPoints: ["src/index.ts"],
        outfile: "dist/index.js",
        platform: "neutral",
        format: "esm",
    },
];

export const MANIFEST_PATH = join(ROOT, "dist", "build-manifest.json");

export function esbuildOptions(target: BuildTarget, mode: BuildMode): BuildOptions {
    const dir = join(ROOT, target.packageDir);
    return {
        absWorkingDir: dir,
        entryPoints: target.entryPoints,
        outfile: target.outfile,
        bundle: true,
        platform: target.platform,
        format: target.format,
        target: "es2022",
        external: target.external ?? [],
        sourcemap: "linked",
        minify: mode === "production",
        legalComments: "linked",
        logLevel: "warning",
        metafile: false,
    };
}

function hashOutputs(): BuildFile[] {
    const files: BuildFile[] = [];
    for (const target of TARGETS) {
        for (const file of listFiles(join(ROOT, target.packageDir, "dist"), /\.tsbuildinfo$/)) {
            files.push({ path: toRepoPath(file), sha256: sha256(readFileSync(file)), size: statSync(file).size });
        }
    }
    return files.sort((a, b) => a.path.localeCompare(b.path));
}

function writeManifest(mode: BuildMode): BuildManifest {
    const pkg = readRootPackage();
    const files = hashOutputs();
    const manifest: BuildManifest = {
        name: pkg.name,
        version: pkg.version,
        mode,
        builtAt: new Date().toISOString(),
        buildHash: sha256(files.map(f => `${f.path}:${f.sha256}`).join("\n")),
        files,
    };
    mkdirSync(join(ROOT, "dist"), { recursive: true });
    writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 4) + "\n");
    return manifest;
}

/** Cleans, type-checks and emits declarations, bundles every target, then writes the build manifest. */
export async function buildAll(mode: BuildMode): Promise<BuildManifest> {
    const started = Date.now();
    log.info(`Building Vantacord (${mode})`);

    for (const target of TARGETS) rmSync(join(ROOT, target.packageDir, "dist"), { recursive: true, force: true });
    rmSync(join(ROOT, "dist"), { recursive: true, force: true });

    if (!runBin("tsc", ["-b"])) throw new Error("TypeScript compilation failed");
    log.info("Type check and declarations: OK");

    for (const target of TARGETS) {
        const result = await build(esbuildOptions(target, mode));
        log.info(`Bundled ${target.name}${result.warnings.length ? ` with ${result.warnings.length} warning(s)` : ""}`);
    }

    const manifest = writeManifest(mode);
    log.info(
        `Build ${manifest.version} complete in ${Date.now() - started}ms: ${manifest.files.length} files, hash ${manifest.buildHash.slice(0, 12)}`,
    );
    return manifest;
}

if (isMain(import.meta.url)) {
    const mode: BuildMode = process.argv.includes("--production") ? "production" : "development";
    buildAll(mode).catch((error: unknown) => {
        log.error("Build failed", error);
        process.exitCode = 1;
    });
}
