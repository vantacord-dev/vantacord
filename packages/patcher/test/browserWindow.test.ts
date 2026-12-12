// SPDX-License-Identifier: GPL-3.0-or-later

import { writeFileSync } from "node:fs";
import { EventEmitter } from "node:events";
import { join } from "node:path";

import type { PreloadScriptRegistration, Session } from "electron";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    isDiscordUrl,
    onceGlobalDefined,
    preloadEverySession,
    PRELOAD_ID,
    registerPreload,
} from "../src/browserWindow";
import { memoryLogger, tempDir } from "./helpers";

let dir: string;
let cleanup: () => void;
beforeEach(() => ({ dir, cleanup } = tempDir()));
afterEach(() => cleanup());

function fakeSession() {
    const registered: PreloadScriptRegistration[] = [];
    const session = {
        registerPreloadScript: (script: PreloadScriptRegistration) => {
            registered.push(script);
            return script.id ?? "";
        },
    };
    return { session: session as unknown as Session, registered };
}

describe("isDiscordUrl", () => {
    it("matches Discord's own origins exactly", () => {
        expect(isDiscordUrl("https://discord.com/app")).toBe(true);
        expect(isDiscordUrl("https://canary.discord.com/channels/@me")).toBe(true);
        expect(isDiscordUrl("https://discord.com.evil.example/")).toBe(false);
        expect(isDiscordUrl("https://evil.example/?https://discord.com")).toBe(false);
        expect(isDiscordUrl("http://discord.com/")).toBe(false);
        expect(isDiscordUrl("app:///splash/index.html")).toBe(false);
        expect(isDiscordUrl("nonsense")).toBe(false);
    });
});

describe("registerPreload", () => {
    it("registers a frame preload without other options", () => {
        const preload = join(dir, "preload.js");
        writeFileSync(preload, "");
        const { session, registered } = fakeSession();
        registerPreload(session, preload);
        expect(registered).toEqual([{ id: PRELOAD_ID, type: "frame", filePath: preload }]);
    });

    it("refuses a missing preload file", () => {
        const { session, registered } = fakeSession();
        expect(() => registerPreload(session, join(dir, "missing.js"))).toThrow(/missing/);
        expect(registered).toEqual([]);
    });

    it("covers every session once and logs failures", () => {
        const preload = join(dir, "preload.js");
        writeFileSync(preload, "");
        const app = new EventEmitter();
        const { log, entries } = memoryLogger();
        preloadEverySession(app as never, preload, log);
        const a = fakeSession();
        const b = fakeSession();
        app.emit("session-created", a.session);
        app.emit("session-created", a.session);
        app.emit("session-created", b.session);
        expect(a.registered).toHaveLength(1);
        expect(b.registered).toHaveLength(1);

        const broken = {
            registerPreloadScript: () => {
                throw new Error("nope");
            },
        };
        expect(() => app.emit("session-created", broken)).not.toThrow();
        expect(entries.some(e => e.level === "error" && e.message.includes("preload"))).toBe(true);
    });
});

describe("onceGlobalDefined", () => {
    it("runs when the global is assigned and keeps the value", () => {
        const key = "__vantacordTestGlobal";
        const seen: unknown[] = [];
        onceGlobalDefined<{ n: number }>(key, value => seen.push(value));
        const value = { n: 1 };
        (globalThis as Record<string, unknown>)[key] = value;
        expect(seen).toEqual([value]);
        expect((globalThis as Record<string, unknown>)[key]).toBe(value);
        Reflect.deleteProperty(globalThis, key);
    });

    it("runs at once when the global already exists, and survives a throwing callback", () => {
        const key = "__vantacordTestGlobal2";
        (globalThis as Record<string, unknown>)[key] = 5;
        let got: number | undefined;
        onceGlobalDefined<number>(key, value => (got = value));
        expect(got).toBe(5);
        Reflect.deleteProperty(globalThis, key);

        onceGlobalDefined(key, () => {
            throw new Error("hook failed");
        });
        expect(() => ((globalThis as Record<string, unknown>)[key] = 1)).not.toThrow();
        expect((globalThis as Record<string, unknown>)[key]).toBe(1);
        Reflect.deleteProperty(globalThis, key);
    });
});
