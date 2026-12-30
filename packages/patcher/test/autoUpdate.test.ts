// SPDX-License-Identifier: GPL-3.0-or-later

import { createHash, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { UpdateNotice } from "@vantacord/shared";

import { writeZip } from "../../injector/src/zip";
import type { UpdateState } from "../src/autoUpdate";
import { acceptUpdate, AutoUpdater, readUpdateState, switchRuntime } from "../src/autoUpdate";
import { runtimePaths } from "../src/paths";
import { SettingsStore } from "../src/settings";
import { memoryLogger, tempDir } from "./helpers";

const { privateKey } = generateKeyPairSync("ed25519");
const KEY = createPublicKey(privateKey).export({ format: "der", type: "spki" }).toString("base64");

let dir: string;
let cleanup: () => void;
beforeEach(() => ({ dir, cleanup } = tempDir()));
afterEach(() => cleanup());

function setUp({ enabled = true, customBuild = false, current = "1.0.0" } = {}) {
    const paths = runtimePaths(join(dir, "data", "dist"));
    const { log, entries } = memoryLogger();
    const settings = new SettingsStore(paths.settingsFile, log);
    settings.set({ core: { autoUpdate: enabled } });
    mkdirSync(paths.runtimeDir, { recursive: true });
    writeFileSync(join(paths.runtimeDir, "patcher.js"), current);
    const notices: UpdateNotice[] = [];
    const asked: string[] = [];
    const files = new Map<string, Buffer>();
    const updater = new AutoUpdater({
        paths,
        settings,
        log,
        current,
        customBuild,
        keys: [KEY],
        notify: notice => notices.push(notice),
        fetch: async url => {
            asked.push(url);
            const bytes = files.get(url.split("/").pop() ?? "");
            return bytes ? new Response(new Uint8Array(bytes)) : new Response("", { status: 404 });
        },
    });
    /** Puts a signed release on the pretend GitHub. */
    const publish = (version: string) => {
        const inputs = ["patcher.js", "preload.js", "renderer.js"].map(name => {
            writeFileSync(join(dir, name), version);
            return { name, file: join(dir, name) };
        });
        writeZip(join(dir, "runtime.zip"), inputs);
        const zip = readFileSync(join(dir, "runtime.zip"));
        const sha256 = createHash("sha256").update(zip).digest("hex");
        const manifest = Buffer.from(
            JSON.stringify({
                format: 1,
                name: "vantacord",
                version,
                commit: "abc",
                createdAt: "2026-12-29T00:00:00Z",
                buildHash: "x",
                files: [{ name: "runtime.zip", kind: "runtime", size: zip.length, sha256 }],
            }),
        );
        files.set("release.json", manifest);
        files.set("release.json.sig", Buffer.from(sign(null, manifest, privateKey).toString("base64")));
        files.set("runtime.zip", zip);
    };
    const running = () => readFileSync(join(paths.runtimeDir, "patcher.js"), "utf8");
    const setState = (state: UpdateState) => {
        mkdirSync(paths.updateDir, { recursive: true });
        writeFileSync(join(paths.updateDir, "state.json"), JSON.stringify(state));
    };
    const start = (alive = false, allowed = true) =>
        switchRuntime(paths, { current: running(), allowed, log, alive: () => alive });
    return { paths, settings, updater, notices, asked, files, publish, running, setState, start, entries };
}

describe("automatic updates", () => {
    it("asks nothing while the setting is off, and checks when it is turned on", async () => {
        const t = setUp({ enabled: false });
        t.publish("1.1.0");
        await t.updater.check();
        expect(t.asked).toEqual([]);
        t.updater.start();
        t.settings.set({ core: { autoUpdate: true } });
        await expect.poll(() => t.notices).toEqual([{ kind: "ready", version: "1.1.0" }]);
    });

    it("stages a newer release, leaves the running one alone, and swaps on the next start", async () => {
        const t = setUp();
        t.publish("1.1.0");
        await t.updater.check();
        await t.updater.check(); // Says and downloads it once.
        expect(t.notices).toEqual([{ kind: "ready", version: "1.1.0" }]);
        expect(t.asked.filter(url => url.endsWith("runtime.zip"))).toHaveLength(1);
        expect(t.running()).toBe("1.0.0");

        expect(t.start(true)).toBe(false); // Discord is still running: a second process must not swap.
        expect(t.running()).toBe("1.0.0");
        expect(t.start()).toBe(true);
        expect(t.running()).toBe("1.1.0");
        expect(JSON.parse(readFileSync(join(t.paths.runtimeDir, "release.json"), "utf8")).version).toBe("1.1.0");
        expect(readUpdateState(t.paths)).toEqual({ trial: "1.1.0" });

        expect(t.start()).toBe(false);
        acceptUpdate(t.paths);
        expect(readUpdateState(t.paths)).toEqual({});
        expect(existsSync(join(t.paths.updateDir, "previous"))).toBe(false);
    });

    it("stages nothing from a wrong signature or a changed archive", async () => {
        const t = setUp();
        t.publish("1.1.0");
        const zip = t.files.get("runtime.zip") as Buffer;
        const changed = Buffer.from(zip);
        changed[40] = (changed[40] ?? 0) ^ 0xff;
        t.files.set("runtime.zip", changed);
        await t.updater.check();
        expect(t.entries.some(e => /failed/.test(e.message))).toBe(true);
        t.files.set("runtime.zip", zip);
        t.files.set("release.json.sig", Buffer.from(Buffer.alloc(64).toString("base64")));
        await t.updater.check();
        expect(t.notices).toEqual([]);
        expect(readUpdateState(t.paths)).toEqual({});
        expect(existsSync(join(t.paths.updateDir, "staged"))).toBe(false);
    });

    it("goes back after repeated failed starts, says so once, and never retries that version", async () => {
        const t = setUp();
        t.publish("1.1.0");
        await t.updater.check();
        t.start();
        mkdirSync(dirname(t.paths.bootStateFile), { recursive: true });
        writeFileSync(t.paths.bootStateFile, JSON.stringify({ pending: 2 }));
        expect(t.start()).toBe(false);
        writeFileSync(t.paths.bootStateFile, JSON.stringify({ pending: 3 }));
        expect(t.start()).toBe(true);
        expect(t.running()).toBe("1.0.0");
        expect(JSON.parse(readFileSync(t.paths.bootStateFile, "utf8"))).toEqual({ pending: 0 });

        t.notices.length = 0;
        t.updater.start();
        expect(t.notices).toEqual([{ kind: "rolledBack", version: "1.1.0" }]);
        expect(readUpdateState(t.paths)).toEqual({ rejected: "1.1.0" });
        await t.updater.check();
        expect(readUpdateState(t.paths)).toEqual({ rejected: "1.1.0" });
        t.publish("1.2.0"); // The fixed release is fine.
        await t.updater.check();
        expect(t.start()).toBe(true);
        expect(t.running()).toBe("1.2.0");
    });

    it("does not install over the user's own build, only tells them", async () => {
        const t = setUp({ customBuild: true });
        t.publish("1.1.0");
        await t.updater.check();
        expect(t.notices).toEqual([{ kind: "customBuild", version: "1.1.0" }]);
        expect(existsSync(t.paths.updateDir)).toBe(false);
    });

    it("drops a staged version that is not newer than the one installed meanwhile", async () => {
        const t = setUp();
        t.publish("1.1.0");
        await t.updater.check();
        writeFileSync(join(t.paths.runtimeDir, "patcher.js"), "2.0.0"); // The injector installed this.
        expect(t.start()).toBe(false);
        expect(t.running()).toBe("2.0.0");
        expect(readUpdateState(t.paths)).toEqual({});
    });

    it("treats a damaged state file as nothing staged", () => {
        const t = setUp();
        t.setState({});
        writeFileSync(join(t.paths.updateDir, "state.json"), "null{");
        expect(t.start()).toBe(false);
        expect(readUpdateState(t.paths)).toEqual({});
    });
});
