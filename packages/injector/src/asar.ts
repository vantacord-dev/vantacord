// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";

import * as asar from "@electron/asar";

import { LOADER_MARKER } from "./loader";
import { moveFile, tempSibling } from "./fsutil";

export class ArchiveError extends Error {
    constructor(
        readonly archive: string,
        message: string,
    ) {
        super(`${archive}: ${message}`);
        this.name = "ArchiveError";
    }
}

export type ArchiveKind = "discord" | "vantacord-loader" | "foreign-loader" | "unknown";

export interface ArchiveInfo {
    path: string;
    size: number;
    fileCount: number;
    /** Every file path inside the archive, with forward slashes. */
    files: string[];
    packageJson: Record<string, unknown> | null;
    kind: ArchiveKind;
}

interface HeaderNode {
    files?: Record<string, HeaderNode>;
    offset?: string;
    size?: number;
    unpacked?: boolean;
    link?: string;
}

const MAX_ENTRIES = 200_000;
const MAX_DEPTH = 64;

function isSafeName(name: string): boolean {
    return name !== "" && name !== "." && name !== ".." && !/[\\/\0]/.test(name);
}

/**
 * Walks a parsed header and checks it is safe to read or extract: entry names cannot escape
 * the archive, file ranges stay inside the data section, and the tree has sane limits.
 */
function validateHeader(archive: string, root: HeaderNode, dataSize: number): string[] {
    const files: string[] = [];
    let entries = 0;

    const walk = (node: HeaderNode, prefix: string, depth: number) => {
        if (depth > MAX_DEPTH) throw new ArchiveError(archive, "directory nesting is too deep");
        if (!node.files || typeof node.files !== "object")
            throw new ArchiveError(archive, `bad directory at ${prefix || "/"}`);
        for (const [name, child] of Object.entries(node.files)) {
            if (++entries > MAX_ENTRIES) throw new ArchiveError(archive, "too many entries");
            if (!isSafeName(name)) throw new ArchiveError(archive, `unsafe entry name ${JSON.stringify(name)}`);
            const path = prefix ? `${prefix}/${name}` : name;
            if (child.files) {
                walk(child, path, depth + 1);
            } else if (typeof child.link === "string") {
                const target = child.link.replace(/\\/g, "/");
                if (target.startsWith("/") || /^[a-zA-Z]:/.test(target) || target.split("/").includes(".."))
                    throw new ArchiveError(archive, `link ${path} points outside the archive`);
            } else {
                if (typeof child.size !== "number" || !Number.isSafeInteger(child.size) || child.size < 0)
                    throw new ArchiveError(archive, `bad size for ${path}`);
                if (!child.unpacked) {
                    const offset = Number(child.offset);
                    if (!Number.isSafeInteger(offset) || offset < 0 || offset + child.size > dataSize)
                        throw new ArchiveError(archive, `${path} lies outside the archive data`);
                }
                files.push(path);
            }
        }
    };

    walk(root, "", 0);
    return files;
}

function classify(files: string[], packageJson: Record<string, unknown> | null): ArchiveKind {
    if (!packageJson) return "unknown";
    if (packageJson[LOADER_MARKER] && typeof packageJson[LOADER_MARKER] === "object") return "vantacord-loader";
    const main = typeof packageJson["main"] === "string" ? packageJson["main"].replace(/^\.\//, "") : null;
    if (!main || !files.includes(main)) return "unknown";
    // Client-mod loaders are a package.json plus one small script that requires the mod.
    if (files.length <= 3 && files.every(f => /^(index\.js|package\.json|[\w.-]+\.js)$/.test(f)))
        return "foreign-loader";
    return "discord";
}

/**
 * Reads and validates an archive. Throws ArchiveError if it is missing, truncated, malformed or
 * unsafe. The library caches headers per path, so the cache is cleared first to see the file as it
 * is on disk now.
 */
export async function readArchive(path: string): Promise<ArchiveInfo> {
    let size: number;
    try {
        size = (await stat(path)).size;
    } catch {
        throw new ArchiveError(path, "file not found");
    }
    if (size < 16) throw new ArchiveError(path, "file is too small to be an archive");

    asar.uncache(path);
    let header: asar.DirectoryRecord;
    let headerSize: number;
    try {
        ({ header, headerSize } = asar.getRawHeader(path));
    } catch (error) {
        throw new ArchiveError(path, `unreadable header (${error instanceof Error ? error.message : String(error)})`);
    }
    const dataSize = size - 8 - headerSize;
    if (dataSize < 0) throw new ArchiveError(path, "header is larger than the file");
    const files = validateHeader(path, header as HeaderNode, dataSize);

    let packageJson: Record<string, unknown> | null = null;
    if (files.includes("package.json")) {
        try {
            const parsed: unknown = JSON.parse(asar.extractFile(path, "package.json").toString("utf8"));
            if (parsed && typeof parsed === "object" && !Array.isArray(parsed))
                packageJson = parsed as Record<string, unknown>;
        } catch {
            packageJson = null;
        }
    }
    return { path, size, fileCount: files.length, files, packageJson, kind: classify(files, packageJson) };
}

/** Reads one text file from a validated archive. */
export async function readArchiveText(path: string, inner: string): Promise<string> {
    const info = await readArchive(path);
    if (!info.files.includes(inner)) throw new ArchiveError(path, `${inner} not found`);
    return asar.extractFile(path, inner).toString("utf8");
}

/** Builds an archive from in-memory files, validates the result, then moves it into place atomically. */
export async function writeArchive(dest: string, files: Record<string, string>): Promise<void> {
    const staging = await mkdtemp(join(tmpdir(), "vantacord-asar-"));
    const built = tempSibling(dest);
    try {
        for (const [name, content] of Object.entries(files)) {
            if (!isSafeName(name)) throw new Error(`Unsafe archive entry name: ${name}`);
            await writeFile(join(staging, name), content, "utf8");
        }
        await asar.createPackage(staging, built);
        const check = await readArchive(built);
        const expected = Object.keys(files).sort();
        if (JSON.stringify([...check.files].sort()) !== JSON.stringify(expected))
            throw new ArchiveError(built, "written archive does not contain the expected files");
        await moveFile(built, dest);
        asar.uncache(dest);
    } finally {
        await rm(staging, { recursive: true, force: true });
        await rm(built, { force: true });
        asar.uncache(built);
    }
}

/** Extracts a validated archive into destDir, refusing any entry that would land outside it. */
export async function extractArchive(path: string, destDir: string): Promise<string[]> {
    const info = await readArchive(path);
    const root = resolve(destDir);
    for (const file of info.files) {
        const target = resolve(root, file);
        if (target !== root && !target.startsWith(root + sep))
            throw new ArchiveError(path, `${file} escapes ${destDir}`);
    }
    asar.extractAll(path, root);
    return info.files.map(file => join(root, file));
}
