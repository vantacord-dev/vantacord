// SPDX-License-Identifier: GPL-3.0-or-later

/**
 * Hosts that plugins contact from Discord's page itself. Discord's Content-Security-Policy lists only its own
 * hosts, so the main process adds these to it for plugins that are on (see packages/patcher/src/embedFrames.ts).
 * Plugins whose requests go through main-process helpers are not listed: the page never contacts those hosts.
 */
export interface PageSources {
    /** Origins the page fetches from (connect-src). */
    connect?: string[];
    /** Origins the page shows images from (img-src). */
    img?: string[];
    /** Settings holding a server URL the user can change; its origin is allowed for both. */
    urlSettings?: string[];
}

export const PLUGIN_PAGE_SOURCES: Record<string, PageSources> = {
    // DeepL and Kagi go through Translate's main-process helpers; only Google is fetched from the page.
    Translate: { connect: ["https://translate-pa.googleapis.com"] },
    ReviewDB: { connect: ["https://manti.vendicated.dev"], urlSettings: ["serverUrl"] },
    Decor: {
        connect: ["https://decor.fieryflames.dev"],
        img: ["https://ugc.decor.fieryflames.dev"],
        urlSettings: ["serverUrl", "cdnUrl"],
    },
    // Talks only to the YouTube Music desktop app's API on this computer; its port is a setting.
    YouTubeMusicControls: {
        connect: ["http://127.0.0.1:*", "https://127.0.0.1:*", "ws://127.0.0.1:*", "wss://127.0.0.1:*"],
        img: ["https://yt3.googleusercontent.com", "https://lh3.googleusercontent.com"],
    },
    ClearURLs: { connect: ["https://raw.githubusercontent.com"] },
    ReactErrorDecoder: { connect: ["https://raw.githubusercontent.com"] },
    Dearrow: { connect: ["https://sponsor.ajay.app"], img: ["https://dearrow-thumb.ajay.app"] },
    USRBG: { connect: ["https://usrbg.is-hardly.online"], img: ["https://usrbg.is-hardly.online"] },
    MoreCommands: {
        connect: [
            "https://api.thecatapi.com",
            "https://api.thedogapi.com",
            "https://www.reddit.com",
            "https://nekos.best",
        ],
    },
};
