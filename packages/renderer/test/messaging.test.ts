// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";

import type { MessageObject } from "../src/core/messageEvents";
import { handlePreSend } from "../src/core/messageEvents";
import { expandIntl, intlHash, xxhash64 } from "../src/core/patcher/intl";
import { canonicalizeMatch } from "../src/core/patcher/source";
import { PluginManager, validatePlugin } from "../src/core/plugins";
import { memoryBackend, SettingsStore } from "../src/core/settings";
import copyEmojiMarkdown, { getEmojiMarkdown } from "../src/plugins/copyEmojiMarkdown";
import messageEventsApi from "../src/plugins/messageEventsApi";
import noReplyMention from "../src/plugins/noReplyMention";
import normalizeMessageLinks from "../src/plugins/normalizeMessageLinks";
import revealAllSpoilers from "../src/plugins/revealAllSpoilers";
import unindent from "../src/plugins/unindent";
import unsuppressEmbeds from "../src/plugins/unsuppressEmbeds";

const message = (content: string): MessageObject => ({
    content,
    validNonShortcutEmojis: [],
    invalidEmojis: [],
    tts: false,
});

describe("intl keys", () => {
    it("hashes with xxHash64 like Discord's bundle", () => {
        const bytes = (s: string) => new TextEncoder().encode(s);
        expect(xxhash64(bytes(""))).toBe(0xef46db3751d8e999n);
        expect(xxhash64(bytes("abc"))).toBe(0x44bc2cf5ad770999n);
        expect(xxhash64(bytes("Nobody inspects the spammish repetition"))).toBe(0xfbcea83c8a378bf1n);
        // Seen as ".VWV0y5" in Discord's web bundle (2026-12-12).
        expect(intlHash("PROFILE_USER_BADGES")).toBe("VWV0y5");
    });

    it("expands placeholders in finds and matches", () => {
        expect(expandIntl("#{intl::PROFILE_USER_BADGES}", false)).toBe(".VWV0y5");
        expect(expandIntl("#{intl::1ab+c::raw}", false)).toBe('["1ab+c"]');
        const match = canonicalizeMatch(/#{intl::PROFILE_USER_BADGES},(\i)/) as RegExp;
        expect(match.test("x.VWV0y5,a")).toBe(true);
        expect((canonicalizeMatch(/#{intl::1ab+c::raw}/) as RegExp).test('t["1ab+c"]')).toBe(true);
        expect(expandIntl('"#{intl::PROFILE_USER_BADGES::hash}":', false)).toBe('"VWV0y5":');
        expect(expandIntl("#{intl::PROFILE_USER_BADGES::hash}", true)).toBe("VWV0y5");
    });
});

describe("message events", () => {
    it("lets listeners change or cancel a message, and survives a broken one", async () => {
        const manager = new PluginManager(new SettingsStore(memoryBackend()));
        manager.register(messageEventsApi);
        manager.register(unindent);
        manager.register({
            name: "Canceller",
            description: "x",
            authors: ["x"],
            dependencies: ["MessageEventsAPI"],
            required: true,
            onBeforeMessageSend(_channel, msg) {
                if (msg.content === "stop") return { cancel: true };
                if (msg.content === "boom") throw new Error("broken listener");
                return undefined;
            },
            start() {},
            stop() {},
        });
        await manager.setEnabled("Unindent", true);
        await manager.startAll();

        const msg = message("```js\n    a\n      b\n```");
        expect(await handlePreSend("1", msg, {}, {})).toBe(false);
        expect(msg.content).toBe("```js\na\n  b\n```");
        expect(await handlePreSend("1", message("stop"), {}, {})).toBe(true);
        vi.spyOn(console, "error").mockImplementation(() => {});
        expect(await handlePreSend("1", message("boom"), {}, {})).toBe(false);

        await manager.stop("Canceller");
        expect(await handlePreSend("1", message("stop"), {}, {})).toBe(false);
    });

    it("needs the MessageEventsAPI dependency for message hooks", () => {
        expect(
            validatePlugin({
                name: "X",
                description: "x",
                authors: ["x"],
                dependencies: [],
                required: false,
                onBeforeMessageSend() {},
                start() {},
                stop() {},
            }),
        ).toEqual(["onBeforeMessageSend need the MessageEventsAPI dependency"]);
    });
});

describe("ported plugins", () => {
    it("are valid definitions", () => {
        for (const p of [
            messageEventsApi,
            unindent,
            noReplyMention,
            revealAllSpoilers,
            normalizeMessageLinks,
            unsuppressEmbeds,
            copyEmojiMarkdown,
        ])
            expect(validatePlugin(p), p.name).toEqual([]);
    });

    it("Unindent trims the common indentation", () => {
        expect(unindent.unindent("    a\n\tb\n      c")).toBe("a\nb\n  c");
        expect(unindent.unindent("a\n  b")).toBe("a\n  b");
        const msg = message("x `inline` ```\n  one\n  two```");
        unindent.unindentMsg(msg);
        expect(msg.content).toBe("x `inline` ```\none\ntwo```\n");
    });

    it("NormalizeMessageLinks strips ptb and canary", () => {
        expect(normalizeMessageLinks.normalizeHost("ptb.discord.com")).toBe("discord.com");
        expect(normalizeMessageLinks.normalizeHost("canary.discord.com")).toBe("discord.com");
        expect(normalizeMessageLinks.normalizeHost("discord.com")).toBe("discord.com");
    });

    it("CopyEmojiMarkdown formats custom emojis", () => {
        const target = (src: string) => ({
            dataset: { type: "emoji", id: "1026533070955872337", name: "blobcatcozy~1" },
            firstChild: { src } as HTMLImageElement,
        });
        expect(getEmojiMarkdown(target("https://cdn.discordapp.com/emojis/1.webp"), true)).toBe(
            "<:blobcatcozy:1026533070955872337>",
        );
        expect(getEmojiMarkdown(target("https://cdn.discordapp.com/emojis/1.webp?animated=true"), true)).toBe(
            "<a:blobcatcozy:1026533070955872337>",
        );
        expect(getEmojiMarkdown({ dataset: { name: "smile" }, firstChild: {} as HTMLImageElement }, false)).toBe(
            ":smile:",
        );
    });
});
