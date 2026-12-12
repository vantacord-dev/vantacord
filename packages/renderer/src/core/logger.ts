// SPDX-License-Identifier: GPL-3.0-or-later

import type { JsonValue, LogSink } from "@vantacord/shared";
import { consoleSink, Logger } from "@vantacord/shared";

import { getNative } from "./native";

function toJson(value: unknown): JsonValue {
    if (value instanceof Error) return value.stack ?? `${value.name}: ${value.message}`;
    if (value === null || typeof value === "string" || typeof value === "boolean") return value;
    if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
    try {
        return JSON.parse(JSON.stringify(value)) as JsonValue;
    } catch {
        return String(value);
    }
}

/** Forwards entries to logs/vantacord.log through the bridge, when there is one. */
const nativeSink: LogSink = entry => {
    const native = getNative();
    if (!native || entry.level === "debug") return;
    try {
        native.log(entry.level, entry.scope, entry.message, ...entry.data.map(toJson));
    } catch {
        // Logging must never throw into the caller.
    }
};

export const logger = new Logger("Vantacord", { sinks: [consoleSink, nativeSink] });
