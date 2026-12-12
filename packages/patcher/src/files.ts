// SPDX-License-Identifier: GPL-3.0-or-later

import { randomBytes } from "node:crypto";
import {
    appendFileSync,
    closeSync,
    fsyncSync,
    mkdirSync,
    openSync,
    renameSync,
    rmSync,
    statSync,
    writeSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";

import type { LogEntry, LogSink } from "@vantacord/shared";

/** Writes via a synced temporary sibling, then renames it over the target. */
export function writeFileAtomicSync(path: string, data: string): void {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = join(dirname(path), `.${basename(path)}.${process.pid}-${randomBytes(4).toString("hex")}.tmp`);
    const fd = openSync(tmp, "w");
    try {
        writeSync(fd, data);
        fsyncSync(fd);
    } finally {
        closeSync(fd);
    }
    try {
        renameSync(tmp, path);
    } catch (error) {
        rmSync(tmp, { force: true });
        throw error;
    }
}

const MAX_LOG_BYTES = 5 * 1024 * 1024;

function format(entry: LogEntry): string {
    const data = entry.data.length
        ? " " + entry.data.map(d => (typeof d === "string" ? d : JSON.stringify(d))).join(" ")
        : "";
    return `${new Date(entry.time).toISOString()} ${entry.level.toUpperCase().padEnd(5)} [${entry.scope}] ${entry.message}${data}`;
}

/** Appends already-redacted entries to `file`, keeping one rotated copy of the previous 5 MiB. */
export function createFileSink(file: string): LogSink {
    let ready = false;
    return entry => {
        if (!ready) {
            mkdirSync(dirname(file), { recursive: true });
            ready = true;
        }
        try {
            if (statSync(file).size > MAX_LOG_BYTES) {
                const rotated = file.replace(/\.log$/, ".1.log");
                rmSync(rotated, { force: true });
                renameSync(file, rotated);
            }
        } catch {
            // No log file yet.
        }
        appendFileSync(file, format(entry) + "\n");
    };
}
