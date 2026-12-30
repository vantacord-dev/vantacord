// SPDX-License-Identifier: GPL-3.0-or-later

import type { HeadersReceivedResponse, OnHeadersReceivedListenerDetails } from "electron";
import { describe, expect, it, vi } from "vitest";

import { fetchAttachment } from "../../renderer/src/vencord/plugins/favoriteAnything/native";
import { fetchMedia } from "../../renderer/src/vencord/plugins/gifMaker/native";
import { fetchApi } from "../../renderer/src/vencord/plugins/gifProviderSwitcher/native";
import { fetchAsset } from "../../renderer/src/vencord/plugins/shikiCodeblocks.desktop/native";
import {
    addSources,
    allowPageSources,
    NOCOOKIE_FRAME_SOURCE,
    pageSources,
    spotifyVolume,
    youtubeFeature,
} from "../src/embedFrames";

type Listener = (d: OnHeadersReceivedListenerDetails, cb: (r: HeadersReceivedResponse) => void) => void;
const POLICY = "default-src 'self'; frame-src https://www.youtube.com/embed/; img-src 'self'; connect-src 'self'";

describe("embed frames", () => {
    it("read the plugins' settings, with their defaults", () => {
        expect(youtubeFeature({ plugins: { BetterYouTubeEmbeds: { enabled: true } } }, "blockAds")).toBe(true);
        expect(
            youtubeFeature({ plugins: { BetterYouTubeEmbeds: { enabled: true, blockAds: false } } }, "blockAds"),
        ).toBe(false);
        expect(youtubeFeature({}, "fixBlockedEmbeds")).toBe(false);
        expect(spotifyVolume({ plugins: { FixSpotifyEmbeds: { enabled: true } } })).toBe(0.1);
        expect(spotifyVolume({ plugins: { FixSpotifyEmbeds: { enabled: true, volume: 250 } } })).toBe(1);
        expect(spotifyVolume({ plugins: { FixSpotifyEmbeds: { enabled: false, volume: 50 } } })).toBeNull();
    });

    it("add only the nocookie frame source to Discord's policy", () => {
        const headers: Record<string, string | string[]> = {
            "Content-Security-Policy": [POLICY],
            "X-Other": ["frame-src x"],
        };
        addSources(headers, "frame-src", [NOCOOKIE_FRAME_SOURCE]);
        addSources(headers, "frame-src", [NOCOOKIE_FRAME_SOURCE]);
        expect(headers["Content-Security-Policy"]).toEqual([
            `default-src 'self'; frame-src https://www.youtube.com/embed/ ${NOCOOKIE_FRAME_SOURCE}; img-src 'self'; connect-src 'self'`,
        ]);
        expect(headers["X-Other"]).toEqual(["frame-src x"]);
    });

    it("allow the hosts of enabled plugins only, and an https server the user set", () => {
        const sources = pageSources({
            plugins: {
                Translate: { enabled: true },
                MoreCommands: { enabled: false },
                ReviewDB: { enabled: true, serverUrl: "https://reviews.example.org/api/reviewdb" },
                Decor: { enabled: true, serverUrl: "http://plain.example.org", cdnUrl: "not a url" },
            },
        });
        expect(sources.frame).toEqual([]);
        expect(sources.connect).toEqual([
            "https://translate-pa.googleapis.com",
            "https://manti.vendicated.dev",
            "https://reviews.example.org",
            "https://decor.fieryflames.dev",
        ]);
        expect(sources.connect).not.toContain("https://nekos.best");
        expect(sources.img).toEqual(["https://reviews.example.org", "https://ugc.decor.fieryflames.dev"]);
        const fonts = pageSources({ plugins: { FontLoader: { enabled: true }, TidalEmbeds: { enabled: true } } });
        expect(fonts.style).toEqual(["https://fonts.googleapis.com"]);
        expect(fonts.font).toEqual(["https://fonts.gstatic.com"]);
        expect(fonts.frame).toEqual(["https://embed.tidal.com"]);
    });

    it("chain a header listener Discord sets later instead of dropping either", () => {
        let installed: Listener | undefined;
        const webRequest = { onHeadersReceived: vi.fn((l: Listener) => void (installed = l)) };
        allowPageSources({ webRequest } as never, () => ({
            frame: [NOCOOKIE_FRAME_SOURCE],
            connect: ["https://nekos.best"],
            img: [],
            media: [],
            style: [],
            font: [],
        }));
        // Discord's crash reporter adds a header to every response.
        (webRequest.onHeadersReceived as unknown as (l: Listener) => void)((details, cb) =>
            cb({ responseHeaders: { ...details.responseHeaders, "Document-Policy": ["js-profiling"] } }),
        );
        const respond = (url: string, resourceType: string) => {
            let result: HeadersReceivedResponse | undefined;
            if (!installed) throw new Error("No listener was installed");
            installed(
                { url, resourceType, responseHeaders: { "content-security-policy": [POLICY] } } as never,
                r => (result = r),
            );
            return result?.responseHeaders ?? {};
        };
        const page = respond("https://discord.com/channels/@me", "mainFrame");
        expect(page["Document-Policy"]).toEqual(["js-profiling"]);
        expect(String(page["content-security-policy"])).toContain(NOCOOKIE_FRAME_SOURCE);
        expect(String(page["content-security-policy"])).toContain("connect-src 'self' https://nekos.best");
        expect(String(respond("https://example.com/", "mainFrame")["content-security-policy"])).not.toContain(
            NOCOOKIE_FRAME_SOURCE,
        );
        expect(String(respond("https://discord.com/x.js", "script")["content-security-policy"])).not.toContain(
            NOCOOKIE_FRAME_SOURCE,
        );
    });
});

describe("network helpers refuse what they are not for", () => {
    it("ShikiCodeblocks loads JSON from its two hosts only", async () => {
        await expect(fetchAsset({} as never, "https://evil.example/x.json")).rejects.toThrow(/Only JSON files/);
        await expect(fetchAsset({} as never, "http://cdn.jsdelivr.net/x.json")).rejects.toThrow(/Only JSON files/);
        await expect(fetchAsset({} as never, "https://cdn.jsdelivr.net/x.js")).rejects.toThrow(/Only JSON files/);
    });

    it("FavoriteAnything and GifMaker fetch from their listed media hosts only", async () => {
        for (const url of [
            "https://evil.example/a.gif",
            "http://127.0.0.1/a",
            "https://cdn.discordapp.com.evil.example/a",
        ]) {
            await expect(fetchAttachment({}, { url } as never)).rejects.toThrow(/Invalid URL/);
            await expect(fetchMedia({}, url)).rejects.toThrow(/Invalid URL/);
        }
    });

    it("GifProviderSwitcher calls only the two GIF APIs", async () => {
        await expect(fetchApi({} as never, "other", "/search", {})).rejects.toThrow(/Unknown GIF provider/);
        await expect(fetchApi({} as never, "tenor", "/../x?y", {})).rejects.toThrow(/Invalid API path/);
        await expect(fetchApi({} as never, "giphy", "/gifs/search", { q: 1 })).rejects.toThrow(
            /Invalid API parameters/,
        );
    });
});
