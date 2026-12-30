// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

import type { IpcMain } from "electron";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { RuntimeInfo } from "@vantacord/shared";
import { IPC_CHANNELS, IPC_LIMITS } from "@vantacord/shared";

import {
    latestReleaseVersion,
    isTrustedSender,
    registerIpc,
    validateCss,
    validateExternalUrl,
    validateLog,
    validatePluginHelperCall,
    validateSettings,
} from "../src/ipc";
import { isDiscordUrl } from "../src/browserWindow";
import { runtimePaths } from "../src/paths";
import { SettingsStore } from "../src/settings";
import { must, memoryLogger, tempDir } from "./helpers";

describe("validators", () => {
    it("accepts JSON settings and returns a copy", () => {
        const input = { a: 1, b: ["x", true, null], c: { d: { e: "f" } } };
        const out = validateSettings(input);
        expect(out).toEqual(input);
        expect(out).not.toBe(input);
    });

    it("rejects non-JSON, oversized or too-deep settings", () => {
        for (const bad of [
            null,
            [],
            "x",
            1,
            { f: () => 1 },
            { n: NaN },
            { n: Infinity },
            { d: new Date() },
            { u: undefined },
        ])
            expect(() => validateSettings(bad)).toThrow();
        expect(() => validateSettings({ s: "x".repeat(IPC_LIMITS.settingsBytes) })).toThrow(/too large/);
        let deep: Record<string, unknown> = {};
        const root = deep;
        for (let i = 0; i < IPC_LIMITS.settingsDepth + 2; i++) deep = (deep["k"] = {}) as Record<string, unknown>;
        expect(() => validateSettings(root)).toThrow(/deeply/);
    });

    it("limits CSS", () => {
        expect(validateCss("a{}")).toBe("a{}");
        expect(() => validateCss(1)).toThrow();
        expect(() => validateCss("x".repeat(IPC_LIMITS.quickCssBytes + 1))).toThrow();
    });

    it("only opens http, https and mailto URLs", () => {
        expect(validateExternalUrl("https://example.com/a?b=c")).toBe("https://example.com/a?b=c");
        expect(validateExternalUrl("mailto:someone@example.com")).toBe("mailto:someone@example.com");
        for (const bad of [
            "file:///C:/Windows/System32/calc.exe",
            "javascript:alert(1)",
            "ms-settings:",
            "steam://run/1",
            "not a url",
            5,
        ])
            expect(() => validateExternalUrl(bad)).toThrow();
        expect(() => validateExternalUrl("https://example.com/" + "a".repeat(IPC_LIMITS.urlLength))).toThrow();
    });

    it("cleans log entries", () => {
        const entry = validateLog("info", "My Plugin/../x", "m".repeat(10_000), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
        expect(entry.scope).toBe("My_Plugin_.._x");
        expect(entry.message.length).toBe(IPC_LIMITS.logMessageLength);
        expect(entry.data.length).toBe(IPC_LIMITS.logDataItems);
        expect(() => validateLog("fatal", "s", "m", [])).toThrow();
        expect(() => validateLog("info", 1, "m", [])).toThrow();
    });

    it("trusts only Discord's own origins", () => {
        expect(isDiscordUrl("https://discord.com/app")).toBe(true);
        expect(isDiscordUrl("https://ptb.discord.com/channels/@me")).toBe(true);
        expect(isDiscordUrl("https://discord.com.evil.example/app")).toBe(false);
        expect(isDiscordUrl("http://discord.com/app")).toBe(false);
        expect(isDiscordUrl("file:///C:/x.html")).toBe(false);
        expect(isDiscordUrl("garbage")).toBe(false);
    });
});

type Listener = (event: FakeEvent, ...args: unknown[]) => unknown;
interface FakeEvent {
    sender: {
        id: number;
        mainFrame: object;
        isDestroyed(): boolean;
        send(channel: string, ...args: unknown[]): void;
        once(): void;
        getURL(): string;
    };
    senderFrame: { url: string } | null;
    returnValue?: unknown;
}

function fakeIpc() {
    const on = new Map<string, Listener[]>();
    const handlers = new Map<string, Listener>();
    const ipcMain = {
        on: (channel: string, listener: Listener) => on.set(channel, [...(on.get(channel) ?? []), listener]),
        handle: (channel: string, listener: Listener) => handlers.set(channel, listener),
    } as unknown as IpcMain;
    return { ipcMain, on, handlers };
}

function fakeEvent(id: number, url: string, subFrame = false): FakeEvent {
    const mainFrame = { url };
    return {
        sender: { id, mainFrame, isDestroyed: () => false, send: () => {}, once: () => {}, getURL: () => url },
        senderFrame: subFrame ? { url } : mainFrame,
    };
}

describe("registerIpc", () => {
    let dir: string;
    let cleanup: () => void;
    beforeEach(() => ({ dir, cleanup } = tempDir()));
    afterEach(() => cleanup());

    function setUp() {
        const { log, entries } = memoryLogger();
        const paths = runtimePaths(`${dir}/dist`);
        const settings = new SettingsStore(paths.settingsFile, log);
        const opened: string[] = [];
        const ready: number[] = [];
        const ipc = fakeIpc();
        const { sendUpdateNotice } = registerIpc({
            ipcMain: ipc.ipcMain,
            paths,
            settings,
            runtimeInfo: { vantacordVersion: "0.1.0" } as RuntimeInfo,
            log,
            openExternal: async url => void opened.push(url),
            onRendererReady: sender => ready.push(sender.id),
            pluginHelpers: { Echo: { echo: (_event: unknown, ...args: unknown[]) => args } },
        });
        const sync = (channel: string, event: FakeEvent) => {
            for (const listener of ipc.on.get(channel) ?? []) listener(event);
            return event.returnValue;
        };
        // Like ipcMain.handle, a throwing handler becomes a rejected promise.
        const invoke = async (channel: string, event: FakeEvent, ...args: unknown[]) =>
            must(ipc.handlers.get(channel))(event, ...args);
        return { paths, settings, opened, ready, entries, sync, invoke, ipc, sendUpdateNotice };
    }

    it("registers every channel in the contract", () => {
        const { ipc } = setUp();
        const registered = new Set([...ipc.on.keys(), ...ipc.handlers.keys()]);
        for (const channel of Object.values(IPC_CHANNELS)) {
            // main → renderer only
            if (channel === IPC_CHANNELS.quickCssChanged || channel === IPC_CHANNELS.settingsChanged) continue;
            if (channel === IPC_CHANNELS.updateNotice) continue;
            expect(registered.has(channel), channel).toBe(true);
        }
    });

    it("keeps an update notice until a window opens, then sends it once", () => {
        const t = setUp();
        const notice = { kind: "ready", version: "9.9.9" } as const;
        t.sendUpdateNotice(notice);
        const sent: unknown[][] = [];
        for (const id of [7, 8]) {
            const event = fakeEvent(id, "https://discord.com/app");
            event.sender.send = (...args: unknown[]) => void sent.push([id, ...args]);
            t.sync(IPC_CHANNELS.rendererReady, event);
        }
        expect(sent).toEqual([[7, IPC_CHANNELS.updateNotice, notice]]);
    });

    it("serves the injected Discord window", async () => {
        const t = setUp();
        const event = () => fakeEvent(7, "https://ptb.discord.com/app");

        expect(t.sync(IPC_CHANNELS.getSettings, event())).toEqual({});
        await t.invoke(IPC_CHANNELS.setSettings, event(), { plugins: { A: { enabled: true } } });
        expect(JSON.parse(readFileSync(t.paths.settingsFile, "utf8"))).toEqual({ plugins: { A: { enabled: true } } });
        expect(t.sync(IPC_CHANNELS.getSettings, event())).toEqual({ plugins: { A: { enabled: true } } });

        expect(await t.invoke(IPC_CHANNELS.getQuickCss, event())).toBe("");
        await t.invoke(IPC_CHANNELS.setQuickCss, event(), "body{color:red}");
        expect(await t.invoke(IPC_CHANNELS.getQuickCss, event())).toBe("body{color:red}");

        expect(t.sync(IPC_CHANNELS.getRuntimeInfo, event())).toEqual({ vantacordVersion: "0.1.0" });
        expect(t.sync(IPC_CHANNELS.getRendererJs, event())).toBeNull();
        mkdirSync(t.paths.runtimeDir, { recursive: true });
        writeFileSync(t.paths.rendererFile, "/* renderer */");
        expect(t.sync(IPC_CHANNELS.getRendererJs, event())).toBe("/* renderer */");

        await t.invoke(IPC_CHANNELS.openExternal, event(), "https://example.com");
        expect(t.opened).toEqual(["https://example.com/"]);
        await expect(t.invoke(IPC_CHANNELS.openExternal, event(), "file:///etc/passwd")).rejects.toThrow();

        for (const listener of must(t.ipc.on.get(IPC_CHANNELS.log))) listener(event(), "warn", "Plugin", "hello", [1]);
        expect(t.entries.some(e => e.message === "hello" && e.scope.endsWith("Renderer.Plugin"))).toBe(true);

        t.sync(IPC_CHANNELS.rendererReady, event());
        expect(t.ready).toEqual([7]);
    });

    it("tells the other Discord windows when one saves settings", async () => {
        const t = setUp();
        const window = (id: number) => {
            const event = fakeEvent(id, "https://discord.com/app");
            const received: unknown[] = [];
            event.sender.send = (channel, value) =>
                void (channel === IPC_CHANNELS.settingsChanged && received.push(value));
            t.sync(IPC_CHANNELS.rendererReady, event);
            return { event, received };
        };
        const main = window(1);
        const popout = window(2);
        await t.invoke(IPC_CHANNELS.setSettings, popout.event, { plugins: { A: { enabled: true } } });
        expect(main.received).toEqual([{ plugins: { A: { enabled: true } } }]);
        expect(popout.received).toEqual([]);
    });

    it("refuses other pages and subframes", async () => {
        const t = setUp();
        for (const event of [
            fakeEvent(8, "app:///splash/index.html"), // Discord's splash screen
            fakeEvent(7, "https://evil.example/"), // navigated away from Discord
            fakeEvent(7, "https://discord.com/app", true), // an iframe inside Discord
        ]) {
            expect(isTrustedSender(event as never)).toBe(false);
            expect(t.sync(IPC_CHANNELS.getSettings, event)).toBeNull();
            await expect(t.invoke(IPC_CHANNELS.setSettings, event, {})).rejects.toThrow(/untrusted/);
            await expect(t.invoke(IPC_CHANNELS.openExternal, event, "https://example.com")).rejects.toThrow(
                /untrusted/,
            );
        }
        expect(t.opened).toEqual([]);
    });

    it("rejects invalid settings without touching the file", async () => {
        const t = setUp();
        const event = fakeEvent(7, "https://discord.com/app");
        await t.invoke(IPC_CHANNELS.setSettings, event, { ok: 1 });
        await expect(t.invoke(IPC_CHANNELS.setSettings, event, [1, 2])).rejects.toThrow();
        expect(JSON.parse(readFileSync(t.paths.settingsFile, "utf8"))).toEqual({ ok: 1 });
    });

    it("calls an enabled plugin's helper with checked arguments, and nothing else", async () => {
        const t = setUp();
        const event = fakeEvent(7, "https://discord.com/app");
        await expect(t.invoke(IPC_CHANNELS.pluginHelper, event, "Echo", "echo", ["a"])).rejects.toThrow(/not enabled/);
        await t.invoke(IPC_CHANNELS.setSettings, event, { plugins: { Echo: { enabled: true } } });
        expect(await t.invoke(IPC_CHANNELS.pluginHelper, event, "Echo", "echo", ["a", 1])).toEqual(["a", 1]);
        await expect(t.invoke(IPC_CHANNELS.pluginHelper, event, "Echo", "toString", [])).rejects.toThrow(/no helper/);
        await expect(t.invoke(IPC_CHANNELS.pluginHelper, event, "Other", "echo", [])).rejects.toThrow(/no helper/);
        await expect(
            t.invoke(IPC_CHANNELS.pluginHelper, fakeEvent(7, "https://evil.example/"), "Echo", "echo", []),
        ).rejects.toThrow(/untrusted/);
    });
});

describe("latestReleaseVersion", () => {
    const manifest = JSON.stringify({
        format: 1,
        name: "vantacord",
        version: "9.9.9",
        commit: "c",
        createdAt: "t",
        buildHash: "h",
        files: [],
    });

    it("stays offline unless the user turned the check on", async () => {
        let asked = 0;
        const fetchText = async () => (asked++, manifest);
        expect(await latestReleaseVersion({}, fetchText)).toBeNull();
        expect(asked).toBe(0);
        expect(await latestReleaseVersion({ core: { checkForUpdates: true } }, fetchText)).toBe("9.9.9");
        await expect(latestReleaseVersion({ core: { checkForUpdates: true } }, async () => "{}")).rejects.toThrow();
    });
});

describe("validatePluginHelperCall", () => {
    const helpers = { P: { f: () => 1 } };
    const on = { plugins: { P: { enabled: true } } };
    it("accepts plain JSON arguments within the limits", () => {
        expect(typeof validatePluginHelperCall(helpers, on, "P", "f", ["x", 1, true, null, { a: [1] }])).toBe(
            "function",
        );
    });
    it("accepts binary arguments such as a file to upload, and counts their size", () => {
        const file = new ArrayBuffer(1024);
        expect(typeof validatePluginHelperCall(helpers, on, "P", "f", ["u", file, new Uint8Array(4)])).toBe("function");
        const tooBig = Object.create(ArrayBuffer.prototype, {
            byteLength: { value: IPC_LIMITS.pluginHelperBinaryBytes + 1 },
        }) as ArrayBuffer;
        expect(() => validatePluginHelperCall(helpers, on, "P", "f", [tooBig])).toThrow(/too large/);
    });
    it("refuses disabled plugins, inherited names and non-JSON or oversized arguments", () => {
        expect(() => validatePluginHelperCall(helpers, {}, "P", "f", [])).toThrow(/not enabled/);
        expect(() => validatePluginHelperCall(helpers, { plugins: { P: { enabled: "yes" } } }, "P", "f", [])).toThrow(
            /not enabled/,
        );
        expect(() => validatePluginHelperCall(helpers, on, "P", "constructor", [])).toThrow(/no helper/);
        expect(() => validatePluginHelperCall(helpers, on, "__proto__", "f", [])).toThrow(/no helper/);
        expect(() => validatePluginHelperCall(helpers, on, "P", "f", "x")).toThrow(/arguments/);
        expect(() =>
            validatePluginHelperCall(helpers, on, "P", "f", new Array(IPC_LIMITS.pluginHelperArgs + 1).fill(0)),
        ).toThrow(/arguments/);
        expect(() =>
            validatePluginHelperCall(helpers, on, "P", "f", ["x".repeat(IPC_LIMITS.pluginHelperArgsBytes)]),
        ).toThrow(/too large/);
        expect(() => validatePluginHelperCall(helpers, on, "P", "f", [new Date()])).toThrow(/JSON/);
        expect(() => validatePluginHelperCall(helpers, on, "P", "f", [Number.NaN])).toThrow(/JSON/);
    });
});
