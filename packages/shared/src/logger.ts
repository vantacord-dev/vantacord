// SPDX-License-Identifier: GPL-3.0-or-later

import { APP_NAME, LOG_LEVELS } from "./constants";
import type { LogLevel } from "./types";

export interface LogEntry {
    /** Milliseconds since the Unix epoch. */
    time: number;
    level: LogLevel;
    /** Dot-separated scope, e.g. "Plugins.MessageLogger". */
    scope: string;
    message: string;
    /** Extra values passed to the log call, already redacted. */
    data: unknown[];
}

export type LogSink = (entry: LogEntry) => void;

export interface LoggerOptions {
    /** Entries below this level are dropped. Defaults to "info". */
    level?: LogLevel;
    /** Destinations for entries. Defaults to the console sink. */
    sinks?: LogSink[];
}

const LEVEL_RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

const REDACTED = "[REDACTED]";

// Credentials must never reach a log file or the logs UI, even when a plugin logs a raw
// request or error. Order matters: specific key formats before the generic bearer rule.
const SECRET_PATTERNS: RegExp[] = [
    /mfa\.[\w-]{84}/g, // legacy Discord MFA token
    /\b[\w-]{24,28}\.[\w-]{6,7}\.[\w-]{27,40}\b/g, // Discord user/bot token
    /\bsk-ant-[\w-]{20,}/g, // Anthropic API key
    /\bsk-[\w-]{20,}/g, // OpenAI-style API key
    /\b(Bearer|Bot)\s+[\w\-.~+/]{16,}=*/gi, // Authorization header values
    /\bDeepL-Auth-Key\s+[\w-]+(:fx)?/gi, // DeepL Authorization header
];

/** Replaces anything that looks like a token or API key with "[REDACTED]". */
export function redact(text: string): string {
    let out = text;
    for (const pattern of SECRET_PATTERNS) {
        out = out.replace(pattern, match => {
            const scheme = /^(Bearer|Bot|DeepL-Auth-Key)\s+/i.exec(match);
            return scheme ? `${scheme[0]}${REDACTED}` : REDACTED;
        });
    }
    return out;
}

// Substring match on purpose: catches accessToken, x-api-key, set-cookie and similar.
const SENSITIVE_KEY = /token|authorization|password|passwd|secret|api[-_]?key|cookie/i;
const MAX_DEPTH = 6;

/**
 * Deep-copies a value with every string redacted and sensitive-looking keys masked.
 * Only true cycles (an object containing itself) become "[Circular]"; shared references are copied.
 */
export function redactValue(value: unknown, depth = 0, ancestors: WeakSet<object> = new WeakSet()): unknown {
    if (typeof value === "string") return redact(value);
    if (value === null || typeof value !== "object") return value;
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? "Invalid Date" : value.toISOString();
    if (value instanceof Error) {
        return {
            name: value.name,
            message: redact(value.message),
            stack: value.stack === undefined ? undefined : redact(value.stack),
        };
    }
    if (ancestors.has(value)) return "[Circular]";
    if (depth >= MAX_DEPTH) return "[Truncated]";

    ancestors.add(value);
    try {
        if (Array.isArray(value)) return value.map(item => redactValue(item, depth + 1, ancestors));
        const out: Record<string, unknown> = {};
        for (const [key, item] of Object.entries(value)) {
            out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redactValue(item, depth + 1, ancestors);
        }
        return out;
    } finally {
        ancestors.delete(value);
    }
}

export const consoleSink: LogSink = entry => {
    const prefix = `[${APP_NAME}] [${entry.scope}]`;
    console[entry.level](prefix, entry.message, ...entry.data);
};

export interface MemorySink {
    sink: LogSink;
    /** Oldest first. */
    entries(): LogEntry[];
    clear(): void;
}

/** Keeps the most recent `capacity` entries in memory, for the logs view and crash reports. */
export function createMemorySink(capacity = 1000): MemorySink {
    if (!Number.isInteger(capacity) || capacity < 1) throw new RangeError("capacity must be a positive integer");
    const buffer: LogEntry[] = [];
    return {
        sink: entry => {
            buffer.push(entry);
            if (buffer.length > capacity) buffer.splice(0, buffer.length - capacity);
        },
        entries: () => buffer.slice(),
        clear: () => {
            buffer.length = 0;
        },
    };
}

interface SharedState {
    level: LogLevel;
    sinks: LogSink[];
}

// child() hands its state to the new Logger through this map, keyed by the options object it
// passes, so the shared state never appears in the public constructor signature.
const inheritedState = new WeakMap<LoggerOptions, SharedState>();

/**
 * Scoped logger. Children created with `child()` share the parent's level and sinks, so
 * changing either on the root affects the whole tree.
 */
export class Logger {
    readonly scope: string;
    readonly #state: SharedState;

    constructor(scope: string, options: LoggerOptions = {}) {
        this.scope = scope;
        this.#state = inheritedState.get(options) ?? {
            level: options.level ?? "info",
            sinks: options.sinks ? [...options.sinks] : [consoleSink],
        };
    }

    get level(): LogLevel {
        return this.#state.level;
    }

    setLevel(level: LogLevel): void {
        if (!LOG_LEVELS.includes(level)) throw new TypeError(`Unknown log level: ${String(level)}`);
        this.#state.level = level;
    }

    /** Adds a sink to this logger's tree and returns a function that removes it. */
    addSink(sink: LogSink): () => void {
        this.#state.sinks.push(sink);
        return () => {
            const index = this.#state.sinks.indexOf(sink);
            if (index !== -1) this.#state.sinks.splice(index, 1);
        };
    }

    child(scope: string): Logger {
        const options: LoggerOptions = {};
        inheritedState.set(options, this.#state);
        return new Logger(`${this.scope}.${scope}`, options);
    }

    debug(message: string, ...data: unknown[]): void {
        this.#log("debug", message, data);
    }

    info(message: string, ...data: unknown[]): void {
        this.#log("info", message, data);
    }

    warn(message: string, ...data: unknown[]): void {
        this.#log("warn", message, data);
    }

    error(message: string, ...data: unknown[]): void {
        this.#log("error", message, data);
    }

    #log(level: LogLevel, message: string, data: unknown[]): void {
        const state = this.#state;
        if (LEVEL_RANK[level] < LEVEL_RANK[state.level]) return;
        const entry: LogEntry = {
            time: Date.now(),
            level,
            scope: this.scope,
            message: redact(message),
            data: data.map(item => redactValue(item)),
        };
        for (const sink of [...state.sinks]) {
            try {
                sink(entry);
            } catch {
                // A failing sink (closed file, detached console) must never break the caller.
            }
        }
    }
}

/** Root logger for code that has no more specific scope. */
export const logger = new Logger(APP_NAME);
