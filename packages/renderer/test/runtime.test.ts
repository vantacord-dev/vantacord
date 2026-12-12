// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

// End to end: runs the built dist/runtime/renderer.js the way the preload does (as page script),
// with a fake bridge, then lets a simulated Discord webpack runtime load React, Flux and a user
// profile module, and checks that plugins started and the BadgeAPI patch reached the profile.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import * as React from "react";
import { describe, expect, it, vi } from "vitest";

import type { JsonObject } from "@vantacord/shared";

import { makeRuntime } from "./helpers";

const RENDERER = join(import.meta.dirname, "..", "..", "..", "dist", "runtime", "renderer.js");

interface Global {
    Vantacord?: {
        version: string;
        manager: { status(): { name: string; started: boolean; error?: string }[] };
        api: { addProfileBadge(b: object): () => void; showToast(m: string): unknown };
    };
}

describe("built renderer bundle", () => {
    it("starts in a page, adopts Discord's webpack, starts plugins and patches modules", async () => {
        if (!existsSync(RENDERER)) throw new Error("dist/runtime/renderer.js is missing: run `pnpm build` first");
        const logs: string[] = [];
        const saved: JsonObject[] = [];
        window.VantacordNative = {
            settings: { get: () => ({ version: 1, core: {}, plugins: {} }), set: async s => void saved.push(s) },
            quickCss: { get: async () => "", set: async () => {}, onChange: () => () => {} },
            runtime: { getVersion: () => "test", getInfo: () => ({}) as never },
            log: (level, scope, message) => void logs.push(`${level} [${scope}] ${message}`),
            openExternal: async () => {},
        };
        vi.spyOn(console, "info").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});

        (0, eval)(readFileSync(RENDERER, "utf8"));
        const g = globalThis as Global;
        expect(g.Vantacord?.version).toBe("0.1.0");

        const flux = { dispatch() {}, subscribe() {}, unsubscribe() {} };
        const wreq = makeRuntime({
            react: m => void (m.exports = React),
            flux: m => void (m.exports = { default: flux }),
            profile: new Function(
                "m",
                "class Profile{constructor(u){this.userId=u}getLegacyUsername(){return null}getBadges(){return[{id:'own'}]}}m.exports={Profile}",
            ) as (m: { exports: unknown }) => void,
        });
        wreq("react");
        wreq("flux");
        await vi.waitFor(() => expect(g.Vantacord?.manager.status().every(p => p.started)).toBe(true));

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
        expect(logs.some(l => l.includes("Started 2 plugins"))).toBe(true);
        expect(logs.filter(l => l.startsWith("error"))).toEqual([]);
    });
});
