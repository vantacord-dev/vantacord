// SPDX-License-Identifier: GPL-3.0-or-later

import { spawn, spawnSync } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { Logger } from "../packages/shared/src/index";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export const log = new Logger("Scripts", { level: process.env["VANTACORD_DEBUG"] ? "debug" : "info" });

const IS_WINDOWS = process.platform === "win32";

export function readJson<T>(path: string): T {
    return JSON.parse(readFileSync(path, "utf8")) as T;
}

export interface RootPackageJson {
    name: string;
    version: string;
    license: string;
    packageManager?: string;
    engines?: { node?: string };
}

export function readRootPackage(): RootPackageJson {
    return readJson<RootPackageJson>(join(ROOT, "package.json"));
}

/** Converts an absolute path to a repository-relative path with forward slashes. */
export function toRepoPath(path: string): string {
    return relative(ROOT, path).split(sep).join("/");
}

export function sha256(data: Buffer | string): string {
    return createHash("sha256").update(data).digest("hex");
}

/** Recursively lists files under `dir`, sorted, skipping names matched by `exclude`. */
export function listFiles(dir: string, exclude: RegExp = /^$/): string[] {
    if (!existsSync(dir)) return [];
    const out: string[] = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (exclude.test(entry.name)) continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...listFiles(full, exclude));
        else if (entry.isFile()) out.push(full);
    }
    return out.sort();
}

function binPath(bin: string): string {
    const path = join(ROOT, "node_modules", ".bin", IS_WINDOWS ? `${bin}.cmd` : bin);
    if (!existsSync(path)) throw new Error(`"${bin}" is not installed. Run "pnpm install" first.`);
    return path;
}

function quote(arg: string): string {
    if (/["%^&|<>]/.test(arg)) throw new Error(`Refusing shell metacharacters in argument: ${arg}`);
    return /\s/.test(arg) ? `"${arg}"` : arg;
}

// .cmd shims can only be started through a shell on Windows, so the command line is built here
// as one string. Arguments come only from this repository's scripts, and quote() rejects any
// character cmd.exe would interpret.
function spawnArgs(bin: string, args: string[]): [string, string[], { shell: boolean }] {
    const path = binPath(bin);
    return IS_WINDOWS ? [[path, ...args].map(quote).join(" "), [], { shell: true }] : [path, args, { shell: false }];
}

/** Runs a dev-dependency binary to completion with inherited output. Returns true on exit code 0. */
export function runBin(bin: string, args: string[]): boolean {
    const [command, finalArgs, options] = spawnArgs(bin, args);
    log.debug(`$ ${bin} ${args.join(" ")}`);
    const result = spawnSync(command, finalArgs, { cwd: ROOT, stdio: "inherit", ...options });
    if (result.error) log.error(`Failed to start ${bin}`, result.error);
    return result.status === 0;
}

/** Starts a long-running dev-dependency binary (watch modes) with inherited output. */
export function startBin(bin: string, args: string[]): ChildProcess {
    const [command, finalArgs, options] = spawnArgs(bin, args);
    return spawn(command, finalArgs, { cwd: ROOT, stdio: "inherit", ...options });
}

/** True when the given module URL is the script Node was started with. */
export function isMain(moduleUrl: string): boolean {
    const entry = process.argv[1];
    return entry !== undefined && pathToFileURL(resolve(entry)).href === moduleUrl;
}
