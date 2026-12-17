// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { getBlockedRequestKind, getRequestRuleDecision } from "../src/vencord/plugins/discordHardened/network";
import {
    addContentPolicy,
    inspectAttachmentName,
    isAllowedEmbedUrl,
    validateDomainList,
} from "../src/vencord/plugins/discordHardened/policy";
import { sanitizeRequestUrl } from "../src/vencord/plugins/discordHardened/requestLog";

const network = (extra: Record<string, unknown> = {}) =>
    ({
        blockedRequestUrls: "",
        allowedRequestUrls: "",
        goofCordFirewall: false,
        firewallBlocklist: "",
        firewallBlockedPatterns: "",
        firewallAllowedPatterns: "",
        blockTracing: true,
        blockTelemetry: true,
        blockTypingIndicator: false,
        blockSentry: true,
        blockFingerprinting: true,
        questCompatibility: true,
        ...extra,
    }) as never;

describe("DiscordHardened attachment warnings", () => {
    it("flags disguised executables and leaves ordinary files alone", () => {
        expect(inspectAttachmentName("holiday.jpg")).toBeNull();
        expect(inspectAttachmentName("invoice.pdf.exe")?.reasons.join(" ")).toMatch(/Executable.*double extension/);
        expect(inspectAttachmentName("photo\u202Egpj.exe")?.reasons[0]).toMatch(/invisible or directional/);
        expect(inspectAttachmentName("report.docm")?.reasons).toEqual(["This document format can contain macros."]);
        expect(inspectAttachmentName("setup.exe. ")?.reasons.join(" ")).toMatch(/Trailing spaces or dots/);
    });
});

describe("DiscordHardened embed allowlist", () => {
    it("accepts listed HTTPS hosts and their subdomains only", () => {
        const domains = ["youtube.com"];
        expect(isAllowedEmbedUrl("https://www.youtube.com/watch?v=1", domains)).toBe(true);
        expect(isAllowedEmbedUrl("http://youtube.com/", domains)).toBe(false);
        expect(isAllowedEmbedUrl("https://evil-youtube.com/", domains)).toBe(false);
        expect(isAllowedEmbedUrl("https://youtube.com.evil.net/", domains)).toBe(false);
        expect(isAllowedEmbedUrl("https://user:pw@youtube.com/", domains)).toBe(false);
        expect(isAllowedEmbedUrl("https://youtube.com:8443/", domains)).toBe(false);
    });

    it("validates the domain list", () => {
        expect(validateDomainList("discord.com\nyoutube.com")).toBe(true);
        expect(validateDomainList("https://discord.com")).not.toBe(true);
        expect(validateDomainList("*.discord.com")).not.toBe(true);
    });

    it("adds its policy without dropping Discord's own", () => {
        const headers: Record<string, string[]> = { "content-security-policy": ["default-src 'self'"] };
        addContentPolicy(headers, { enabled: true, blockUnknownEmbeds: true, allowedEmbedDomains: "youtube.com" });
        expect(headers["content-security-policy"]?.[0]).toBe("default-src 'self'");
        expect(headers["content-security-policy"]?.[1]).toMatch(
            /object-src 'none'.*frame-src 'self'.*https:\/\/\*\.youtube\.com/,
        );
        expect(headers["Referrer-Policy"]).toEqual(["no-referrer"]);
        const off: Record<string, string[]> = {};
        addContentPolicy(off, { enabled: false, blockUnknownEmbeds: true });
        expect(off).toEqual({});
    });
});

describe("DiscordHardened request rules", () => {
    it("allows before it blocks, and matches whole URLs without query", () => {
        const rules = network({
            blockedRequestUrls: "https://discord.com/api/v9/science",
            allowedRequestUrls: "https://discord.com/api/v9/track",
        });
        expect(getRequestRuleDecision("https://discord.com/api/v9/science?x=1", rules)).toBe("Block");
        expect(getRequestRuleDecision("https://discord.com/api/v9/track", rules)).toBe("Allow");
        expect(getRequestRuleDecision("https://discord.com/api/v9/messages", rules)).toBeNull();
    });

    it("sorts blocked requests into categories", () => {
        const kind = (url: string, noTrack = false, extra = {}) =>
            getBlockedRequestKind(new URL(url), network(extra), noTrack);
        expect(kind("https://discord.com/api/v9/science")).toBe("telemetry");
        expect(kind("https://discord.com/api/v9/science", true)).toBeNull(); // NoTrack already handles it
        expect(kind("https://o64374.ingest.sentry.io/api/1/envelope")).toBe("Sentry");
        expect(kind("https://discord.com/cdn-cgi/challenge-platform/x")).toBe("fingerprinting");
        expect(kind("https://js.hcaptcha.com/1/api.js")).toBeNull(); // kept for Quests
        expect(kind("https://cdn.discordapp.com/attachments/1/2/a.png")).toBeNull();
        expect(kind("https://discord.com/api/v9/channels/1/typing", false, { blockTypingIndicator: true })).toBe(
            "typing indicator",
        );
    });
});

describe("DiscordHardened request log", () => {
    it("never records webhook tokens, invite or gift codes, or queries", () => {
        expect(sanitizeRequestUrl("https://discord.com/api/webhooks/123/SECRET-TOKEN?wait=1")).toBe(
            "https://discord.com/api/webhooks/123/[redacted]",
        );
        expect(sanitizeRequestUrl("https://discord.com/api/v9/invites/abcdef")).toBe(
            "https://discord.com/api/v9/invites/[redacted]",
        );
        expect(sanitizeRequestUrl("https://discord.gift/CODE123")).toBe("https://discord.gift/[redacted]");
        expect(sanitizeRequestUrl("file:///C:/secret.txt")).toBeNull();
        expect(sanitizeRequestUrl("data:image/png;base64,AAAA", true)).toBe("data:image/png;[redacted]");
    });
});
