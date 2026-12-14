// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Illegalcord (https://github.com/ImHisako/Illegalcord) src/illegalcordplugins/NitroSniper/index.tsx
// at 36c7015 after review (see ASSUMPTIONS.md), under its MIT license (LICENSE in this folder); its notice follows.
// Local changes are marked "Vantacord:". Left out: the paid CAPTCHA-solver services (Discord shows its own CAPTCHA
// instead), reading the Nighty selfbot's files for its alt accounts, and the webhook reports.
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { Message } from "@vencord/discord-types";
import { filters, find, findByPropsLazy } from "@webpack";
import { showToast, UserStore } from "@webpack/common";

export const GIFT_LINK_REGEX = /(?:discord\.gift\/|discord\.com\/gifts?\/)([a-zA-Z0-9]{16,24})(?![a-zA-Z0-9])/g;
const UNKNOWN_GIFT_CODE = 10038;
const GIFT_REDEMPTION_EXHAUSTED = 50050;

const logger = new Logger("NitroSniper");
const GiftActions = findByPropsLazy("redeemGiftCode");

// Vantacord: the two settings of the original that the kept code uses.
const settings = definePluginSettings({
    preCheckGiftCodes: {
        type: OptionType.BOOLEAN,
        description: "Skip gifts Discord already knows are unavailable without waiting for a network check.",
        default: true
    },
    ignoreOwnGiftLinks: {
        type: OptionType.BOOLEAN,
        description: "Do not redeem Nitro gift links from messages sent by you.",
        default: false
    }
});

interface GiftCodeStore {
    get(code: string): { redeemed: boolean; isClaimed: boolean; revoked: boolean; } | null;
    getError(code: string): { code?: number; } | undefined;
    getIsResolved(code: string): boolean;
}

let giftCodeStore: GiftCodeStore | null;
let startTime = 0;
const claimQueue: string[] = [];
const seenCodes = new Set<string>();

function resetState() {
    startTime = Date.now();
    claimQueue.length = 0;
    seenCodes.clear();
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null;
}

function toError(error: unknown) {
    if (error instanceof Error) return error;

    // Vantacord: bracket access, as this repo's index-signature rule requires.
    const body = isRecord(error) && isRecord(error["body"]) ? error["body"] : null;
    const message = body && typeof body["message"] === "string"
        ? body["message"]
        : isRecord(error) && typeof error["message"] === "string"
            ? error["message"]
            : null;
    const status = isRecord(error) && typeof error["status"] === "number" ? error["status"] : null;
    const detail = status !== null
        ? `Discord returned status ${status}${message ? `: ${message}` : ""}`
        : message ?? "Discord rejected the gift redemption";

    return new Error(/[.!?]$/.test(detail) ? detail : `${detail}.`);
}

function shouldSkipMessage(message: Message) {
    return settings.store.ignoreOwnGiftLinks && message.author?.id === UserStore.getCurrentUser()?.id;
}

function enqueueClaim(code: string) {
    if (seenCodes.has(code)) return;
    seenCodes.add(code);
    claimQueue.push(code);
    if (claimQueue.length === 1) void processQueue();
}

function isUnavailableGift(code: string) {
    if (!giftCodeStore) return false;

    const gift = giftCodeStore.get(code);
    if (gift) return gift.redeemed || gift.isClaimed || gift.revoked;

    const error = giftCodeStore.getError(code);
    return error
        ? error.code === UNKNOWN_GIFT_CODE || error.code === GIFT_REDEMPTION_EXHAUSTED
        : giftCodeStore.getIsResolved(code);
}

async function processQueue() {
    let [code] = claimQueue;
    while (code && settings.store.preCheckGiftCodes && isUnavailableGift(code)) {
        logger.debug("Skipped a gift already known to be unavailable.");
        claimQueue.shift();
        [code] = claimQueue;
    }
    if (!code) return;

    try {
        await GiftActions.redeemGiftCode({ code });
        // Vantacord: say so on screen as well as in the log.
        logger.info(`Successfully redeemed code: ${code}`);
        showToast({ text: "NitroSniper redeemed a gift.", variant: "success" });
    } catch (error) {
        logger.error(`Failed to redeem code: ${code}`, toError(error));
    }
    // Vantacord: the queue moves on in one place (the original did it in its success and failure handlers).
    if (claimQueue[0] === code) {
        claimQueue.shift();
        void processQueue();
    }
}

export default definePlugin({
    name: "NitroSniper",
    description: "Automatically redeems Nitro gift links sent in chat.",
    authors: ["neoarz", "irritably"] as never,
    tags: ["Chat", "Utility"],
    searchTerms: ["nitro", "gift", "redeem", "snipe"],
    settings,

    start() {
        giftCodeStore = find(filters.byStoreName("GiftCodeStore"), { isIndirect: true });
        resetState();
    },

    stop() {
        giftCodeStore = null;
        resetState();
    },

    flux: {
        MESSAGE_CREATE({ message }: { message: Message; }) {
            if (!message.content || shouldSkipMessage(message)) return;
            if (new Date(message.timestamp).getTime() < startTime) return;

            for (const [, code] of message.content.matchAll(GIFT_LINK_REGEX)) enqueueClaim(code);
        }
    }
});
