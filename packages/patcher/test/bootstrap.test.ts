// SPDX-License-Identifier: GPL-3.0-or-later

import { EventEmitter } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    checkCompatibility,
    CRASH_LOOP_THRESHOLD,
    decideBoot,
    readBootState,
    watchStartHealth,
    resolveBootContext,
    startDiscord,
    writeBootState,
} from "../src/bootstrap";
import { tempDir } from "./helpers";

let dir: string;
let cleanup: () => void;
beforeEach(() => ({ dir, cleanup } = tempDir()));
afterEach(() => cleanup());

// Node has no asar support, so a folder named _app.asar stands in for the archive here.
function fakeResources(pkg: unknown, buildInfo?: unknown): string {
    const resources = join(dir, "resources");
    mkdirSync(join(resources, "_app.asar"), { recursive: true });
    mkdirSync(join(resources, "app.asar"), { recursive: true });
    writeFileSync(join(resources, "_app.asar", "package.json"), JSON.stringify(pkg));
    if (buildInfo !== undefined) writeFileSync(join(resources, "build_info.json"), JSON.stringify(buildInfo));
    return join(resources, "app.asar", "index.js");
}

describe("resolveBootContext", () => {
    it("finds the original archive, its main script and the Discord version", () => {
        const loader = fakeResources(
            { name: "discord", main: "bundle.js" },
            { releaseChannel: "ptb", version: "1.0.1239" },
        );
        const ctx = resolveBootContext(loader);
        expect(ctx.originalAsar).toBe(join(dir, "resources", "_app.asar"));
        expect(ctx.originalMain).toBe(join(dir, "resources", "_app.asar", "bundle.js"));
        expect(ctx.discord).toEqual({ channel: "ptb", version: "1.0.1239" });
    });

    it("tolerates a missing or odd build_info.json", () => {
        const loader = fakeResources({ name: "discord", main: "bundle.js" }, { releaseChannel: "nightly", version: 3 });
        expect(resolveBootContext(loader).discord).toEqual({ channel: null, version: null });
    });

    it("throws when the original archive is missing or has no main", () => {
        expect(() => resolveBootContext(join(dir, "resources", "app.asar", "index.js"))).toThrow();
        const loader = fakeResources({ name: "discord" });
        expect(() => resolveBootContext(loader)).toThrow(/no main/);
    });
});

describe("startDiscord", () => {
    it("points require.main and the app path at the original archive, then runs its main", () => {
        const loader = fakeResources({ name: "discord", main: "bundle.js" });
        writeFileSync(
            join(dir, "resources", "_app.asar", "bundle.js"),
            "globalThis.__vantacordTestStarted = __filename;",
        );
        const ctx = resolveBootContext(loader);
        const fakeMain = { filename: loader } as NodeJS.Module;
        let appPath = "";
        startDiscord(ctx, { setAppPath: path => (appPath = path) }, fakeMain);
        expect(fakeMain.filename).toBe(ctx.originalMain);
        expect(appPath).toBe(ctx.originalAsar);
        expect(globalThis.__vantacordDiscordStarted).toBe(true);
        expect((globalThis as Record<string, unknown>)["__vantacordTestStarted"]).toBe(ctx.originalMain);
        globalThis.__vantacordDiscordStarted = undefined;
    });
});

describe("checkCompatibility", () => {
    it("classifies Electron versions", () => {
        expect(checkCompatibility("44.12.1").level).toBe("supported");
        expect(checkCompatibility("46.0.0").level).toBe("untested");
        expect(checkCompatibility("29.4.0").level).toBe("unsupported");
        expect(checkCompatibility(undefined).level).toBe("unsupported");
        expect(checkCompatibility("garbage").level).toBe("unsupported");
    });
});

describe("crash-loop guard", () => {
    it("counts pending starts and enters safe mode once at the threshold", () => {
        let state = { pending: 0 };
        for (let i = 0; i < CRASH_LOOP_THRESHOLD; i++) {
            const result = decideBoot(state);
            expect(result.safeMode).toBe(false);
            state = result.next;
        }
        const tripped = decideBoot(state);
        expect(tripped.safeMode).toBe(true);
        expect(decideBoot(tripped.next).safeMode).toBe(false);
    });

    it("does not count a start that loaded and was then closed from outside", () => {
        vi.useFakeTimers();
        try {
            const file = join(dir, "state", "boot.json");
            const page = () => {
                const events = new EventEmitter();
                return Object.assign(events, { isDestroyed: () => false });
            };

            // Loaded, then force-killed before it counted as healthy: back to the count before this start.
            watchStartHealth(page(), file, { pending: 2 }, 20_000);
            expect(readBootState(file)).toEqual({ pending: 1 });

            // A renderer crash before healthy counts; an outside kill does not.
            const crashed = page();
            watchStartHealth(crashed, file, { pending: 2 }, 20_000);
            crashed.emit("render-process-gone", {}, { reason: "crashed" });
            expect(readBootState(file)).toEqual({ pending: 2 });
            const killed = page();
            watchStartHealth(killed, file, { pending: 2 }, 20_000);
            killed.emit("render-process-gone", {}, { reason: "killed" });
            expect(readBootState(file)).toEqual({ pending: 1 });

            // Staying up resets it.
            vi.advanceTimersByTime(20_000);
            expect(readBootState(file)).toEqual({ pending: 0 });
        } finally {
            vi.useRealTimers();
        }
    });

    it("persists state and treats damaged files as clean", () => {
        const file = join(dir, "state", "boot.json");
        expect(readBootState(file)).toEqual({ pending: 0 });
        writeBootState(file, { pending: 2 });
        expect(readBootState(file)).toEqual({ pending: 2 });
        writeFileSync(file, "{nope");
        expect(readBootState(file)).toEqual({ pending: 0 });
        writeFileSync(file, JSON.stringify({ pending: -4 }));
        expect(readBootState(file)).toEqual({ pending: 0 });
    });
});
