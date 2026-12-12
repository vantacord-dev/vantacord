// SPDX-License-Identifier: GPL-3.0-or-later

import {
    copyFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

import { build } from "esbuild";
import type { BuildOptions, Plugin } from "esbuild";

import type { BuildFile, BuildManifest, BuildMode } from "../packages/shared/src/index";
import { isMain, listFiles, log, readRootPackage, ROOT, runBin, sha256, toRepoPath } from "./utils";
import { VENCORD_DEFINES, vencordAliases } from "./vencord-paths";

/** Where a renderer bundle runs. Plugin folders ending in `.desktop` or `.web` are built only for that host. */
export type Host = "desktop" | "web";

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
    /** Provides the generated `~plugins` module: every built-in and user plugin for that host. */
    pluginIndex?: Host;
    /** Provides the generated `~pluginHelpers` module (every plugin's main-process native.ts). */
    pluginHelpers?: boolean;
    /** JSX compiles to `React.createElement` with a React the code imports itself (Discord's), never bundled. */
    classicJsx?: boolean;
}

/** Every bundle the repository produces. */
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
        pluginHelpers: true,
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
    {
        name: "renderer",
        packageDir: "packages/renderer",
        entryPoints: ["src/runtime.ts"],
        outfile: "../../dist/runtime/renderer.js",
        platform: "browser",
        format: "iife",
        pluginIndex: "desktop",
        classicJsx: true,
    },
    // The browser extension's page script: the same renderer, with the web bridge and plugin set.
    {
        name: "web",
        packageDir: "packages/web",
        entryPoints: ["src/index.ts"],
        outfile: "../../dist/web/vantacord.js",
        platform: "browser",
        format: "iife",
        pluginIndex: "web",
        classicJsx: true,
    },
];

/** Folders whose subfolders are plugins, each with an index.ts or index.tsx. */
const PLUGIN_ROOTS = [join(ROOT, "packages", "renderer", "src", "plugins"), join(ROOT, "userplugins")];
/** Vencord's library and plugins, copied (see ASSUMPTIONS.md); its plugins go through the adapter. */
const VENCORD_DIR = join(ROOT, "packages", "renderer", "src", "vencord");
const VENCORD_PLUGIN_ROOTS = [join(VENCORD_DIR, "plugins", "_api"), join(VENCORD_DIR, "plugins")];
const VENCORD_ADAPTER = join(VENCORD_DIR, "adapter.ts");
/** The import user plugins use for the plugin API. */
const API_ALIAS = { "@vantacord/renderer": join(ROOT, "packages", "renderer", "src", "api", "index.ts") };

export function pluginEntries(roots = PLUGIN_ROOTS, host: Host = "desktop"): string[] {
    const otherHost = host === "desktop" ? ".web" : ".desktop";
    const entries: string[] = [];
    for (const root of roots) {
        if (!existsSync(root)) continue;
        for (const dir of readdirSync(root, { withFileTypes: true })
            // "_api" is a folder of plugins, not one; ".web" and ".desktop" plugins are for that host only.
            .filter(d => d.isDirectory() && d.name !== "_api" && !d.name.endsWith(otherHost))
            .sort((a, b) => a.name.localeCompare(b.name))) {
            const entry = ["index.ts", "index.tsx"].map(f => join(root, dir.name, f)).find(f => existsSync(f));
            if (entry) entries.push(entry);
        }
    }
    return entries;
}

/**
 * esbuild plugin that answers `import plugins from "~plugins"` with the list of plugin default
 * exports. Vencord plugins are passed through the adapter, which turns them into Vantacord plugins.
 */
/**
 * Every plugin's main-process helpers (a native.ts beside its index file), with the plugin's name.
 * Built-in and ported plugins only: user plugins are untrusted and never get code into Discord's main
 * process (ASSUMPTIONS.md, security rules 2 and 7).
 */
export function pluginHelperFiles(
    roots = [PLUGIN_ROOTS[0] as string, ...VENCORD_PLUGIN_ROOTS],
): { name: string; file: string }[] {
    const found: { name: string; file: string }[] = [];
    for (const entry of pluginEntries(roots)) {
        const file = join(dirname(entry), "native.ts");
        if (!existsSync(file)) continue;
        const name = /definePlugin\(\{[\s\S]*?\bname:\s*"(\w+)"/.exec(readFileSync(entry, "utf8"))?.[1];
        if (!name) throw new Error(`${toRepoPath(entry)}: has a native.ts but no plugin name could be read`);
        found.push({ name, file });
    }
    return found;
}

/** Generates `~pluginHelpers`: each plugin's native.ts exports, by plugin name. */
export function pluginHelpersPlugin(files = pluginHelperFiles()): Plugin {
    const path = (file: string) => JSON.stringify(file.replaceAll("\\", "/"));
    return {
        name: "vantacord-plugin-helpers",
        setup(b) {
            b.onResolve({ filter: /^~pluginHelpers$/ }, () => ({
                path: "~pluginHelpers",
                namespace: "vantacord-helpers",
            }));
            b.onLoad({ filter: /.*/, namespace: "vantacord-helpers" }, () => ({
                contents:
                    files.map((f, i) => `import * as h${i} from ${path(f.file)};`).join("\n") +
                    `\nexport default {${files.map((f, i) => `${JSON.stringify(f.name)}: h${i}`).join(",")}};\n`,
                resolveDir: ROOT,
                loader: "ts",
                watchFiles: files.map(f => f.file),
            }));
        },
    };
}

export function pluginIndexPlugin(
    host: Host = "desktop",
    entries = pluginEntries(PLUGIN_ROOTS, host),
    vencordEntries = pluginEntries(VENCORD_PLUGIN_ROOTS, host),
): Plugin {
    const all = [...entries, ...vencordEntries];
    const path = (file: string) => JSON.stringify(file.replaceAll("\\", "/"));
    return {
        name: "vantacord-plugin-index",
        setup(b) {
            b.onResolve({ filter: /^~plugins$/ }, () => ({ path: "~plugins", namespace: "vantacord-plugins" }));
            b.onLoad({ filter: /.*/, namespace: "vantacord-plugins" }, () => ({
                contents:
                    // First: Vencord modules read these globals while they load.
                    `import ${path(join(VENCORD_DIR, "setGlobals.ts"))};\n` +
                    `import { fromVencord } from ${path(VENCORD_ADAPTER)};\n` +
                    `export { installVencordCompat, startVencordCompat } from ${path(join(VENCORD_DIR, "bootstrap.ts"))};\n` +
                    all.map((file, i) => `import p${i} from ${path(file)};`).join("\n") +
                    `\nexport default [${all
                        .map((_, i) => (i < entries.length ? `p${i}` : `fromVencord(p${i})`))
                        .join(",")}];\n`,
                resolveDir: ROOT,
                loader: "ts",
                watchFiles: all,
            }));
        },
    };
}

const VENCORD_ALIASES = vencordAliases(ROOT);

/** Resolves Vencord's import aliases, and loads its stylesheets the way Vencord's build does. */
export function vencordPlugin(): Plugin {
    const STYLE_MODULE =
        "(window.VencordStyles ??= new Map()).set(STYLE_NAME, { name: STYLE_NAME, source: STYLE_SOURCE, classNames: {}, dom: null });\nexport default STYLE_NAME;\n";
    return {
        name: "vantacord-vencord",
        setup(b) {
            b.onResolve(
                { filter: /^@(webpack|api|components|utils|shared|plugins|debug|vencord\/discord-types)(\/|$)/ },
                async args => {
                    const alias = VENCORD_ALIASES.find(([a]) => args.path === a || args.path.startsWith(`${a}/`));
                    if (!alias) return undefined;
                    if (alias[0] === "@vencord/discord-types") {
                        // Types only, except the enums, which are real code.
                        const rest = args.path.slice(alias[0].length);
                        const vendor = join(ROOT, "packages", "renderer", "vendor", "discord-types");
                        if (rest.startsWith("/enums"))
                            return b.resolve(join(vendor, rest), { resolveDir: args.resolveDir, kind: args.kind });
                        // Declarations only: imports of them carry no code.
                        return { path: args.path, namespace: "vencord-types" };
                    }
                    return b.resolve(alias[1] + args.path.slice(alias[0].length), {
                        resolveDir: args.resolveDir,
                        kind: args.kind,
                    });
                },
            );
            b.onLoad({ filter: /.*/, namespace: "vencord-types" }, () => ({ contents: "export {};", loader: "js" }));
            // `import name from "./x.css?managed"`: a named style the plugin turns on and off.
            b.onResolve({ filter: /\.css\?managed$/ }, args => ({
                path: join(args.resolveDir, args.path.replace("?managed", "")),
                namespace: "vencord-managed-style",
            }));
            b.onLoad({ filter: /\.css$/, namespace: "vencord-managed-style" }, args => ({
                loader: "js",
                contents: STYLE_MODULE.replaceAll(
                    "STYLE_SOURCE",
                    JSON.stringify(readFileSync(args.path, "utf8")),
                ).replaceAll("STYLE_NAME", JSON.stringify(relative(VENCORD_DIR, args.path).replaceAll("\\", "/"))),
            }));
            // A plain `import "./x.css"`: always-on CSS; Vencord's Styles API adds it to the page.
            b.onLoad({ filter: /\.css$/ }, args => ({
                loader: "js",
                contents: `(window.VantacordVencordCss ??= []).push(${JSON.stringify(readFileSync(args.path, "utf8"))});`,
            }));
        },
    };
}

/** Package folders with build output, each once. */
const PACKAGE_DIRS = [...new Set(TARGETS.map(t => t.packageDir))];

// Some dependencies (@electron/asar) call createRequire(import.meta.url), which is empty in a
// CommonJS bundle. Bundles that set importMetaShim define it from their own file name instead.
const CJS_IMPORT_META = {
    banner: { js: 'const __vantacordImportMetaUrl = require("node:url").pathToFileURL(__filename).href;' },
    define: { "import.meta.url": "__vantacordImportMetaUrl" },
};

const CLASSIC_JSX: BuildOptions = {
    jsx: "transform",
    jsxFactory: "React.createElement",
    jsxFragment: "React.Fragment",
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
        ...(target.pluginIndex
            ? {
                  plugins: [pluginIndexPlugin(target.pluginIndex), vencordPlugin()],
                  alias: { ...API_ALIAS, "~renderer": join(ROOT, "packages", "renderer", "src", "runtime.ts") },
                  define: hostDefines(target.pluginIndex),
                  inject: [join(VENCORD_DIR, "shims", "react-inject.ts")],
              }
            : {}),
        ...(target.pluginHelpers ? { plugins: [pluginHelpersPlugin()] } : {}),
        ...(target.classicJsx ? CLASSIC_JSX : {}),
    };
}

/**
 * Loads every plugin definition, bundled for Node, in a simulated page (Vencord's modules touch
 * window and document while they load). No plugin is started. For the catalog and patch checks.
 */
/** Vencord's build flags for a host. */
export function hostDefines(host: Host): Record<string, string> {
    return host === "desktop"
        ? VENCORD_DEFINES
        : { ...VENCORD_DEFINES, IS_WEB: "true", IS_EXTENSION: "true", IS_DISCORD_DESKTOP: "false" };
}

export async function loadPlugins(
    host: Host = "desktop",
): Promise<{ name: string; description: string; authors: string[]; required: boolean; patches?: unknown[] }[]> {
    const result = await build({
        stdin: { contents: 'import plugins from "~plugins";\nexport default plugins;', resolveDir: ROOT, loader: "ts" },
        bundle: true,
        platform: "node",
        format: "esm",
        target: "es2022",
        write: false,
        // So a plugin that throws while loading is reported at its source file and line.
        sourcemap: "inline",
        logLevel: "warning",
        plugins: [pluginIndexPlugin(host), vencordPlugin()],
        alias: API_ALIAS,
        define: hostDefines(host),
        inject: [join(VENCORD_DIR, "shims", "react-inject.ts")],
        jsx: "transform",
        jsxFactory: "React.createElement",
        jsxFragment: "React.Fragment",
    });
    const code = result.outputFiles[0]?.text ?? "";
    // A real file (not a data: URL), so stack traces point at it and its source map.
    const file = join(mkdtempSync(join(tmpdir(), "vantacord-catalog-")), "plugins.mjs");
    writeFileSync(file, code);
    // happy-dom is the renderer package's test dependency; resolve it from there.
    const happyDom = createRequire(join(ROOT, "packages", "renderer", "package.json")).resolve("happy-dom");
    const { Window } = (await import(pathToFileURL(happyDom).href)) as {
        Window: new (options: { url: string }) => {
            document: unknown;
            navigator: unknown;
            location: unknown;
            happyDOM: { close(): Promise<void> };
        };
    };
    const page = new Window({ url: "https://discord.com/app" });
    const globals = { window: page, document: page.document, navigator: page.navigator, location: page.location };
    const saved = Object.fromEntries(
        Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]),
    );
    for (const [key, value] of Object.entries(globals))
        Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
    try {
        const mod = (await import(pathToFileURL(file).href)) as {
            default: Awaited<ReturnType<typeof loadPlugins>>;
        };
        return mod.default;
    } finally {
        for (const [key, descriptor] of Object.entries(saved)) {
            if (descriptor) Object.defineProperty(globalThis, key, descriptor);
            else Reflect.deleteProperty(globalThis, key);
        }
        await page.happyDOM.close();
        rmSync(dirname(file), { recursive: true, force: true });
    }
}

/** Writes dist/runtime/plugins.json, the catalog the injector shows. */
export async function writePluginCatalog(): Promise<void> {
    const catalog = (await loadPlugins()).map(p => ({
        name: p.name,
        description: p.description,
        authors: p.authors,
        required: p.required,
    }));
    const file = join(ROOT, "dist", "runtime", "plugins.json");
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(catalog, null, 4) + "\n");
}

const BROWSERS = {
    chrome: { minimum_chrome_version: "111" },
    firefox: {
        browser_specific_settings: { gecko: { id: "vantacord-web@vantacord.local", strict_min_version: "128.0" } },
    },
};

/**
 * Writes the unpacked extensions, dist/web/chrome and dist/web/firefox: the page script, its source
 * map, the license and a manifest with the project's version. No background script, no permissions.
 */
export function writeExtensions(): void {
    const template = JSON.parse(
        readFileSync(join(ROOT, "packages", "web", "src", "extension", "manifest.json"), "utf8"),
    ) as Record<string, unknown>;
    const version = readRootPackage().version;
    for (const [browser, extra] of Object.entries(BROWSERS)) {
        const dir = join(ROOT, "dist", "web", browser);
        mkdirSync(dir, { recursive: true });
        for (const file of ["vantacord.js", "vantacord.js.map", "vantacord.js.LEGAL.txt"])
            if (existsSync(join(ROOT, "dist", "web", file)))
                copyFileSync(join(ROOT, "dist", "web", file), join(dir, file));
        copyFileSync(join(ROOT, "LICENSE"), join(dir, "LICENSE"));
        const manifest = { ...template, version, ...extra };
        writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest, null, 4) + "\n");
    }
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
    for (const dir of [
        ...PACKAGE_DIRS.map(p => join(ROOT, p, "dist")),
        join(ROOT, "dist", "runtime"),
        join(ROOT, "dist", "web"),
    ]) {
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
    await writePluginCatalog();
    log.info("Wrote the plugin catalog");
    writeExtensions();
    log.info("Wrote the browser extensions to dist/web");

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
