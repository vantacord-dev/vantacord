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
    /** Origins the page plays sound from (media-src). */
    media?: string[];
    /** Origins of stylesheets (style-src), such as Google Fonts. */
    style?: string[];
    /** Origins of font files (font-src). */
    font?: string[];
    /** Pages shown in embedded frames (frame-src). */
    frame?: string[];
    /** Settings holding a server URL the user can change; its origin is allowed for both. */
    urlSettings?: string[];
}

const GITHUB_RAW = "https://raw.githubusercontent.com";
const LOCAL_SOCKET = "ws://127.0.0.1:*";
const GOOGLE_FONTS = { style: ["https://fonts.googleapis.com"], font: ["https://fonts.gstatic.com"] };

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
    Animalese: { connect: [GITHUB_RAW] },
    CursorBuddy: { img: [GITHUB_RAW] },
    FavoriteAnything: { img: ["https://placeholder.nin0.dev"] },
    FontLoader: { connect: ["https://fonts.google.com"], ...GOOGLE_FONTS },
    FriendshipRanks: { img: ["https://equicord.org"] },
    // Fetches the stylesheet and the font files itself; media goes through its main-process helper.
    GifMaker: {
        connect: ["https://fonts.google.com", "https://fonts.googleapis.com", "https://fonts.gstatic.com"],
    },
    GitHubRepos: {
        connect: ["https://api.github.com"],
        img: ["https://cdn.jsdelivr.net", "https://avatars.githubusercontent.com"],
    },
    MessageTranslate: { connect: ["https://translate.googleapis.com"] },
    MusicRichPresence: {
        connect: [
            "https://ws.audioscrobbler.com",
            "https://api.listenbrainz.org",
            "https://musicbrainz.org",
            "https://coverartarchive.org",
            "https://archive.org",
            "https://*.archive.org",
        ],
        urlSettings: ["instanceBaseURL", "instanceAPIBaseUrl"],
    },
    // Both talk only to an overlay app on this computer; the port is a setting.
    OrbolayBridge: { connect: [LOCAL_SOCKET] },
    XSOverlay: { connect: [LOCAL_SOCKET] },
    Quoter: GOOGLE_FONTS,
    SekaiStickers: { connect: [GITHUB_RAW], img: ["https://st.ayaka.one"], font: [GITHUB_RAW] },
    ShowBadgesInChat: { img: ["https://equicord.org", "https://badge.equicord.org"] },
    StickerBlocker: { img: ["https://equicord.org"] },
    TidalEmbeds: { frame: ["https://embed.tidal.com"] },
    Timezones: { connect: ["https://timezone.creations.works"], urlSettings: ["databaseUrl"] },
    TranslatePlus: { connect: ["https://translate.googleapis.com", GITHUB_RAW, "https://aiapi.serversmp.xyz"] },
    TriviaAI: { connect: ["https://openrouter.ai"], urlSettings: ["endpoint"] },
    UserPFP: { connect: ["https://userpfp.github.io"], img: [GITHUB_RAW], urlSettings: ["databaseSource"] },
    WaitForSlot: { connect: [GITHUB_RAW], media: [GITHUB_RAW] },
    MoreCommands: {
        connect: [
            "https://api.thecatapi.com",
            "https://api.thedogapi.com",
            "https://www.reddit.com",
            "https://nekos.best",
        ],
    },
};
