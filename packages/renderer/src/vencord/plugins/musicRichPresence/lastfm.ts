// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/plugins/musicRichPresence/lastfm.ts at 6955774; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";

import { ScrobblerBackend, settings, TrackData } from ".";


const enum LastFmError {
    // User has activity set to private
    LoginRequired = 17
}

let unusableUserApiKey: string | null = null;

const logger = new Logger("MusicRichPresence/LastFM");

const url = (path: string) => `https://www.last.fm${path}`;

// Vantacord: the last.fm page scraper was removed. It sent copied browser headers and cookies to get past
// last.fm's bot protection. Last.fm needs your own API key here; ListenBrainz needs none.

async function getRecentTracks(apiKey: string) {
    const params = new URLSearchParams({
        method: "user.getrecenttracks",
        api_key: apiKey,
        user: settings.store.username!,
        limit: "1",
        format: "json"
    });

    return await fetch(`https://ws.audioscrobbler.com/2.0/?${params}`);
}

async function isKeyError(res: Response) {
    if (res.status === 429) return true;
    if (res.status === 403) {
        const json = await res.json().catch(() => null);
        if (json?.error !== LastFmError.LoginRequired) return true;
    }
    return false;
}

async function responseToTrackData(res: Response) {
    const json = await res.json();
    if (json.error) {
        logger.error("Error from Last.fm API", `${json.error}: ${json.message}`);
        return null;
    }

    const trackData = json.recenttracks?.track[0];

    if (!trackData?.["@attr"]?.nowplaying)
        return null;

    // why does the json api have xml structure
    return {
        name: trackData.name || "Unknown",
        album: trackData.album["#text"],
        artist: trackData.artist["#text"] || "Unknown",
        trackURL: trackData.url,
        artistURL: trackData.artist["#text"] ? url(`/music/${encodeURIComponent(trackData.artist["#text"])}`) : undefined,
        albumURL: url(`/music/${encodeURIComponent(trackData.artist["#text"])}/${encodeURIComponent(trackData.album["#text"])}`),
        imageURL: trackData.image?.find((x: any) => x.size === "large")?.["#text"]
    } as TrackData;
}

export const LastFMScrobbler: ScrobblerBackend = {
    name: "Last.FM",
    id: "lastfm",

    async fetchTrackData(): Promise<TrackData | null> {
        logger.debug("Fetching recent tracks from Last.FM");
        try {
            if (settings.store.apiKey && settings.store.apiKey !== unusableUserApiKey) {
                const res = await getRecentTracks(settings.store.apiKey);
                if (!await isKeyError(res))
                    return responseToTrackData(res);

                unusableUserApiKey = settings.store.apiKey;
                logger.debug("User API key is unusable");
            }

            return null;
        } catch (e) {
            logger.error("Failed to query Last.FM API", e);
            // will clear the rich presence if API fails
            return null;
        }
    },

    getUserURL(username: string): string {
        return url(`/user/${username}`);
    }
};
