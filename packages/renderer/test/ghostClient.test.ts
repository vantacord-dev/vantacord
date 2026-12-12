// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";

import { channelFromExecutable, checkStatus, micDecision } from "../src/vencord/plugins/ghostClient.desktop/state";

const files = new Map<string, string>();
vi.mock("fs", () => ({
    existsSync: () => false,
    mkdirSync: () => undefined,
    readFileSync: (p: string) => {
        const v = files.get(p);
        if (v === undefined) throw new Error("ENOENT");
        return v;
    },
    writeFileSync: (p: string, data: string) => void files.set(p, data),
    renameSync: (from: string, to: string) => {
        files.set(to, files.get(from) as string);
        files.delete(from);
    },
    rmSync: (p: string) => void files.delete(p),
}));
vi.mock("electron", () => ({ BrowserWindow: { fromWebContents: () => null } }));

const status = { label: "", user: "me", connection: "connected", inVoice: true, muted: false, deafened: false };
const realExecPath = process.execPath;
const runAs = (exe: string) => Object.defineProperty(process, "execPath", { value: exe, configurable: true });

afterEach(() => {
    runAs(realExecPath);
    files.clear();
});

describe("GhostClient rules", () => {
    it("knows each Discord channel by its executable", () => {
        expect(channelFromExecutable("C:\\Users\\x\\AppData\\Local\\Discord\\app-1\\Discord.exe")).toBe("stable");
        expect(channelFromExecutable("C:/x/DiscordPTB.exe")).toBe("ptb");
        expect(channelFromExecutable("/Applications/Discord Canary.app/Contents/MacOS/Discord Canary")).toBe("canary");
        expect(channelFromExecutable("/usr/share/discord-ptb/DiscordPTB")).toBe("ptb");
        expect(channelFromExecutable("/usr/bin/node")).toBeNull();
    });

    it("keeps one instance on the microphone", () => {
        const base = { self: "ptb" as const, claimedAt: 100, owner: { channel: "ptb" as const, at: 100 } };
        expect(micDecision({ ...base, live: false, wasLive: true })).toBe("none");
        expect(micDecision({ ...base, live: true, wasLive: false })).toBe("claim");
        expect(micDecision({ ...base, live: true, wasLive: true })).toBe("none");
        // Canary took the microphone after this instance did: mute here.
        expect(micDecision({ ...base, live: true, wasLive: true, owner: { channel: "canary", at: 200 } })).toBe("mute");
        // An older claim by Canary does not.
        expect(micDecision({ ...base, live: true, wasLive: true, owner: { channel: "canary", at: 50 } })).toBe("none");
    });

    it("checks statuses before other instances read them", () => {
        expect(checkStatus({ ...status, label: "x".repeat(500), extra: "dropped" })).toEqual({
            ...status,
            label: "x".repeat(100),
        });
        expect(() => checkStatus({ ...status, connection: "hacked" })).toThrow();
    });
});

describe("GhostClient instances", () => {
    it("see each other, pass commands and hand over the microphone", async () => {
        const native = await import("../src/vencord/plugins/ghostClient.desktop/native");
        runAs("C:/x/DiscordPTB.exe");
        native.sync(null as never, status);
        runAs("C:/x/DiscordCanary.exe");
        const canary = native.sync(null as never, { ...status, muted: true });
        expect(canary.self).toBe("canary");
        expect(canary.instances.map(i => [i.channel, i.running, i.status?.muted])).toEqual([
            ["ptb", true, false],
            ["canary", true, true],
        ]);

        native.send(null as never, "ptb", "mute");
        expect(() => native.send(null as never, "ptb", "format-disk")).toThrow(/Invalid/);
        const owner = native.claimMic(null as never);
        expect(owner.channel).toBe("canary");

        runAs("C:/x/DiscordPTB.exe");
        const ptb = native.sync(null as never, status);
        expect(ptb.commands).toEqual(["mute"]);
        expect(ptb.mic).toEqual(owner);
        expect(native.sync(null as never, status).commands).toEqual([]); // each command is carried out once

        expect(() => native.forget(null as never, "canary")).toThrow(/running/);
    });

    it("refuses to run in an unknown build", async () => {
        const native = await import("../src/vencord/plugins/ghostClient.desktop/native");
        runAs("/usr/bin/node");
        expect(() => native.sync(null as never, status)).toThrow(/does not recognize/);
    });
});
