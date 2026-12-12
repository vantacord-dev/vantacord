// SPDX-License-Identifier: GPL-3.0-or-later

// AIAssistant's requests, written for Vantacord. Plain functions with no Electron imports, so the
// main-process helper (native.ts) and the tests share them. Raw HTTPS keeps third-party code out of
// Discord's main process.

export type Provider = "anthropic" | "openai";

export const DEFAULT_BASE_URL: Record<Provider, string> = {
    anthropic: "https://api.anthropic.com",
    openai: "https://api.openai.com/v1",
};
export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
const ANTHROPIC_VERSION = "2026-10-21";
// Anthropic models that accept server-side fallbacks: a declined request is retried on a suitable model.
const FALLBACK_MODELS = new Set(["claude-fable-5-2", "claude-fable-5-1", "claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5"]);
const MAX_TOKENS = 16000;
const MAX_MESSAGES = 50;
const MAX_TEXT = 200_000;

export interface ChatMessage {
    role: "user" | "assistant";
    content: string;
}

export interface CompletionRequest {
    provider: Provider;
    baseUrl: string;
    model: string;
    system: string;
    messages: ChatMessage[];
}

export interface Completion {
    text: string;
    model: string;
    /** The answer reached the length limit and is cut off. */
    truncated: boolean;
}

export function isProvider(value: unknown): value is Provider {
    return value === "anthropic" || value === "openai";
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** A server on this computer, which may run without a key (local OpenAI-compatible servers). */
export function isLocalUrl(baseUrl: string): boolean {
    return LOCAL_HOSTS.has(new URL(baseUrl).hostname);
}

/** https only (http only for this computer), no credentials, query or fragment; no trailing slash. */
export function normalizeBaseUrl(provider: Provider, raw: unknown): string {
    if (raw !== undefined && typeof raw !== "string") throw new Error("The server address must be text.");
    const text = raw?.trim() || DEFAULT_BASE_URL[provider];
    let url: URL;
    try {
        url = new URL(text);
    } catch {
        throw new Error(`"${text}" is not a valid server address.`);
    }
    const local = LOCAL_HOSTS.has(url.hostname);
    if (url.protocol !== "https:" && !(url.protocol === "http:" && local))
        throw new Error("The server address must use https:// (http:// only for this computer).");
    if (url.username || url.password || url.search || url.hash)
        throw new Error("The server address cannot contain a user name, password, query or fragment.");
    return (url.origin + url.pathname).replace(/\/+$/, "");
}

/** Checks a request from the page: the main process trusts none of it. */
export function checkRequest(raw: unknown): CompletionRequest {
    if (!raw || typeof raw !== "object") throw new Error("Invalid request.");
    const r = raw as Record<string, unknown>;
    if (!isProvider(r.provider)) throw new Error("Unknown provider.");
    const baseUrl = normalizeBaseUrl(r.provider, r.baseUrl);
    const model = typeof r.model === "string" && r.model.trim() ? r.model.trim() : r.provider === "anthropic" ? DEFAULT_ANTHROPIC_MODEL : "";
    if (!model || model.length > 200) throw new Error("Choose a model in the AIAssistant settings.");
    if (typeof r.system !== "string" || r.system.length > MAX_TEXT) throw new Error("Invalid instructions.");
    if (!Array.isArray(r.messages) || r.messages.length === 0 || r.messages.length > MAX_MESSAGES)
        throw new Error("Invalid messages.");
    const messages = r.messages.map((m: unknown) => {
        const { role, content } = (m ?? {}) as Record<string, unknown>;
        if ((role !== "user" && role !== "assistant") || typeof content !== "string" || !content || content.length > MAX_TEXT)
            throw new Error("Invalid messages.");
        return { role, content } as ChatMessage;
    });
    if (messages[0]?.role !== "user") throw new Error("The first message must be the user's.");
    return { provider: r.provider, baseUrl, model, system: r.system, messages };
}

export function buildHttpRequest(req: CompletionRequest, key: string | undefined): { url: string; init: RequestInit } {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (req.provider === "anthropic") {
        headers["anthropic-version"] = ANTHROPIC_VERSION;
        if (key) headers["x-api-key"] = key;
        const body: Record<string, unknown> = {
            model: req.model,
            max_tokens: MAX_TOKENS,
            system: req.system,
            messages: req.messages,
        };
        // Only Anthropic's own server is known to accept this beta; proxies may reject it.
        if (req.baseUrl === DEFAULT_BASE_URL.anthropic && FALLBACK_MODELS.has(req.model)) {
            headers["anthropic-beta"] = "server-side-fallback-2026-07-01";
            body.fallbacks = "default";
        }
        return { url: `${req.baseUrl}/v1/messages`, init: { method: "POST", headers, body: JSON.stringify(body) } };
    }
    if (key) headers.authorization = `Bearer ${key}`;
    const body = { model: req.model, messages: [{ role: "system", content: req.system }, ...req.messages] };
    return { url: `${req.baseUrl}/chat/completions`, init: { method: "POST", headers, body: JSON.stringify(body) } };
}

function errorMessage(body: unknown): string | undefined {
    const message = (body as { error?: { message?: unknown } } | null)?.error?.message;
    return typeof message === "string" ? message.slice(0, 300) : undefined;
}

export function parseCompletion(provider: Provider, status: number, body: unknown): Completion {
    if (status < 200 || status >= 300) {
        const hint = status === 401 || status === 403 ? " Check the API key." : status === 429 ? " Try again later." : "";
        throw new Error(`The server answered ${status}: ${errorMessage(body) ?? "no details"}.${hint}`);
    }
    const b = (body ?? {}) as Record<string, any>;
    if (provider === "anthropic") {
        if (b.stop_reason === "refusal") {
            const category = b.stop_details?.category;
            throw new Error(`The model declined this request${typeof category === "string" ? ` (${category})` : ""}.`);
        }
        if (!Array.isArray(b.content)) throw new Error("The server's answer could not be read.");
        const text = b.content
            .filter((c: any) => c?.type === "text" && typeof c.text === "string")
            .map((c: any) => c.text)
            .join("");
        return { text, model: String(b.model ?? ""), truncated: b.stop_reason === "max_tokens" };
    }
    const choice = Array.isArray(b.choices) ? b.choices[0] : undefined;
    if (choice?.finish_reason === "content_filter") throw new Error("The model declined this request.");
    const text = choice?.message?.content;
    if (typeof text !== "string") throw new Error("The server's answer could not be read.");
    return { text, model: String(b.model ?? ""), truncated: choice.finish_reason === "length" };
}
