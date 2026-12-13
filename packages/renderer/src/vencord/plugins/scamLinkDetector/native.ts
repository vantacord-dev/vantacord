// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord. Downloads the Discord AntiScam link list for ScamLinkDetector (Illegalcord fetched it
// from the page, which Discord's CSP blocks). The URL is fixed; the page cannot choose it.

const SCAM_LIST_URL = "https://raw.githubusercontent.com/Discord-AntiScam/scam-links/main/list.txt";

export async function fetchScamList(_event: unknown): Promise<string | null> {
    try {
        const res = await fetch(SCAM_LIST_URL, { redirect: "error" });
        return res.ok ? await res.text() : null;
    } catch {
        return null;
    }
}
