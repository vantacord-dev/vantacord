// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Equicord (https://github.com/Equicord/Equicord) src/equicordplugins/songLink.desktop/native.ts at 978d3316; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 nin0
 * SPDX-License-Identifier: GPL-3.0-or-later
 */


type SongLinkResult = {
    info?: {
        title: string;
        artist: string;
    };
    links: {
        [platform: string]: {
            url: string;
            nativeUri?: string;
        };
    };
};

export async function getTrackData(_: unknown, trackURL: string, userCountry = "US"): Promise<SongLinkResult> {
    const url = new URL("https://api.song.link/v1-alpha.1/links");
    url.searchParams.set("url", trackURL);
    url.searchParams.set("userCountry", userCountry);
    const raw = await fetch(url.toString()).then(u => u.json());
    const [, entry]: any = Object.entries(raw.entitiesByUniqueId)
        .find(([key]) => !key.includes("YOUTUBE")) || [];
    const possibleTrackInfo = entry
        ? { title: (entry.title as string), artist: (entry.artistName as string) }
        : null;
    return {
        // @ts-ignore
        info: possibleTrackInfo,
        links: Object.fromEntries(Object.entries<any>(raw.linksByPlatform).map(([name, data]) => [name, {
            url: data.url,
            nativeUri: data.nativeAppUriDesktop
        }]))
    };
}
