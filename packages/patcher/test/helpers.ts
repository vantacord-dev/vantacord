// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { LogEntry } from "@vantacord/shared";
import { Logger } from "@vantacord/shared";

export function tempDir(): { dir: string; cleanup: () => void } {
    const dir = mkdtempSync(join(tmpdir(), "vantacord-patcher-"));
    return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export function memoryLogger(): { log: Logger; entries: LogEntry[] } {
    const entries: LogEntry[] = [];
    return { log: new Logger("Test", { level: "debug", sinks: [entry => entries.push(entry)] }), entries };
}

/** Narrows away null and undefined, failing the test with a message instead. */
export function must<T>(value: T | null | undefined, what = "value"): T {
    if (value === null || value === undefined) throw new Error(`Expected ${what}`);
    return value;
}
