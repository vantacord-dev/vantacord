// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

// End to end: runs the built extension script (dist/web/chrome/vantacord.js) as the browser would,
// in a page with no desktop bridge, then lets a simulated Discord webpack runtime load React and Flux.
// Checks that it installs the web bridge, starts its plugins, saves settings to localStorage and
// leaves out the desktop-only plugins. Also checks both manifests ask for nothing beyond the page.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import { makeRuntime } from "../../renderer/test/helpers";

const WEB = join(import.meta.dirname, "..", "..", "..", "dist", "web");

interface Manifest {
    manifest_version: number;
    permissions?: unknown;
    host_permissions?: unknown;
    background?: unknown;
    content_scripts: { matches: string[] }[];
}

interface Global {
    Vantacord?: {
        manager: { status(): { name: string; enabled: boolean; started: boolean }[] };
        settings: { setCore(key: string, value: unknown): void };
    };
}

describe("built browser extension", () => {
    it("asks for no permissions and only runs on Discord", () => {
        for (const browser of ["chrome", "firefox"]) {
            const file = join(WEB, browser, "manifest.json");
            if (!existsSync(file)) throw new Error("dist/web is missing: run `pnpm build` first");
            const manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;
            expect(manifest.manifest_version).toBe(3);
            expect(manifest.permissions).toBeUndefined();
            expect(manifest.host_permissions).toBeUndefined();
            expect(manifest.background).toBeUndefined();
            expect(manifest.content_scripts).toEqual([
                expect.objectContaining({ js: ["vantacord.js"], run_at: "document_start", world: "MAIN" }),
            ]);
            for (const match of manifest.content_scripts[0]?.matches ?? [])
                expect(match).toMatch(/^https:\/\/(ptb\.|canary\.)?discord\.com\/\*$/);
            expect(existsSync(join(WEB, browser, "LICENSE"))).toBe(true);
        }
    });

    it("starts in a page with the web bridge and the web plugin set", async () => {
        const script = join(WEB, "chrome", "vantacord.js");
        if (!existsSync(script)) throw new Error("dist/web is missing: run `pnpm build` first");
        vi.spyOn(console, "info").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});

        (0, eval)(readFileSync(script, "utf8"));
        const g = globalThis as Global;
        expect(window.VantacordNative?.runtime.getInfo().host).toBe("web");

        const names = g.Vantacord?.manager.status().map(p => p.name) ?? [];
        expect(names).toEqual(expect.arrayContaining(["WebContextMenus", "WebKeybinds", "Settings"]));
        for (const desktopOnly of ["AIAssistant", "GhostClient", "BetterAudioPlayer"])
            expect(names).not.toContain(desktopOnly);

        const wreq = makeRuntime({
            react: m => void (m.exports = React),
            reactDomClient: m => void (m.exports = { createRoot }),
            flux: m => void (m.exports = { default: { dispatch() {}, subscribe() {}, unsubscribe() {} } }),
        });
        (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
        await act(async () => {
            wreq("react");
            wreq("reactDomClient");
            wreq("flux");
            await vi.waitFor(() =>
                expect(g.Vantacord?.manager.status().every(p => p.started === p.enabled)).toBe(true),
            );
        });

        g.Vantacord?.settings.setCore("testValue", 42);
        await vi.waitFor(() => expect(localStorage.getItem("VantacordSettings")).toContain('"testValue":42'));
    });
});
