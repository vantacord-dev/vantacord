// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync } from "node:fs";

import type { Session, WebContents } from "electron";

import type { Logger } from "@vantacord/shared";

/** Discord origins whose pages get the Vantacord bridge. Everything else is left alone. */
export const DISCORD_ORIGINS = ["https://discord.com", "https://ptb.discord.com", "https://canary.discord.com"];

export function isDiscordUrl(url: string): boolean {
    try {
        return DISCORD_ORIGINS.includes(new URL(url).origin);
    } catch {
        return false;
    }
}

export const PRELOAD_ID = "vantacord-preload";

/**
 * Adds the Vantacord preload to a session with Electron's supported API. It runs before each
 * page's own preload and leaves Discord's window options untouched: Discord's preload, sandbox and
 * context isolation stay exactly as Discord set them. The preload itself only acts on Discord's
 * own origins (see packages/preload).
 */
export function registerPreload(session: Pick<Session, "registerPreloadScript">, preloadFile: string): void {
    if (!existsSync(preloadFile)) throw new Error(`Preload ${preloadFile} is missing`);
    session.registerPreloadScript({ id: PRELOAD_ID, type: "frame", filePath: preloadFile });
}

/**
 * Registers the preload in every session Discord creates, including the default one.
 * FRAGILE: assumes Discord's app windows load from a session created after this runs (true while
 * Vantacord starts before app "ready").
 */
export function preloadEverySession(
    app: { on(event: "session-created", listener: (session: Session) => void): unknown },
    preloadFile: string,
    log: Logger,
): void {
    const done = new WeakSet<object>();
    app.on("session-created", session => {
        if (done.has(session)) return;
        done.add(session);
        try {
            registerPreload(session, preloadFile);
            log.info("Preload registered for a session");
        } catch (error) {
            log.error("Could not register the preload", error);
        }
    });
}

/** Logs crashes and preload failures of Discord's pages, without changing how they behave. */
export function watchDiscordPages(
    app: { on(event: "web-contents-created", listener: (event: unknown, contents: WebContents) => void): unknown },
    log: Logger,
): void {
    app.on("web-contents-created", (_event, contents) => {
        contents.on("render-process-gone", (_e, details) => {
            if (isDiscordUrl(contents.getURL()))
                log.error(`Discord's page process exited: ${details.reason} (code ${details.exitCode})`);
        });
        contents.on("preload-error", (_e, preloadPath, error) => log.error(`Preload ${preloadPath} failed`, error));
    });
}

/**
 * Runs `callback` with global[key] as soon as Discord assigns it.
 * FRAGILE: Discord's desktop core assigns `global.appSettings`.
 */
export function onceGlobalDefined<T>(key: string, callback: (value: T) => void): void {
    const target = globalThis as Record<string, unknown>;
    if (target[key] !== undefined) {
        callback(target[key] as T);
        return;
    }
    Object.defineProperty(target, key, {
        configurable: true,
        enumerable: true,
        set(value: T) {
            Object.defineProperty(target, key, { configurable: true, enumerable: true, writable: true, value });
            try {
                callback(value);
            } catch {
                // A failing hook must not break Discord's assignment.
            }
        },
        get() {
            return undefined;
        },
    });
}
