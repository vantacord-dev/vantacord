// SPDX-License-Identifier: GPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";

import { formatTranscript } from "../src/vencord/plugins/aiAssistant.desktop/prompts";
import {
    buildHttpRequest,
    checkRequest,
    normalizeBaseUrl,
    parseCompletion,
} from "../src/vencord/plugins/aiAssistant.desktop/providers";

const files = new Map<string, string>();
vi.mock("fs/promises", () => ({
    mkdir: async () => undefined,
    readFile: async (p: string) => {
        if (!files.has(p)) throw new Error("ENOENT");
        return files.get(p);
    },
    writeFile: async (p: string, data: string) => void files.set(p, data),
    rm: async (p: string) => void files.delete(p),
}));
vi.mock("electron", () => ({
    safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s: string) => Buffer.from(`enc:${s}`),
        decryptString: (b: Buffer) => b.toString().replace(/^enc:/, ""),
    },
}));

const request = (over: Record<string, unknown> = {}) => ({
    provider: "anthropic",
    baseUrl: "",
    model: "",
    system: "sys",
    messages: [{ role: "user", content: "hi" }],
    ...over,
});

describe("AIAssistant requests", () => {
    it("accepts https servers, and http only on this computer", () => {
        expect(normalizeBaseUrl("anthropic", "")).toBe("https://api.anthropic.com");
        expect(normalizeBaseUrl("openai", "https://example.com/v1/")).toBe("https://example.com/v1");
        expect(normalizeBaseUrl("openai", "http://localhost:11434/v1")).toBe("http://localhost:11434/v1");
        for (const bad of [
            "http://example.com",
            "https://u:p@example.com",
            "https://example.com/?x=1",
            "file:///c:/x",
            "nope",
        ])
            expect(() => normalizeBaseUrl("openai", bad), bad).toThrow();
    });

    it("checks everything the page sends", () => {
        expect(checkRequest(request()).model).toBe("claude-opus-5-5");
        expect(() => checkRequest(request({ provider: "other" }))).toThrow(/provider/);
        expect(() => checkRequest(request({ provider: "openai" }))).toThrow(/model/);
        expect(() => checkRequest(request({ messages: [] }))).toThrow(/messages/);
        expect(() => checkRequest(request({ messages: [{ role: "system", content: "x" }] }))).toThrow(/messages/);
        expect(() => checkRequest(request({ messages: [{ role: "assistant", content: "x" }] }))).toThrow(/first/);
    });

    it("builds Anthropic and OpenAI-compatible requests", () => {
        const a = buildHttpRequest(checkRequest(request()), "k");
        const headers = a.init.headers as Record<string, string>;
        expect(a.url).toBe("https://api.anthropic.com/v1/messages");
        expect(headers["x-api-key"]).toBe("k");
        expect(headers["anthropic-version"]).toBe("2026-10-21");
        expect(JSON.parse(a.init.body as string)).toMatchObject({
            model: "claude-opus-5-5",
            system: "sys",
            fallbacks: "default",
        });
        // A proxy gets no beta fields it may not know.
        const proxied = buildHttpRequest(checkRequest(request({ baseUrl: "https://proxy.example" })), "k");
        expect(JSON.parse(proxied.init.body as string).fallbacks).toBeUndefined();

        const o = buildHttpRequest(checkRequest(request({ provider: "openai", model: "m" })), undefined);
        expect(o.url).toBe("https://api.openai.com/v1/chat/completions");
        expect((o.init.headers as Record<string, string>).authorization).toBeUndefined();
        expect(JSON.parse(o.init.body as string).messages[0]).toEqual({ role: "system", content: "sys" });
    });

    it("reads answers, refusals and errors", () => {
        expect(
            parseCompletion("anthropic", 200, {
                model: "m",
                stop_reason: "max_tokens",
                content: [
                    { type: "thinking", thinking: "" },
                    { type: "text", text: "a" },
                    { type: "text", text: "b" },
                ],
            }),
        ).toEqual({ text: "ab", model: "m", truncated: true });
        expect(() =>
            parseCompletion("anthropic", 200, { stop_reason: "refusal", stop_details: { category: "cyber" } }),
        ).toThrow(/declined.*cyber/);
        expect(() => parseCompletion("anthropic", 401, { error: { message: "bad key" } })).toThrow(
            /401: bad key.*API key/,
        );
        expect(
            parseCompletion("openai", 200, { choices: [{ message: { content: "x" }, finish_reason: "stop" }] }).text,
        ).toBe("x");
        expect(() => parseCompletion("openai", 200, {})).toThrow(/could not be read/);
    });

    it("keeps the newest lines when the transcript is too long", () => {
        const at = new Date("2026-01-01T10:00:00Z");
        const long = "x".repeat(160_000);
        const t = formatTranscript([
            { author: "A", timestamp: at, content: long, attachments: [] },
            { author: "B", timestamp: at, content: "hi", attachments: ["a.png"] },
        ]);
        expect(t).toBe("[2026-01-01 10:00] B: hi (attached: a.png)");
    });
});

describe("AIAssistant key storage", () => {
    beforeEach(() => {
        files.clear();
        vi.unstubAllGlobals();
    });

    it("sends a saved key only to the server it was saved for", async () => {
        const native = await import("../src/vencord/plugins/aiAssistant.desktop/native");
        const fetch = vi.fn(async () => new Response(JSON.stringify({ content: [{ type: "text", text: "ok" }] })));
        vi.stubGlobal("fetch", fetch);

        await expect(native.complete(null, request())).rejects.toThrow(/Save an API key/);
        expect(await native.saveKey(null, "anthropic", "", "secret")).toEqual({
            provider: "anthropic",
            baseUrl: "https://api.anthropic.com",
        });
        expect(await native.keyStatus(null)).toEqual({ provider: "anthropic", baseUrl: "https://api.anthropic.com" });
        expect([...files.values()].join()).not.toContain("secret");

        expect((await native.complete(null, request())).text).toBe("ok");
        expect(((fetch.mock.calls[0] as any)[1].headers as Record<string, string>)["x-api-key"]).toBe("secret");

        // Pointing the settings at another server does not take the key along.
        await expect(native.complete(null, request({ baseUrl: "https://evil.example" }))).rejects.toThrow(
            /Save an API key/,
        );
        expect(fetch).toHaveBeenCalledTimes(1);

        await native.removeKey(null);
        expect(await native.keyStatus(null)).toBeNull();
    });
});
