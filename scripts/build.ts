// SPDX-License-Identifier: GPL-3.0-or-later

import { copyFileSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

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
    /** Defines import.meta.url in a CommonJS bundle. Not for sandboxed preloads, which cannot require node:url. */
    importMetaShim?: boolean;
    /** Static files copied as-is: paths relative to packageDir. */
    assets?: { from: string; to: string }[];
}

/** Every bundle the repository produces. Later phases add the renderer and web targets. */
export const TARGETS: BuildTarget[] = [
    {
        name: "shared",
        packageDir: "packages/shared",
        entryPoints: ["src/index.ts"],
        outfile: "dist/index.js",
        platform: "neutral",
        format: "esm",
    },
    {
        name: "injector-main",
        packageDir: "packages/injector",
        entryPoints: ["src/main.ts"],
        outfile: "dist/main.cjs",
        platform: "node",
        format: "cjs",
        external: ["electron", "original-fs"],
        importMetaShim: true,
    },
    {
        name: "injector-preload",
        packageDir: "packages/injector",
        entryPoints: ["src/preload.ts"],
        outfile: "dist/preload.cjs",
        platform: "node",
        format: "cjs",
        external: ["electron"],
    },
    {
        name: "injector-cli",
        packageDir: "packages/injector",
        entryPoints: ["src/cli.ts"],
        outfile: "dist/cli.cjs",
        platform: "node",
        format: "cjs",
        external: ["electron", "original-fs"],
        importMetaShim: true,
    },
    {
        name: "injector-ui",
        packageDir: "packages/injector",
        entryPoints: ["src/ui/main.tsx"],
        outfile: "dist/ui/renderer.js",
        platform: "browser",
        format: "iife",
        assets: [{ from: "src/ui/index.html", to: "dist/ui/index.html" }],
    },
    // The runtime: what the injector deploys to <data>/dist and Discord's loader requires.
    {
        name: "patcher",
        packageDir: "packages/patcher",
        entryPoints: ["src/index.ts"],
        outfile: "../../dist/runtime/patcher.js",
        platform: "node",
        format: "cjs",
        external: ["electron", "original-fs"],
    },
    {
        name: "preload",
        packageDir: "packages/preload",
        entryPoints: ["src/index.ts"],
        outfile: "../../dist/runtime/preload.js",
        platform: "node",
        format: "cjs",
        external: ["electron"],
    },
];

/** Package folders with build output, each once. */
const PACKAGE_DIRS = [...new Set(TARGETS.map(t => t.packageDir))];

// Some dependencies (@electron/asar) call createRequire(import.meta.url), which is empty in a
// CommonJS bundle. Bundles that set importMetaShim define it from their own file name instead.
const CJS_IMPORT_META = {
    banner: { js: 'const __vantacordImportMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
    define: { "import.meta.url": "__vantacordImportMetaUrl" },
};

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
        jsx: "automatic",
        ...(target.importMetaShim ? CJS_IMPORT_META : {}),
    };
}

export function copyAssets(target: BuildTarget): void {
    for (const asset of target.assets ?? []) {
        const dest = join(ROOT, target.packageDir, asset.to);
        mkdirSync(dirname(dest), { recursive: true });
        copyFileSync(join(ROOT, target.packageDir, asset.from), dest);
    }
}

function hashOutputs(): BuildFile[] {
    const files: BuildFile[] = [];
    for (const dir of [...PACKAGE_DIRS.map(p => join(ROOT, p, "dist")), join(ROOT, "dist", "runtime")]) {
        for (const file of listFiles(dir, /\.tsbuildinfo$/)) {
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

    for (const packageDir of PACKAGE_DIRS) rmSync(join(ROOT, packageDir, "dist"), { recursive: true, force: true });
    rmSync(join(ROOT, "dist"), { recursive: true, force: true });

    if (!runBin("tsc", ["-b"])) throw new Error("TypeScript compilation failed");
    log.info("Type check and declarations: OK");

    for (const target of TARGETS) {
        const result = await build(esbuildOptions(target, mode));
        copyAssets(target);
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
