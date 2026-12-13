// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord. Downloads WordBomb's French word lists, French Wikipedia theme words and Groq word
// definitions (Nightcord fetched them from the page, which Discord's CSP blocks). The hosts and URLs are fixed here;
// the page supplies only the search text, the word and your Groq key.

const DICT_URLS = [
    "https://raw.githubusercontent.com/words/an-array-of-french-words/master/index.json",
    "https://raw.githubusercontent.com/nightcordoff/dicofr/refs/heads/main/dico.txt",
] as const;
const WIKI_API = "https://fr.wikipedia.org/w/api.php";
const MAX_TEXT = 20 * 1024 * 1024;

async function text(url: string, init?: RequestInit): Promise<string | null> {
    try {
        const res = await fetch(url, { ...init, redirect: "error" });
        if (!res.ok) return null;
        const body = await res.text();
        return body.length > MAX_TEXT ? null : body;
    } catch {
        return null;
    }
}

/** The two word lists, in DICT_URLS order (null where one failed). */
export function fetchDictionaries(_event: unknown): Promise<(string | null)[]> {
    return Promise.all(DICT_URLS.map(url => text(url)));
}

/** The plain-text extract of the French Wikipedia page that best matches `theme`. */
export async function fetchThemeText(_event: unknown, theme: string): Promise<string | null> {
    if (typeof theme !== "string" || !theme.trim() || theme.length > 200) return null;
    const search = await text(`${WIKI_API}?action=query&list=search&srsearch=${encodeURIComponent(theme)}&utf8=&format=json&srlimit=1`);
    const pageId = Number(search && JSON.parse(search)?.query?.search?.[0]?.pageid);
    if (!Number.isSafeInteger(pageId)) return null;
    const page = await text(`${WIKI_API}?action=query&prop=extracts&explaintext=1&pageids=${pageId}&format=json`);
    const pages = page && JSON.parse(page)?.query?.pages;
    const extract = pages && (Object.values(pages)[0] as { extract?: unknown } | undefined)?.extract;
    return typeof extract === "string" ? extract : null;
}

/** A one-sentence French definition of `word` from Groq, using your key. */
export async function defineWord(_event: unknown, word: string, apiKey: string): Promise<string | null> {
    if (typeof word !== "string" || word.length > 60 || typeof apiKey !== "string" || !apiKey) return null;
    const body = await text("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({
            model: "openai/gpt-oss-20b",
            temperature: 0.7,
            max_tokens: 150,
            messages: [
                {
                    role: "user",
                    content: `Donne une très courte définition (1 phrase simple) pour le mot suivant, en expliquant ce que c'est concrètement, sans donner sa nature grammaticale. Fais-le obligatoirement en français. Mot: "${word}"`,
                },
            ],
        }),
    });
    const content = body && JSON.parse(body)?.choices?.[0]?.message?.content;
    return typeof content === "string" ? content.trim() : null;
}
