// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";

import { IPC_LIMITS } from "@vantacord/shared";

import { channelFromHost, createWebNative, QUICKCSS_KEY, SETTINGS_KEY } from "../src/shim";

beforeEach(() => localStorage.clear());

describe("web bridge", () => {
    it("keeps settings in Vantacord's own localStorage key", async () => {
        const native = createWebNative(localStorage);
        expect(native.settings.get()).toEqual({});
        await native.settings.set({ plugins: { A: { enabled: true } } });
        expect(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "")).toEqual({ plugins: { A: { enabled: true } } });
        expect(createWebNative(localStorage).settings.get()).toEqual({ plugins: { A: { enabled: true } } });
        expect(Object.keys(localStorage)).toEqual([SETTINGS_KEY]);
    });

    it("starts from defaults when the stored settings are damaged or too large to save", async () => {
        localStorage.setItem(SETTINGS_KEY, "{not json");
        const native = createWebNative(localStorage);
        expect(native.settings.get()).toEqual({});
        localStorage.setItem(SETTINGS_KEY, "[1,2]");
        expect(native.settings.get()).toEqual({});
        await expect(native.settings.set({ big: "x".repeat(IPC_LIMITS.settingsBytes) })).rejects.toThrow(/too large/);
    });

    it("saves QuickCSS and tells listeners, also when another tab saves it", async () => {
        const native = createWebNative(localStorage);
        const seen: string[] = [];
        const stop = native.quickCss.onChange(css => seen.push(css));
        await native.quickCss.set("a{}");
        expect(await native.quickCss.get()).toBe("a{}");
        window.dispatchEvent(new StorageEvent("storage", { key: QUICKCSS_KEY, newValue: "b{}" }));
        stop();
        await native.quickCss.set("c{}");
        expect(seen).toEqual(["a{}", "b{}"]);
    });

    it("works without storage, until the page reloads", async () => {
        const native = createWebNative(undefined);
        await native.settings.set({ a: 1 });
        expect(native.settings.get()).toEqual({ a: 1 });
    });

    it("refuses desktop-only features and non-web links", async () => {
        const native = createWebNative(localStorage);
        await expect(native.pluginHelper("AIAssistant", "complete")).rejects.toThrow(/desktop app/);
        await expect(native.openExternal("javascript:alert(1)")).rejects.toThrow(/web links/);
        const open = vi.spyOn(window, "open").mockImplementation(() => null);
        await native.openExternal("https://example.com/x");
        expect(open).toHaveBeenCalledWith("https://example.com/x", "_blank", "noopener,noreferrer");
    });

    it("reports the browser host and the Discord channel from the address", () => {
        expect(channelFromHost("discord.com")).toBe("stable");
        expect(channelFromHost("ptb.discord.com")).toBe("ptb");
        expect(channelFromHost("canary.discord.com")).toBe("canary");
        const info = createWebNative(localStorage).runtime.getInfo();
        expect([info.host, info.electron, info.safeMode]).toEqual(["web", "", false]);
    });
});
