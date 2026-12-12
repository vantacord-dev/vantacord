// SPDX-License-Identifier: GPL-3.0-or-later

export interface RawFileOps {
    openSync(path: string, flags: string): number;
    readSync(fd: number, buffer: Buffer, offset: number, length: number, position: number): number;
    closeSync(fd: number): void;
    fstatSync(fd: number): { size: number };
}

const MAX_HEADER = 16 * 1024 * 1024;
const MAX_PACKAGE_JSON = 1024 * 1024;

function readExact(fs: RawFileOps, fd: number, length: number, position: number): Buffer {
    const buffer = Buffer.alloc(length);
    if (fs.readSync(fd, buffer, 0, length, position) !== length) throw new Error("archive is truncated");
    return buffer;
}

/**
 * Reads package.json straight from an archive's bytes. Electron's archive-aware fs caches headers
 * per path, so after an archive is replaced it can return the old contents; this never does.
 * Returns null for anything that is not a readable archive with a package.json.
 */
export function readArchivePackageJson(file: string, fs: RawFileOps): Record<string, unknown> | null {
    let fd: number | null = null;
    try {
        fd = fs.openSync(file, "r");
        const size = fs.fstatSync(fd).size;
        const sizePickle = readExact(fs, fd, 8, 0);
        const headerSize = sizePickle.readUInt32LE(4);
        if (headerSize < 8 || headerSize > MAX_HEADER || 8 + headerSize > size) return null;
        const headerPickle = readExact(fs, fd, headerSize, 8);
        const length = headerPickle.readUInt32LE(4);
        if (8 + length > headerSize) return null;
        const header = JSON.parse(headerPickle.toString("utf8", 8, 8 + length)) as {
            files?: Record<string, { offset?: unknown; size?: unknown; unpacked?: unknown }>;
        };
        const entry = header.files?.["package.json"];
        const offset = Number(entry?.offset);
        const entrySize = Number(entry?.size);
        if (!entry || entry.unpacked || !Number.isSafeInteger(offset) || !Number.isSafeInteger(entrySize)) return null;
        if (offset < 0 || entrySize < 0 || entrySize > MAX_PACKAGE_JSON) return null;
        const start = 8 + headerSize + offset;
        if (start + entrySize > size) return null;
        const parsed: unknown = JSON.parse(readExact(fs, fd, entrySize, start).toString("utf8"));
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : null;
    } catch {
        return null;
    } finally {
        if (fd !== null) fs.closeSync(fd);
    }
}
