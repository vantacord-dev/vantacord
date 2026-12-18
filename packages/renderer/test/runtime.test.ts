// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

// End to end: runs the built dist/runtime/renderer.js the way the preload does (as page script),
// with a fake bridge, then lets a simulated Discord webpack runtime load React, Flux and a user
// profile module, and checks that plugins started, the toolbar and settings window render with the page's React, and
// the BadgeAPI patch reached the profile.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import { type JsonObject, VERSION } from "@vantacord/shared";

import { makeRuntime } from "./helpers";

const RENDERER = join(import.meta.dirname, "..", "..", "..", "dist", "runtime", "renderer.js");

interface Global {
    Vantacord?: {
        version: string;
        manager: { status(): { name: string; enabled: boolean; started: boolean; error?: string }[] };
        api: { addProfileBadge(b: object): () => void; showToast(m: string): unknown };
    };
}

describe("built renderer bundle", () => {
    it("starts in a page, adopts Discord's webpack, starts plugins and patches modules", async () => {
        if (!existsSync(RENDERER)) throw new Error("dist/runtime/renderer.js is missing: run `pnpm build` first");
        const logs: string[] = [];
        const saved: JsonObject[] = [];
        window.VantacordNative = {
            settings: {
                get: () => ({ version: 1, core: {}, plugins: {} }),
                set: async s => void saved.push(s),
                onChange: () => () => {},
            },
            quickCss: { get: async () => "", set: async () => {}, onChange: () => () => {} },
            runtime: { getVersion: () => "test", getInfo: () => ({}) as never },
            log: (level, scope, message, data) =>
                void logs.push(`${level} [${scope}] ${message} ${JSON.stringify(data)?.slice(0, 400)}`),
            openExternal: async () => {},
            pluginHelper: async () => undefined,
        };
        vi.spyOn(console, "info").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});

        (0, eval)(readFileSync(RENDERER, "utf8"));
        const g = globalThis as Global;
        expect(g.Vantacord?.version).toBe(VERSION);

        const flux = { dispatch() {}, subscribe() {}, unsubscribe() {} };
        const wreq = makeRuntime({
            react: m => void (m.exports = React),
            // Shaped like Discord's react-dom/client: its createRoot checks the container's nodeType.
            reactDomClient: m =>
                void (m.exports = {
                    createRoot(container: Element) {
                        if (container.nodeType !== 1) throw new Error("bad container");
                        return createRoot(container);
                    },
                }),
            flux: m => void (m.exports = { default: flux }),
            profile: new Function(
                "m",
                "class Profile{constructor(u){this.userId=u}getLegacyUsername(){return null}getBadges(){return[{id:'own'}]}}m.exports={Profile}",
            ) as (m: { exports: unknown }) => void,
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
        // The bundle's own JSX rendered the toolbar with the page's React.
        await vi.waitFor(() => expect(document.querySelector("#vantacord-ui [role=toolbar]")).not.toBeNull());
        await act(async () => (document.querySelector("[aria-label='Vantacord settings']") as HTMLElement).click());
        expect(document.querySelector("#vantacord-ui [role=dialog]")).not.toBeNull();

        const remove = g.Vantacord?.api.addProfileBadge({
            id: "t",
            description: "T",
            iconSrc: "https://x/t.png",
            shouldShow: () => true,
        });
        const { Profile } = wreq("profile") as { Profile: new (u: string) => { getBadges(): { id: string }[] } };
        expect(new Profile("1").getBadges().map(b => b.id)).toEqual(["vantacord-t", "own"]);
        remove?.();

        expect(logs.some(l => l.includes("starting in the page"))).toBe(true);
        // Required plugins plus those on by default: NoticesAPI (required) and CrashHandler joined in Phase 8.
        // The Vencord core ports NoTrack, FixDiscordCss and ConcatenatedComponentExtractor are required, as in Vencord.
        expect(logs.some(l => l.includes("Started 8 plugins"))).toBe(true);
        // This fake webpack has none of Discord's modules, so Vencord's lookups for them come up empty.
        expect(logs.filter(l => l.startsWith("error") && !l.includes("found no module"))).toEqual([]);
    });
});
