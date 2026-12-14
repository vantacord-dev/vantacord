// SPDX-License-Identifier: GPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";

const redeemed: string[] = [];
const unavailable = new Set<string>();

vi.mock("@webpack", () => ({
    filters: { byStoreName: () => () => false },
    find: () => ({
        get: (code: string) => (unavailable.has(code) ? { redeemed: true, isClaimed: false, revoked: false } : null),
        getError: () => undefined,
        getIsResolved: () => false,
    }),
    findByPropsLazy: () => ({
        redeemGiftCode: async ({ code }: { code: string }) => {
            redeemed.push(code);
            if (code.startsWith("FAIL")) throw { status: 400, body: { message: "Unknown Gift Code" } };
        },
    }),
}));
// The plugin's settings, at their defaults, without registering the plugin.
vi.mock("@api/Settings", () => ({
    definePluginSettings: (defs: Record<string, { default: unknown }>) => ({
        store: Object.fromEntries(Object.entries(defs).map(([key, def]) => [key, def.default])),
    }),
}));
vi.mock("@webpack/common", () => ({ showToast: () => {}, UserStore: { getCurrentUser: () => ({ id: "me" }) } }));

const { default: plugin, GIFT_LINK_REGEX } = await import("../src/vencord/plugins/NitroSniper");

const flush = () => new Promise(r => setTimeout(r, 0));
const send = (content: string, author = "them", timestamp = new Date(Date.now() + 1000).toISOString()) =>
    (plugin.flux as { MESSAGE_CREATE(e: unknown): void }).MESSAGE_CREATE({
        message: { content, author: { id: author }, timestamp },
    });

describe("NitroSniper", () => {
    beforeEach(() => {
        redeemed.length = 0;
        unavailable.clear();
        plugin.start?.();
    });

    it("finds gift codes in both link forms and nothing else", () => {
        const text =
            "discord.gift/abcdEFGH1234abcd x https://discord.com/gifts/ZZZZzzzz99998888 discord.gift/short discord.gift/abcdEFGH1234abcdEFGH1234X";
        expect([...text.matchAll(GIFT_LINK_REGEX)].map(m => m[1])).toEqual(["abcdEFGH1234abcd", "ZZZZzzzz99998888"]);
    });

    it("redeems each new code once, in order, past failures and known-used gifts", async () => {
        unavailable.add("USEDusedUSEDused");
        send("discord.gift/FAILfailFAILfail discord.gift/USEDusedUSEDused discord.gift/GOODgoodGOODgood");
        send("again discord.gift/GOODgoodGOODgood");
        await flush();
        await flush();
        expect(redeemed).toEqual(["FAILfailFAILfail", "GOODgoodGOODgood"]);
    });

    it("ignores messages from before it started", async () => {
        send("discord.gift/OLDDoldOLDDoldOLDD", "them", new Date(0).toISOString());
        await flush();
        expect(redeemed).toEqual([]);
    });
});
