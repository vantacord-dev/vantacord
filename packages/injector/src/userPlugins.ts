// SPDX-License-Identifier: GPL-3.0-or-later

// PluginInstaller: puts a plugin the user picked into <repo>/userplugins, where the next build
// compiles it into the runtime. User plugins are untrusted (ASSUMPTIONS.md, rule 7): the user sees
// every file and the full source before anything is copied, user plugins cannot bring main-process
// helpers of their own, and nothing is downloaded or evaluated here. They run in Discord's page like
// every plugin, so they can call the built-in plugins' helpers; reading the source is the protection.

import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, extname, join, relative } from "node:path";

import type { PluginFile, PluginInspection } from "./api";

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx", ".js", ".jsx", ".css", ".json", ".md", ".txt", ".svg"]);
const MAX_FILES = 100;
const MAX_BYTES = 2 * 1024 * 1024;
const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Text patterns that deserve the user's attention, with what to tell them. */
const FLAGS: [RegExp, string][] = [
    [/\b(getToken|tokenStore|authorization)\b/i, "Mentions Discord tokens or authorization headers."],
    [/\blocalStorage\b|\bindexedDB\b|document\.cookie/, "Reads browser storage or cookies."],
    [/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon/, "Contacts servers on the internet."],
    [/\beval\s*\(|new Function\s*\(|import\s*\(\s*["'`]https?:/, "Runs code from text or from the internet."],
    [
        /\bDiscordNative\b|\bVencordNative\b|\bVantacordNative\b/,
        "Uses the desktop bridge: it can call any built-in plugin's helpers (saving files, downloads, saved messages).",
    ],
    [/child_process|\brequire\s*\(\s*["'](fs|net|os|electron)["']/, "Asks for Node.js or Electron modules."],
];

/** The pieces of a picked file or folder that would be installed. Refuses links, binaries and large plugins. */
export async function inspectPlugin(picked: string, userPluginsDir: string): Promise<PluginInspection> {
    const info = await lstat(picked);
    let id: string;
    let entries: { from: string; path: string }[];
    if (info.isFile()) {
        const ext = extname(picked);
        if (![".ts", ".tsx"].includes(ext)) throw new Error("Pick a .ts or .tsx plugin file, or a plugin folder.");
        id = basename(picked, ext);
        entries = [{ from: picked, path: `index${ext}` }];
    } else if (info.isDirectory()) {
        id = basename(picked);
        entries = await listFiles(picked);
        if (!entries.some(e => e.path === "index.ts" || e.path === "index.tsx"))
            throw new Error("A plugin folder needs an index.ts or index.tsx file.");
    } else {
        throw new Error("Pick a plugin file or folder.");
    }
    if (!ID.test(id)) throw new Error(`"${id}" cannot be a plugin folder name: use letters, digits, - and _.`);

    const files: PluginFile[] = [];
    let total = 0;
    for (const e of entries) {
        const source = await readFile(e.from, "utf8");
        total += Buffer.byteLength(source);
        if (total > MAX_BYTES) throw new Error("This plugin is larger than 2 MB, which is too large to review.");
        files.push({ path: e.path, size: Buffer.byteLength(source), source });
    }

    const warnings: string[] = [];
    if (files.some(f => /(^|\/)native\.ts$/.test(f.path)))
        warnings.push("Has a native.ts: user plugins never run in Discord's main process, so that part will not work.");
    for (const [pattern, message] of FLAGS) {
        const hits = files.filter(f => pattern.test(f.source)).map(f => f.path);
        if (hits.length) warnings.push(`${message} (${hits.join(", ")})`);
    }
    return { id, files, warnings, alreadyInstalled: (await listUserPlugins(userPluginsDir)).includes(id) };
}

async function listFiles(root: string): Promise<{ from: string; path: string }[]> {
    const out: { from: string; path: string }[] = [];
    const walk = async (dir: string): Promise<void> => {
        for (const d of await readdir(dir, { withFileTypes: true })) {
            const from = join(dir, d.name);
            const path = relative(root, from).replaceAll("\\", "/");
            if (d.name === "node_modules" || d.name === ".git")
                throw new Error(`Remove ${path} first: it is not part of a plugin's source.`);
            if (d.isSymbolicLink()) throw new Error(`${path} is a link, which plugins cannot contain.`);
            if (d.isDirectory()) await walk(from);
            else if (d.isFile()) {
                if (!SOURCE_EXTENSIONS.has(extname(d.name).toLowerCase()))
                    throw new Error(`${path} is not a source file (${[...SOURCE_EXTENSIONS].join(" ")}).`);
                out.push({ from, path });
                if (out.length > MAX_FILES) throw new Error(`This plugin has more than ${MAX_FILES} files.`);
            }
        }
    };
    await walk(root);
    return out.sort((a, b) => a.path.localeCompare(b.path));
}

export async function listUserPlugins(userPluginsDir: string): Promise<string[]> {
    const entries = await readdir(userPluginsDir, { withFileTypes: true }).catch(() => []);
    return entries
        .filter(d => d.isDirectory() && ID.test(d.name))
        .map(d => d.name)
        .sort();
}

/** Copies exactly the reviewed files (their reviewed text, not whatever is on disk now). */
export async function installPlugin(inspection: PluginInspection, userPluginsDir: string): Promise<void> {
    const target = join(userPluginsDir, inspection.id);
    const staging = join(userPluginsDir, `.installing-${inspection.id}`);
    await rm(staging, { recursive: true, force: true });
    for (const f of inspection.files) {
        const file = join(staging, ...f.path.split("/"));
        await mkdir(join(file, ".."), { recursive: true });
        await writeFile(file, f.source);
    }
    await rm(target, { recursive: true, force: true });
    await rename(staging, target);
}

export async function uninstallPlugin(id: unknown, userPluginsDir: string): Promise<void> {
    if (typeof id !== "string" || !(await listUserPlugins(userPluginsDir)).includes(id))
        throw new Error("That user plugin is not installed.");
    await rm(join(userPluginsDir, id), { recursive: true, force: true });
}
