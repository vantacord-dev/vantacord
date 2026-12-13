// SPDX-License-Identifier: GPL-3.0-or-later

import { INSTALL_STATUSES, LOG_LEVELS, RELEASE_CHANNELS } from "./constants";

export type ReleaseChannel = (typeof RELEASE_CHANNELS)[number];
export type InstallStatus = (typeof INSTALL_STATUSES)[number];
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Any value that survives JSON.stringify/JSON.parse unchanged. Settings are stored as JSON. */
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** Explicit success/failure value for operations that must not throw across boundaries (IPC, injector steps). */
export type Result<T, E = Error> = { ok: true; value: T } | { ok: false; error: E };

export const ok = <T>(value: T): Result<T, never> => ({ ok: true, value });
export const err = <E>(error: E): Result<never, E> => ({ ok: false, error });

export type BuildMode = "development" | "production";

export interface BuildFile {
    /** Path relative to the repository root, always with forward slashes. */
    path: string;
    sha256: string;
    size: number;
}

/** Written by scripts/build.ts next to the build output; used later for update staging and integrity checks. */
export interface BuildManifest {
    name: string;
    version: string;
    mode: BuildMode;
    builtAt: string;
    /** sha256 over the sorted "path:sha256" lines of every file, so it changes when any output changes. */
    buildHash: string;
    /** Built-in plugins left out of this build (plugin selection); absent when every plugin is included. */
    excludedPlugins?: string[];
    files: BuildFile[];
}

export function isReleaseChannel(value: unknown): value is ReleaseChannel {
    return typeof value === "string" && (RELEASE_CHANNELS as readonly string[]).includes(value);
}

export function isInstallStatus(value: unknown): value is InstallStatus {
    return typeof value === "string" && (INSTALL_STATUSES as readonly string[]).includes(value);
}

/**
 * Compares dotted numeric versions ("1.0.10" > "1.0.9"). Missing parts count as 0 and
 * non-numeric parts as -1, so malformed versions sort below valid ones. Negative when a < b.
 */
export function compareVersions(a: string, b: string): number {
    const parse = (v: string) => v.split(".").map(part => (/^\d+$/.test(part) ? Number(part) : -1));
    const pa = parse(a);
    const pb = parse(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (diff !== 0) return diff < 0 ? -1 : 1;
    }
    return 0;
}

export function isLogLevel(value: unknown): value is LogLevel {
    return typeof value === "string" && (LOG_LEVELS as readonly string[]).includes(value);
}
