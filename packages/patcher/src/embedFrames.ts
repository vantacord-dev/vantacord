// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: the main-process half of the BetterYouTubeEmbeds and FixSpotifyEmbeds plugins, after Vencord's
// src/plugins/betterYoutubeEmbeds.desktop/native.ts and src/plugins/fixSpotifyEmbeds.desktop/native.ts (7d6d15f).
// Plugin code never runs here: this module runs two fixed, bundled scripts in YouTube embed frames and sets the volume
// in Spotify embed frames inside Discord's pages, only while the matching plugin is on.

import type { App, HeadersReceivedResponse, OnHeadersReceivedListenerDetails, Session, WebFrameMain } from "electron";

import { type JsonObject, type Logger, PLUGIN_PAGE_SOURCES } from "@vantacord/shared";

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

export interface Sources {
    frame: string[];
    connect: string[];
    img: string[];
    media: string[];
    style: string[];
    font: string[];
}

/** The policy directive of each kind of source. */
const DIRECTIVES: Record<keyof Sources, string> = {
    frame: "frame-src",
    connect: "connect-src",
    img: "img-src",
    media: "media-src",
    style: "style-src",
    font: "font-src",
};
const KINDS = Object.keys(DIRECTIVES) as (keyof Sources)[];

/** The https origin of a setting's URL, or null when it is not an https URL. */
function httpsOrigin(value: unknown): string | null {
    if (typeof value !== "string") return null;
    try {
        const url = new URL(value);
        return url.protocol === "https:" ? url.origin : null;
    } catch {
        return null;
    }
}

/** What Discord's page needs beyond its own policy: the YouTube fallback frame and enabled plugins' hosts. */
export function pageSources(settings: JsonObject): Sources {
    const sources: Sources = { frame: [], connect: [], img: [], media: [], style: [], font: [] };
    if (youtubeFeature(settings, "fixBlockedEmbeds")) sources.frame.push(NOCOOKIE_FRAME_SOURCE);
    for (const [name, wanted] of Object.entries(PLUGIN_PAGE_SOURCES)) {
        const plugin = plugins(settings)[name];
        if (plugin?.["enabled"] !== true) continue;
        for (const kind of KINDS) sources[kind].push(...(wanted[kind] ?? []));
        for (const key of wanted.urlSettings ?? []) {
            const origin = httpsOrigin(plugin[key]);
            if (!origin) continue;
            sources.connect.push(origin);
            sources.img.push(origin);
        }
    }
    return sources;
}

/** Adds `sources` to the `directive` of every Content-Security-Policy header that has that directive. */
export function addSources(headers: Record<string, string | string[]>, directive: string, sources: string[]): void {
    if (!sources.length) return;
    const name = new RegExp(`^\\s*${directive}\\s`, "i");
    for (const key of Object.keys(headers)) {
        if (key.toLowerCase() !== "content-security-policy") continue;
        const value = headers[key] ?? [];
        headers[key] = (Array.isArray(value) ? value : [value]).map(policy =>
            policy
                .split(";")
                .map(part => {
                    if (!name.test(part)) return part;
                    const have = part.trim().split(/\s+/);
                    const missing = sources.filter(source => !have.includes(source));
                    return missing.length ? `${part} ${[...new Set(missing)].join(" ")}` : part;
                })
                .join(";"),
        );
    }
}

type HeadersListener = (
    details: OnHeadersReceivedListenerDetails,
    callback: (response: HeadersReceivedResponse) => void,
) => void;

/**
 * Adds `sources()` to the policy of Discord's pages. Electron keeps one header listener per session, so a
 * listener set later (Discord sets one for crash reports) is chained before this one instead of replacing it.
 * shortcut: a later listener's URL filter is ignored, so it sees every response; fine for Discord's two (every URL).
 */
export function allowPageSources(session: Pick<Session, "webRequest">, sources: () => Sources): void {
    const { webRequest } = session;
    let other: HeadersListener | null = null;
    webRequest.onHeadersReceived((details, callback) => {
        const finish = (response: HeadersReceivedResponse = {}) => {
            const headers = response.responseHeaders ?? details.responseHeaders;
            if (!response.cancel && headers && details.resourceType === "mainFrame" && isDiscordUrl(details.url)) {
                const wanted = sources();
                for (const kind of KINDS) addSources(headers, DIRECTIVES[kind], wanted[kind]);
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
    // Read on each page load, so a plugin switched on takes effect at the next reload.
    void app.whenReady().then(() => {
        allowPageSources(defaultSession(), () => pageSources(settings.get()));
        const extra = Object.values(pageSources(settings.get())).flat();
        log.info(`Discord's page policy also allows: ${[...new Set(extra)].join(" ") || "nothing extra"}`);
    });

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
