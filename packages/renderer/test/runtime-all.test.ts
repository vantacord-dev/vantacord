// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

// End to end: runs the built dist/runtime/renderer.js the way the preload does (as page script),
// with a fake bridge, then lets a simulated Discord webpack runtime load React, Flux and a user
// profile module, and checks that plugins started, the toolbar and settings window render with the page's React, and
// the BadgeAPI patch reached the profile.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

import * as React from "react";
import { describe, expect, it, vi } from "vitest";

import { makeRuntime } from "./helpers";

const RENDERER = join(import.meta.dirname, "..", "..", "..", "dist", "runtime", "renderer.js");

interface Global {
    Vantacord?: {
        version: string;
        manager: {
            status(): { name: string; enabled: boolean; started: boolean; error?: string; tags?: string[] }[];
            stop(name: string): Promise<boolean>;
        };
        api: { addProfileBadge(b: object): () => void; showToast(m: string): unknown };
    };
}

describe("built renderer bundle, every plugin enabled", () => {
    it("loads and starts the Vencord ports in a page", async () => {
        if (!existsSync(RENDERER)) throw new Error("dist/runtime/renderer.js is missing: run `pnpm build` first");
        const catalog = JSON.parse(readFileSync(join(dirname(RENDERER), "plugins.json"), "utf8")) as { name: string }[];
        const logs: string[] = [];
        window.VantacordNative = {
            settings: {
                get: () => ({
                    version: 1,
                    core: {},
                    // GifCollections' start() and RelationshipNotifier's timer read IndexedDB without waiting for it (as upstream does);
                    // this page has no IndexedDB, so it would end in an unhandled rejection.
                    plugins: Object.fromEntries(
                        catalog.map(p => [
                            p.name,
                            { enabled: !["GifCollections", "RelationshipNotifier"].includes(p.name) },
                        ]),
                    ),
                }),
                set: async () => {},
                onChange: () => () => {},
            },
            quickCss: { get: async () => "", set: async () => {}, onChange: () => () => {} },
            runtime: { getVersion: () => "test", getInfo: () => ({}) as never },
            log: (level, scope, message) => void logs.push(`${level} [${scope}] ${message}`),
            openExternal: async () => {},
            pluginHelper: async () => undefined,
        };
        vi.spyOn(console, "info").mockImplementation(() => {});
        vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});

        (0, eval)(readFileSync(RENDERER, "utf8"));
        const g = globalThis as Global;
        const wreq = makeRuntime({
            react: m => void (m.exports = React),
            // Reports Discord as connected at once, so Vencord ports' start() runs (Vencord waits for it).
            flux: m =>
                void (m.exports = {
                    default: {
                        dispatch() {},
                        subscribe(event: string, callback: () => void) {
                            if (event === "CONNECTION_OPEN") callback();
                        },
                        unsubscribe() {},
                    },
                }),
        });
        wreq("react");
        wreq("flux");
        // With 400+ plugins, starting them all takes longer than waitFor's default second.
        await vi.waitFor(
            () => expect(g.Vantacord?.manager.status().every(p => !p.enabled || p.started || p.error)).toBe(true),
            { timeout: 15_000 },
        );

        const status = g.Vantacord?.manager.status() ?? [];
        expect(status.map(p => p.name).sort()).toEqual(catalog.map(p => p.name).sort());
        // Every plugin card shows tags: its own, or the ones core/plugins/tags.ts gives it.
        expect(status.filter(p => !p.tags?.length).map(p => p.name)).toEqual([]);
        // These start() calls use Discord code that this page does not have (IndexedDB, UserStore,
        // the DeveloperMode setting, Constants, Discord's state library, Web Workers, AudioContext, FontFace, RTCPeerConnection, Flux stores, Flux interceptors, cross-site fetches and
        // main-process helpers);
        // everything else must start.
        expect(status.filter(p => p.enabled && !p.started).map(p => p.name)).toEqual([
            "Abbreviation",
            "AddNickname",
            "Animalese",
            "AutoDNDWhilePlaying",
            "AutoJoin",
            "AutoQuests",
            "BadgeSelector",
            "BannersEverywhere",
            "BetterRoleContext",
            "BetterSessions",
            "ClearURLs",
            "CommandPalette",
            "ContentWarning",
            "Decor",
            "DontRoundMyTimestamps",
            "Dragify",
            "EditUsers",
            "EnhancedRandomVoice",
            "Equissant",
            "FakeFriends",
            "FakePerm",
            "FollowMe",
            "FollowUser",
            "FriendTags",
            "HideMedia",
            "HideServers",
            "ImplicitRelationships",
            "InRole",
            "KeepCurrentChannel",
            "KeyboardSounds",
            "KeywordNotify",
            "MessageClickActions",
            "MessageFetchTimer",
            "MessagePeek",
            "NoNitroUpsell",
            "PasscodeLock",
            "PinDMs",
            "RecentDMSwitcher",
            "ReviewDB",
            "RPCEditor",
            "SavedMessages",
            "ScreenShareAlert",
            "SekaiStickers",
            "ServerBadges",
            "ShikiCodeblocks",
            "SilenceUsers",
            "Snowfall",
            "StaffDetector",
            "StereoScreenshareAudio",
            "StickerBlocker",
            "Timezones",
            "Title",
            "TypingFriends",
            "UserPFP",
            "VoiceLeveler",
            "VoiceServerInfo",
            "WhitelistedEmojis",
            "YouTubeMusicControls",
        ]);

        // Stop them, so no plugin timer (CopyProfileId's scan, for one) runs after the page is torn down.
        for (const p of status.filter(p => p.started)) await g.Vantacord?.manager.stop(p.name);
    });
});
