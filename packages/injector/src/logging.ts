// SPDX-License-Identifier: GPL-3.0-or-later

import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

import type { LogEntry, LogSink } from "@vantacord/shared";

const MAX_LOG_BYTES = 5 * 1024 * 1024;

export function formatEntry(entry: LogEntry): string {
    const data = entry.data.length
        ? " " + entry.data.map(d => (typeof d === "string" ? d : JSON.stringify(d))).join(" ")
        : "";
    return `${new Date(entry.time).toISOString()} ${entry.level.toUpperCase().padEnd(5)} [${entry.scope}] ${entry.message}${data}`;
}

/**
 * Appends entries (already redacted by the Logger) to <logsDir>/injector.log, keeping one
 * rotated file of the previous 5 MiB.
 */
export function createFileSink(logsDir: string): LogSink {
    const file = join(logsDir, "injector.log");
    let ready = false;
    return entry => {
        if (!ready) {
            mkdirSync(logsDir, { recursive: true });
            ready = true;
        }
        try {
            if (statSync(file).size > MAX_LOG_BYTES) {
                rmSync(join(logsDir, "injector.1.log"), { force: true });
                renameSync(file, join(logsDir, "injector.1.log"));
            }
        } catch {
            // No log file yet.
        }
        appendFileSync(file, formatEntry(entry) + "\n");
    };
}
