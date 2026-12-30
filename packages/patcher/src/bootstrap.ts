// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import type { CompatibilityLevel, ReleaseChannel } from "@vantacord/shared";
import { isReleaseChannel } from "@vantacord/shared";

import { writeFileAtomicSync } from "./files";

export interface BootContext {
    /** resources/ of the running Discord version. */
    resourcesDir: string;
    /** resources/_app.asar: Discord's original archive. */
    originalAsar: string;
    /** Absolute path of Discord's original main script inside _app.asar. */
    originalMain: string;
    discord: { channel: ReleaseChannel | null; version: string | null };
}

/**
 * Locates Discord's original archive from the loader's own location (resources/app.asar/index.js).
 * Throws when it is missing; the loader then starts Discord itself, unmodified.
 * Reads inside _app.asar rely on Electron's archive-aware fs.
 */
export function resolveBootContext(loaderFile: string): BootContext {
    const resourcesDir = join(dirname(loaderFile), "..");
    const originalAsar = join(resourcesDir, "_app.asar");
    const pkg = JSON.parse(readFileSync(join(originalAsar, "package.json"), "utf8")) as { main?: unknown };
    if (typeof pkg.main !== "string") throw new Error("Discord's package.json has no main entry");

    let discord: BootContext["discord"] = { channel: null, version: null };
    try {
        const info = JSON.parse(readFileSync(join(resourcesDir, "build_info.json"), "utf8")) as Record<string, unknown>;
        discord = {
            channel: isReleaseChannel(info["releaseChannel"]) ? info["releaseChannel"] : null,
            version: typeof info["version"] === "string" ? info["version"] : null,
        };
    } catch {
        // Linux distribution packages may ship without build_info.json.
    }
    return { resourcesDir, originalAsar, originalMain: join(originalAsar, pkg.main), discord };
}

/** Electron majors Vantacord was run against inside Discord. Others are allowed but reported as untested. */
export const TESTED_ELECTRON_MAJORS = [44];
/** Below this, contextBridge and preload behavior differ from what the bridge relies on. */
export const MIN_ELECTRON_MAJOR = 30;

export function checkCompatibility(electronVersion: string | undefined): {
    level: CompatibilityLevel;
    reasons: string[];
} {
    const major = Number((electronVersion ?? "").split(".")[0]);
    if (!Number.isInteger(major) || major <= 0)
        return { level: "unsupported", reasons: ["Not running inside Electron"] };
    if (major < MIN_ELECTRON_MAJOR)
        return { level: "unsupported", reasons: [`Electron ${electronVersion} is older than ${MIN_ELECTRON_MAJOR}`] };
    if (!TESTED_ELECTRON_MAJORS.includes(major))
        return { level: "untested", reasons: [`Electron ${electronVersion} has not been tested with Vantacord`] };
    return { level: "supported", reasons: [] };
}

export interface BootState {
    /** Starts in a row that never reached a loaded Discord window. */
    pending: number;
}

/** Starts that may fail in a row before Vantacord skips its own setup once. */
export const CRASH_LOOP_THRESHOLD = 3;

/**
 * Crash-loop guard. Each start counts as pending until Discord's window loads and stays up; after
 * CRASH_LOOP_THRESHOLD pending starts in a row, this start runs Discord without Vantacord and the
 * count resets, so the next start tries again.
 */
export function decideBoot(state: BootState): { safeMode: boolean; next: BootState } {
    if (state.pending >= CRASH_LOOP_THRESHOLD) return { safeMode: true, next: { pending: 0 } };
    return { safeMode: false, next: { pending: state.pending + 1 } };
}

/** Renderer exits that are not a crash: a normal close, a kill from outside, the OS reclaiming memory. */
const NOT_A_CRASH = new Set(["clean-exit", "killed", "memory-eviction"]);

/** The part of a WebContents the start-health watch needs. */
export interface WatchedPage {
    isDestroyed(): boolean;
    once(event: "render-process-gone", listener: (event: unknown, details: { reason: string }) => void): unknown;
    once(event: "destroyed", listener: () => void): unknown;
}

/**
 * Called when Discord's page loads with Vantacord. A loaded page takes back this start's pending
 * count, so a program that force-closes a freshly started Discord (a security tool relaunching it)
 * never trips the guard; a renderer crash before healthyMs counts again, and staying up resets it.
 */
export function watchStartHealth(
    page: WatchedPage,
    file: string,
    next: BootState,
    healthyMs: number,
    onHealthy?: () => void,
): void {
    writeBootState(file, { pending: Math.max(0, next.pending - 1) });
    const timer = setTimeout(() => {
        if (page.isDestroyed()) return;
        writeBootState(file, { pending: 0 });
        onHealthy?.();
    }, healthyMs);
    page.once("render-process-gone", (_event, details) => {
        if (NOT_A_CRASH.has(details.reason)) return;
        clearTimeout(timer);
        writeBootState(file, next);
    });
    page.once("destroyed", () => clearTimeout(timer));
}

export function readBootState(file: string): BootState {
    try {
        const raw = JSON.parse(readFileSync(file, "utf8")) as { pending?: unknown };
        if (typeof raw.pending === "number" && Number.isInteger(raw.pending) && raw.pending >= 0)
            return { pending: raw.pending };
    } catch {
        // Missing or damaged: treat as a clean history.
    }
    return { pending: 0 };
}

export function writeBootState(file: string, state: BootState): void {
    writeFileAtomicSync(file, JSON.stringify(state) + "\n");
}

declare global {
    var __vantacordDiscordStarted: boolean | undefined;
}

/**
 * Hands over to Discord the way Electron would have started it: point require.main and the app
 * path at the original archive, then run its main script. From here on, errors are Discord's,
 * and the loader must not start Discord a second time (it checks __vantacordDiscordStarted).
 */
export function startDiscord(ctx: BootContext, app: { setAppPath(path: string): void }, main: NodeJS.Module): void {
    if (!existsSync(ctx.originalAsar)) throw new Error(`${ctx.originalAsar} is missing`);
    main.filename = ctx.originalMain;
    app.setAppPath(ctx.originalAsar);
    globalThis.__vantacordDiscordStarted = true;
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- Discord's script is CommonJS, found at run time
    require(ctx.originalMain);
}
