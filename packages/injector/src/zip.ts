// SPDX-License-Identifier: GPL-3.0-or-later

// Minimal ZIP writer and reader (PKWARE APPNOTE 6.3.10): stored and deflated entries, no ZIP64,
// no encryption. The writer produces release archives; the reader unpacks a release's runtime
// archive for an update and refuses anything that could write outside its target folder.

import { closeSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { deflateRawSync, inflateRawSync } from "node:zlib";

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL = 0x06054b50;
const UTF8_FLAG = 0x0800;
const STORED = 0;
const DEFLATED = 8;
/** 1980-01-01 00:00, so archives of the same files are byte-identical. */
const DOS_DATE = (1 << 5) | 1;
const MAX_ENTRY = 0xffffffff;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});

export function crc32(data: Uint8Array): number {
    let crc = 0xffffffff;
    for (const byte of data) crc = (CRC_TABLE[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipInput {
    /** Path inside the archive, with forward slashes. */
    name: string;
    /** File on disk to read. */
    file: string;
}

/** Writes a ZIP archive of the given files. Executable bits are kept for Unix tools. */
export function writeZip(target: string, inputs: ZipInput[]): void {
    mkdirSync(dirname(target), { recursive: true });
    const fd = openSync(target, "w");
    const central: Buffer[] = [];
    let offset = 0;
    const write = (buffer: Buffer) => {
        writeSync(fd, buffer);
        offset += buffer.length;
    };
    try {
        for (const input of inputs) {
            const name = Buffer.from(input.name, "utf8");
            if (!isSafeEntryName(input.name)) throw new Error(`Unsafe archive path: ${input.name}`);
            const data = readFileSync(input.file);
            const mode = statSync(input.file).mode & 0o777;
            const deflated = deflateRawSync(data, { level: 9 });
            const useDeflate = deflated.length < data.length;
            const body = useDeflate ? deflated : data;
            if (data.length >= MAX_ENTRY || offset >= MAX_ENTRY) throw new Error("Archive too large (no ZIP64)");
            const crc = crc32(data);
            const method = useDeflate ? DEFLATED : STORED;

            const local = Buffer.alloc(30);
            local.writeUInt32LE(LOCAL_HEADER, 0);
            local.writeUInt16LE(20, 4);
            local.writeUInt16LE(UTF8_FLAG, 6);
            local.writeUInt16LE(method, 8);
            local.writeUInt16LE(0, 10);
            local.writeUInt16LE(DOS_DATE, 12);
            local.writeUInt32LE(crc, 14);
            local.writeUInt32LE(body.length, 18);
            local.writeUInt32LE(data.length, 22);
            local.writeUInt16LE(name.length, 26);
            local.writeUInt16LE(0, 28);

            const header = Buffer.alloc(46);
            header.writeUInt32LE(CENTRAL_HEADER, 0);
            header.writeUInt16LE((3 << 8) | 20, 4); // made by Unix, so the mode below is read
            header.writeUInt16LE(20, 6);
            header.writeUInt16LE(UTF8_FLAG, 8);
            header.writeUInt16LE(method, 10);
            header.writeUInt16LE(0, 12);
            header.writeUInt16LE(DOS_DATE, 14);
            header.writeUInt32LE(crc, 16);
            header.writeUInt32LE(body.length, 20);
            header.writeUInt32LE(data.length, 24);
            header.writeUInt16LE(name.length, 28);
            header.writeUInt32LE(((0o100000 | mode) << 16) >>> 0, 38);
            header.writeUInt32LE(offset, 42);
            central.push(header, name);

            write(local);
            write(name);
            write(body);
        }
        const centralStart = offset;
        for (const part of central) write(part);
        const end = Buffer.alloc(22);
        end.writeUInt32LE(END_OF_CENTRAL, 0);
        end.writeUInt16LE(inputs.length, 8);
        end.writeUInt16LE(inputs.length, 10);
        end.writeUInt32LE(offset - centralStart, 12);
        end.writeUInt32LE(centralStart, 16);
        write(end);
    } finally {
        closeSync(fd);
    }
}

/** Relative, forward-slash, no `..`, no drive letters, no empty parts. */
export function isSafeEntryName(name: string): boolean {
    if (!name || name.length > 512 || name.includes("\\") || name.includes("\0")) return false;
    if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) return false;
    return name.split("/").every(part => part !== "" && part !== "." && part !== "..");
}

export interface ZipLimits {
    maxEntries: number;
    maxTotalBytes: number;
}

/** Unpacks an archive into an empty or new folder. Throws on anything unsafe, damaged or too large. */
export function extractZip(archive: string, targetDir: string, limits: ZipLimits): string[] {
    const zip = readFileSync(archive);
    const endAt = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
    if (endAt < 0 || endAt + 22 > zip.length) throw new Error("Not a ZIP archive");
    const count = zip.readUInt16LE(endAt + 10);
    let at = zip.readUInt32LE(endAt + 16);
    if (count > limits.maxEntries) throw new Error(`Archive has too many entries (${count})`);

    const root = resolve(targetDir);
    const names: string[] = [];
    let total = 0;
    for (let i = 0; i < count; i++) {
        if (at + 46 > zip.length || zip.readUInt32LE(at) !== CENTRAL_HEADER) throw new Error("Damaged archive");
        const flags = zip.readUInt16LE(at + 8);
        const method = zip.readUInt16LE(at + 10);
        const crc = zip.readUInt32LE(at + 16);
        const compressed = zip.readUInt32LE(at + 20);
        const size = zip.readUInt32LE(at + 24);
        const nameLength = zip.readUInt16LE(at + 28);
        const extraLength = zip.readUInt16LE(at + 30);
        const commentLength = zip.readUInt16LE(at + 32);
        const external = zip.readUInt32LE(at + 38);
        const localAt = zip.readUInt32LE(at + 42);
        const name = zip.toString("utf8", at + 46, at + 46 + nameLength);
        at += 46 + nameLength + extraLength + commentLength;

        if (flags & 0x1) throw new Error(`Encrypted entry: ${name}`);
        if (name.endsWith("/")) continue; // folders are created as needed
        if (!isSafeEntryName(name)) throw new Error(`Unsafe archive path: ${name}`);
        if (((external >>> 16) & 0o170000) === 0o120000) throw new Error(`Symbolic link in archive: ${name}`);
        total += size;
        if (total > limits.maxTotalBytes) throw new Error("Archive unpacks to more than the allowed size");

        if (localAt + 30 > zip.length || zip.readUInt32LE(localAt) !== LOCAL_HEADER) throw new Error("Damaged archive");
        const dataAt = localAt + 30 + zip.readUInt16LE(localAt + 26) + zip.readUInt16LE(localAt + 28);
        const body = zip.subarray(dataAt, dataAt + compressed);
        if (body.length !== compressed) throw new Error(`Truncated entry: ${name}`);
        let data: Buffer;
        if (method === STORED) data = body;
        else if (method === DEFLATED) data = inflateRawSync(body, { maxOutputLength: size });
        else throw new Error(`Unsupported compression in ${name}`);
        if (data.length !== size || crc32(data) !== crc) throw new Error(`Checksum mismatch: ${name}`);

        const out = resolve(root, ...name.split("/"));
        if (!out.startsWith(root + sep)) throw new Error(`Unsafe archive path: ${name}`);
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, data, { flag: "wx" }); // never overwrite: duplicate names are an error
        names.push(name);
    }
    return names;
}
