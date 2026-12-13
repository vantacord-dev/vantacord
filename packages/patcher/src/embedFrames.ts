// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: the main-process half of the BetterYouTubeEmbeds and FixSpotifyEmbeds plugins, after Vencord's
// src/plugins/betterYoutubeEmbeds.desktop/native.ts and src/plugins/fixSpotifyEmbeds.desktop/native.ts (7d6d15f).
// Plugin code never runs here: this module runs two fixed, bundled scripts in YouTube embed frames and sets the volume
// in Spotify embed frames inside Discord's pages, only while the matching plugin is on.

import type { App, HeadersReceivedResponse, OnHeadersReceivedListenerDetails, Session, WebFrameMain } from "electron";

import type { JsonObject, Logger } from "@vantacord/shared";

import { isDiscordUrl } from "./browserWindow";
import playerFilter from "./embeds/playerFilter.js?raw";
import recoverEmbed from "./embeds/recoverEmbed.js?raw";
import type { SettingsStore } from "./settings";

const YOUTUBE_EMBED = /^https:\/\/www\.youtube(?:-nocookie)?\.com\/embed\//;
const YOUTUBE_VIDEO_EMBED = new RegExp(`${YOUTUBE_EMBED.source}[\\w-]{11}(?:[?#]|$)`);
const SPOTIFY_EMBED = "https://open.spotify.com/embed/";
/** Where recoverEmbed.js sends videos YouTube refuses to embed; Discord's CSP does not list it. */
export const NOCOOKIE_FRAME_SOURCE = "https://www.youtube-nocookie.com/embed/";

type Plugins = Record<string, Record<string, unknown> | undefined>;
const plugins = (settings: JsonObject) => (settings["plugins"] ?? {}) as Plugins;

/** Whether a BetterYouTubeEmbeds feature is on; both default to on, as in the plugin's settings. */
export function youtubeFeature(settings: JsonObject, feature: "fixBlockedEmbeds" | "blockAds"): boolean {
    const plugin = plugins(settings)["BetterYouTubeEmbeds"];
    return plugin?.["enabled"] === true && plugin[feature] !== false;
}

/** The Spotify embed volume (0–1) while FixSpotifyEmbeds is on, otherwise null. */
export function spotifyVolume(settings: JsonObject): number | null {
    const plugin = plugins(settings)["FixSpotifyEmbeds"];
    if (plugin?.["enabled"] !== true) return null;
    const volume = typeof plugin["volume"] === "number" ? plugin["volume"] : 10;
    return Math.min(Math.max(volume, 0), 100) / 100;
}

/** Adds `source` to the frame-src directive of every Content-Security-Policy header. */
export function allowFrameSource(headers: Record<string, string | string[]>, source: string): void {
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() !== "content-security-policy") continue;
        const value = headers[key] ?? [];
        headers[key] = (Array.isArray(value) ? value : [value]).map(policy =>
            policy
                .split(";")
                .map(part => (/^\s*frame-src\s/i.test(part) && !part.includes(source) ? `${part} ${source}` : part))
                .join(";"),
        );
    }
}

type HeadersListener = (
    details: OnHeadersReceivedListenerDetails,
    callback: (response: HeadersReceivedResponse) => void,
) => void;

/**
 * Lets the YouTube fallback frame load in Discord's pages. Electron keeps one header listener per session, so a
 * listener set later (Discord sets one for crash reports) is chained before this one instead of replacing it.
 * shortcut: a later listener's URL filter is ignored, so it sees every response; fine for Discord's two (every URL).
 */
export function allowNocookieFrames(session: Pick<Session, "webRequest">): void {
    const { webRequest } = session;
    let other: HeadersListener | null = null;
    webRequest.onHeadersReceived((details, callback) => {
        const finish = (response: HeadersReceivedResponse = {}) => {
            const headers = response.responseHeaders ?? details.responseHeaders;
            if (!response.cancel && headers && details.resourceType === "mainFrame" && isDiscordUrl(details.url)) {
                allowFrameSource(headers, NOCOOKIE_FRAME_SOURCE);
                response = { ...response, responseHeaders: headers };
            }
            callback(response);
        };
        if (other) other(details, finish);
        else finish();
    });
    webRequest.onHeadersReceived = ((filterOrListener: unknown, listener?: HeadersListener | null) => {
        other = typeof filterOrListener === "function" ? (filterOrListener as HeadersListener) : (listener ?? null);
    }) as typeof webRequest.onHeadersReceived;
}

function run(frame: WebFrameMain, script: string, log: Logger): void {
    frame.executeJavaScript(script).catch(error => {
        if (!frame.detached) log.error("An embed script failed", error);
    });
}

const volumeScript = (volume: number) => `
    globalThis._vcVolume = ${volume};
    if (!globalThis._vcVolumePatched) {
        globalThis._vcVolumePatched = true;
        const original = Audio.prototype.play;
        Audio.prototype.play = function() {
            this.volume = globalThis._vcVolume;
            return original.apply(this, arguments);
        };
    }
`;

export function watchEmbedFrames(
    app: Pick<App, "on" | "whenReady">,
    webFrame: { fromId(processId: number, routingId: number): WebFrameMain | undefined | null },
    defaultSession: () => Pick<Session, "webRequest">,
    settings: Pick<SettingsStore, "get" | "onChange">,
    log: Logger,
): void {
    // Read once at start-up, as in Vencord: the plugin's setting says changing it needs a restart.
    if (youtubeFeature(settings.get(), "fixBlockedEmbeds")) {
        void app.whenReady().then(() => {
            allowNocookieFrames(defaultSession());
            log.info(`BetterYouTubeEmbeds: ${NOCOOKIE_FRAME_SOURCE} allowed as a frame source in Discord's pages`);
        });
    }

    const spotifyFrames = new Set<WebFrameMain>();
    settings.onChange(next => {
        const volume = spotifyVolume(next);
        for (const frame of spotifyFrames) {
            if (frame.detached) spotifyFrames.delete(frame);
            else if (volume !== null) run(frame, volumeScript(volume), log);
        }
    });

    app.on("web-contents-created", (_event, contents) => {
        const inDiscord = () => isDiscordUrl(contents.getURL());
        contents.on("did-frame-finish-load", (_e, isMainFrame, processId, routingId) => {
            if (isMainFrame || !inDiscord() || !youtubeFeature(settings.get(), "fixBlockedEmbeds")) return;
            const frame = webFrame.fromId(processId, routingId);
            if (frame && YOUTUBE_VIDEO_EMBED.test(frame.url)) run(frame, recoverEmbed, log);
        });
        contents.on("frame-created", (_e, { frame }) => {
            frame?.once("dom-ready", () => {
                if (frame.detached || !inDiscord()) return;
                const current = settings.get();
                if (frame.url.startsWith(SPOTIFY_EMBED)) {
                    spotifyFrames.add(frame);
                    const volume = spotifyVolume(current);
                    if (volume !== null) run(frame, volumeScript(volume), log);
                } else if (youtubeFeature(current, "blockAds")) {
                    if (YOUTUBE_EMBED.test(frame.url)) run(frame, playerFilter, log);
                    else if (frame.parent && YOUTUBE_EMBED.test(frame.parent.url)) run(frame.parent, playerFilter, log);
                }
            });
        });
    });
}
