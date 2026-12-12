// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createFileSink, writeFileAtomicSync } from "../src/files";
import { runtimePaths } from "../src/paths";
import { coreFlag, SettingsStore } from "../src/settings";
import { must, memoryLogger, tempDir } from "./helpers";

let dir: string;
let cleanup: () => void;
beforeEach(() => ({ dir, cleanup } = tempDir()));
afterEach(() => cleanup());

describe("runtimePaths", () => {
    it("keeps user data beside the runtime folder, not inside it", () => {
        const paths = runtimePaths(join(dir, "dist"));
        expect(paths.dataDir).toBe(dir);
        expect(dirname(paths.settingsFile)).toBe(join(dir, "settings"));
        expect(paths.preloadFile).toBe(join(dir, "dist", "preload.js"));
    });
});

describe("SettingsStore", () => {
    it("starts empty, saves atomically and reloads", () => {
        const file = join(dir, "settings", "settings.json");
        const { log } = memoryLogger();
        const store = new SettingsStore(file, log);
        expect(store.get()).toEqual({});
        store.set({ core: { enableDevTools: true } });
        expect(new SettingsStore(file, log).get()).toEqual({ core: { enableDevTools: true } });
        expect(readdirSync(dirname(file))).toEqual(["settings.json"]); // no temp files left behind
    });

    it("moves a damaged file aside instead of overwriting it", () => {
        const file = join(dir, "settings", "settings.json");
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, "{ broken");
        const { log, entries } = memoryLogger();
        expect(new SettingsStore(file, log).get()).toEqual({});
        expect(existsSync(file)).toBe(false);
        const aside = readdirSync(dirname(file)).find(name => name.startsWith("settings.json.corrupt-"));
        expect(aside).toBeDefined();
        expect(readFileSync(join(dirname(file), must(aside)), "utf8")).toBe("{ broken");
        expect(entries.some(e => e.level === "error")).toBe(true);
    });

    it("reads core flags strictly", () => {
        expect(coreFlag({ core: { enableDevTools: true } }, "enableDevTools")).toBe(true);
        expect(coreFlag({ core: { enableDevTools: "yes" } }, "enableDevTools")).toBe(false);
        expect(coreFlag({ core: [] }, "enableDevTools")).toBe(false);
        expect(coreFlag({}, "enableDevTools")).toBe(false);
    });
});

describe("files", () => {
    it("writes atomically, creating folders", () => {
        const file = join(dir, "a", "b", "c.txt");
        writeFileAtomicSync(file, "one");
        writeFileAtomicSync(file, "two");
        expect(readFileSync(file, "utf8")).toBe("two");
        expect(readdirSync(dirname(file))).toEqual(["c.txt"]);
    });

    it("appends formatted log lines", () => {
        const file = join(dir, "logs", "vantacord.log");
        const sink = createFileSink(file);
        sink({
            time: Date.UTC(2026, 0, 1),
            level: "warn",
            scope: "Vantacord.Test",
            message: "hello",
            data: [{ a: 1 }, "x"],
        });
        expect(readFileSync(file, "utf8")).toBe('2026-01-01T00:00:00.000Z WARN  [Vantacord.Test] hello {"a":1} x\n');
    });
});
