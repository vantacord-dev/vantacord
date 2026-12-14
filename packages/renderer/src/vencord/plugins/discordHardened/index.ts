// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Illegalcord (https://github.com/ImHisako/Illegalcord) src/illegalcordplugins/DiscordHardened/index.ts at 36c7015
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isPluginEnabled } from "@api/PluginManager";
import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";
import type { Embed, VoiceState } from "@vencord/discord-types";
import { UserStore } from "@webpack/common";

import { refreshAttachmentWarnings, startAttachmentWarnings, stopAttachmentWarnings } from "./AttachmentWarnings";
import { refreshCameraPrivacy, refreshMicrophonePrivacy, scheduleMicrophonePrivacyRefresh, startMicrophonePrivacy, stopMicrophonePrivacy } from "./microphonePrivacy";
import { DEFAULT_ALLOWED_PATTERNS, DEFAULT_BLOCKED_PATTERNS, DEFAULT_FIREWALL_URLS, validateRequestRuleList } from "./network";
import { DEFAULT_EMBED_DOMAINS, isAllowedEmbed, parseDomainList, validateDomainList } from "./policy";
import { RequestPanel } from "./RequestPanel";
import { browserRequestLog, refreshRequestLogging, startRequestLogging, stopRequestLogging } from "./requestCapture";
import { startHardening, stopHardening } from "./runtime";
import { SecurityPanel } from "./SecurityPanel";
import { setBlockRecording, startPermissionSession, stopPermissionSession } from "./session";


function validateRegexList(value: string): true | string {
    try {
        for (const pattern of value.split("\n").map(item => item.trim()).filter(Boolean)) new RegExp(pattern, "i");
        return true;
    } catch {
        return "Every firewall pattern must be a valid regular expression.";
    }
}

// Vantacord: settings migrations from older Equicord plugin names removed (nothing to migrate here).

export const settings = definePluginSettings({
    warnSuspiciousAttachments: {
        type: OptionType.BOOLEAN,
        description: "Warn about executable attachments, deceptive double extensions and invisible filename characters. Checks names only and does not scan file contents.",
        default: true,
        onChange: refreshAttachmentWarnings,
    },
    blockUnknownEmbeds: {
        type: OptionType.BOOLEAN,
        description: "Hide embeds from domains outside your allowlist.",
        default: false,
        restartNeeded: true,
    },
    allowedEmbedDomains: {
        type: OptionType.STRING,
        description: "Trusted embed domains, one per line. Each entry also allows its subdomains.",
        default: DEFAULT_EMBED_DOMAINS,
        multiline: true,
        restartNeeded: true,
        isValid: validateDomainList,
    },
    blockGifAutoplay: {
        type: OptionType.BOOLEAN,
        description: "Disable automatic GIF playback locally while keeping manual interaction available.",
        default: true,
        restartNeeded: true,
    },
    blockVideoAutoplay: {
        type: OptionType.BOOLEAN,
        description: "Disable automatic and hover playback in Discord's video component. Manual playback remains available.",
        default: true,
    },
    reduceGpuFingerprint: {
        type: OptionType.BOOLEAN,
        description: "Hide WebGL debug renderer details and WebGPU adapter identity while preserving graphics rendering.",
        default: true,
    },
    reduceClientHints: {
        type: OptionType.BOOLEAN,
        description: "Withhold detailed operating system versions, CPU architecture and browser versions from JavaScript client hints. The operating system family remains visible.",
        default: true,
    },
    blockHardwareAccess: {
        type: OptionType.BOOLEAN,
        description: "Block WebUSB, WebHID, serial port and Bluetooth device discovery and access.",
        default: true,
    },
    blockTelemetry: {
        type: OptionType.BOOLEAN,
        description: "Provide request-level telemetry blocking when NoTrack is unavailable.",
        default: true,
        hidden: () => isPluginEnabled("NoTrack"),
    },
    blockSentry: {
        type: OptionType.BOOLEAN,
        description: "Provide request-level Sentry blocking when NoTrack is unavailable.",
        default: true,
        hidden: () => isPluginEnabled("NoTrack"),
    },
    blockTracing: {
        type: OptionType.BOOLEAN,
        description: "Block Discord tracing requests not owned by NoTrack.",
        default: true,
    },
    blockTypingIndicator: {
        type: OptionType.BOOLEAN,
        description: "Block only your outgoing typing requests. Incoming TypingIndicator displays continue to work.",
        default: false,
    },
    blockFingerprinting: {
        type: OptionType.BOOLEAN,
        description: "Block the fingerprinting endpoints used by WebCord's privacy filter.",
        default: true,
    },
    hideElectronUserAgent: {
        type: OptionType.BOOLEAN,
        description: "Hide Electron and Discord version tokens from browser identification.",
        default: false,
        restartNeeded: true,
    },
    spoofChrome: {
        type: OptionType.BOOLEAN,
        description: "Use GoofCord's reduced Chrome identity for browser APIs and desktop request headers.",
        default: false,
        restartNeeded: true,
    },
    spoofWindows: {
        type: OptionType.BOOLEAN,
        description: "Report Windows instead of the current operating system. This can help with some VPN restrictions.",
        default: false,
        restartNeeded: true,
        hidden() { return !this.store.spoofChrome; },
    },
    questCompatibility: {
        type: OptionType.BOOLEAN,
        description: "Use Discord's original desktop request identity for Quest requests and allow hCaptcha frames and scripts.",
        default: true,
        restartNeeded: true,
    },
    goofCordFirewall: {
        type: OptionType.BOOLEAN,
        description: "Enable GoofCord's additional tracker and telemetry firewall rules.",
        default: true,
    },
    customFirewallRules: {
        type: OptionType.BOOLEAN,
        description: "Show and customize the GoofCord firewall rule lists.",
        default: false,
    },
    blockedRequestUrls: {
        type: OptionType.STRING,
        description: "Exact URLs to block for every request method, one per line. Query strings are ignored. Rules stay active while request logging is paused.",
        default: "",
        multiline: true,
        isValid: validateRequestRuleList,
    },
    allowedRequestUrls: {
        type: OptionType.STRING,
        description: "Exact URL exceptions for this plugin's request filters, one per line. Query strings are ignored. Other plugins and browser policies can still block these requests.",
        default: "",
        multiline: true,
        isValid: validateRequestRuleList,
    },
    firewallBlocklist: {
        type: OptionType.STRING,
        description: "URL wildcard patterns blocked by the GoofCord firewall, one per line.",
        default: DEFAULT_FIREWALL_URLS,
        multiline: true,
        hidden() { return !this.store.customFirewallRules; },
    },
    firewallBlockedPatterns: {
        type: OptionType.STRING,
        description: "Regular expressions blocked by the GoofCord firewall, one per line.",
        default: DEFAULT_BLOCKED_PATTERNS,
        multiline: true,
        isValid: validateRegexList,
        hidden() { return !this.store.customFirewallRules; },
    },
    firewallAllowedPatterns: {
        type: OptionType.STRING,
        description: "Regular expressions allowed through the GoofCord firewall, one per line.",
        default: DEFAULT_ALLOWED_PATTERNS,
        multiline: true,
        isValid: validateRegexList,
        hidden() { return !this.store.customFirewallRules; },
    },
    disableWebGl: {
        type: OptionType.BOOLEAN,
        description: "Disable WebGL contexts to reduce graphics fingerprinting. This can break hardware-accelerated content.",
        default: false,
    },
    allowCamera: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to request camera access.",
        default: true,
        onChange: refreshCameraPrivacy,
    },
    allowMicrophone: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to request microphone access.",
        default: true,
        onChange: refreshMicrophonePrivacy,
    },
    privatePushToTalk: {
        type: OptionType.BOOLEAN,
        description: "Keep microphone tracks physically disabled unless push-to-talk is actively pressed.",
        default: true,
        onChange: refreshMicrophonePrivacy,
    },
    lockMicrophoneWhenMuted: {
        type: OptionType.BOOLEAN,
        description: "Keep microphone tracks disabled while your Discord microphone is muted.",
        default: true,
        onChange: refreshMicrophonePrivacy,
    },
    blockMicrophoneOutsideCalls: {
        type: OptionType.BOOLEAN,
        description: "Block microphone tracks outside calls. This also prevents voice message recording and microphone tests.",
        default: false,
        onChange: refreshMicrophonePrivacy,
    },
    releaseMicrophoneOnDisconnect: {
        type: OptionType.BOOLEAN,
        description: "Stop call microphone tracks when leaving voice so Chromium releases the capture device.",
        default: true,
        onChange: refreshMicrophonePrivacy,
    },
    lockPttOnWindowBlur: {
        type: OptionType.BOOLEAN,
        description: "Immediately lock push-to-talk when the Discord window loses focus.",
        default: true,
        onChange: refreshMicrophonePrivacy,
    },
    maximumPttSeconds: {
        type: OptionType.NUMBER,
        description: "Automatically lock the microphone after this many continuous push-to-talk seconds.",
        default: 60,
        isValid: (value: number) => value >= 5 && value <= 600 || "Enter a timeout between 5 and 600 seconds.",
        onChange: refreshMicrophonePrivacy,
    },
    allowDisplayCapture: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to request screen sharing.",
        default: true,
    },
    blockUnauthorizedLegacyCapture: {
        type: OptionType.BOOLEAN,
        description: "Reject legacy mandatory capture constraints. Enable only if screen sharing still works on your Discord build.",
        default: false,
    },
    allowDeviceEnumeration: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to list all media devices. Permitted cameras and microphones remain visible so they can be used.",
        default: false,
    },
    allowSpeakerSelection: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to request access to an audio output device.",
        default: false,
    },
    blockNotifications: {
        type: OptionType.BOOLEAN,
        description: "Block notification permission requests.",
        default: true,
    },
    allowFullscreen: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to enter fullscreen mode.",
        default: true,
    },
    allowBackgroundSync: {
        type: OptionType.BOOLEAN,
        description: "Allow service workers to register background synchronization tasks.",
        default: false,
    },
    allowClipboardWrite: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to write to the clipboard.",
        default: true,
    },
    allowClipboardRead: {
        type: OptionType.BOOLEAN,
        description: "Allow web content to read the clipboard without using the normal paste action.",
        default: false,
    },
    blockGeolocation: {
        type: OptionType.BOOLEAN,
        description: "Block browser geolocation requests.",
        default: true,
    },
    reduceHardwareFingerprint: {
        type: OptionType.BOOLEAN,
        description: "Report generic CPU and memory values to reduce hardware fingerprinting.",
        default: true,
    },
    blockGamepadAccess: {
        type: OptionType.BOOLEAN,
        description: "Prevent web content from enumerating connected gamepads.",
        default: true,
    },
    blockBatteryAccess: {
        type: OptionType.BOOLEAN,
        description: "Block access to battery status information.",
        default: true,
    },
    stripThirdPartyReferrers: {
        type: OptionType.BOOLEAN,
        description: "Omit referrers from fetch requests and external windows. Restart Discord to also apply the desktop document policy to resource loads.",
        default: true,
    },
    isolateExternalWindows: {
        type: OptionType.BOOLEAN,
        description: "Prevent external web pages opened with window.open from accessing the opener. Some login popups may require this to be disabled along with referrer protection.",
        default: true,
    },
    blockUnsafeExternalProtocols: {
        type: OptionType.BOOLEAN,
        description: "Block window requests that use unsafe protocols or URLs containing credentials.",
        default: true,
    },
    logBlockedRequests: {
        type: OptionType.BOOLEAN,
        description: "Log requests blocked by this plugin without logging message or account data.",
        default: false,
    },
    recordBlockedEvents: {
        type: OptionType.BOOLEAN,
        description: "Keep a bounded block log in memory with categories, times and counts only. Disabling recording clears the log.",
        default: true,
        onChange: setBlockRecording,
    },
    recordNetworkRequests: {
        type: OptionType.BOOLEAN,
        displayName: "Record network requests",
        description: "Record network request metadata in memory. Request bodies, headers, URL queries and credentials are excluded. May increase CPU and memory usage and cause lag.",
        default: false,
        onChange: refreshRequestLogging,
    },
    recordVoiceDiagnostics: {
        type: OptionType.BOOLEAN,
        description: "Listen for voice engine connection events and supported traffic counters. Audio, addresses and credentials are excluded. This does not capture every native module request or packet. May increase CPU and memory usage and cause lag.",
        default: false,
        target: "DESKTOP",
        onChange: refreshRequestLogging,
    },
    requestLogLimit: {
        type: OptionType.NUMBER,
        description: "Maximum retained requests per log source. Older entries are removed automatically.",
        default: 2000,
        isValid: (value: number) => Number.isInteger(value) && value >= 100 && value <= 10_000 || "Enter a whole number between 100 and 10000.",
    },
    requestLogRetention: {
        type: OptionType.SELECT,
        displayName: "Request log retention",
        description: "Automatically remove requests older than this duration. The entry limit always applies.",
        options: [
            { label: "5 minutes", value: 5 },
            { label: "15 minutes", value: 15, default: true },
            { label: "1 hour", value: 60 },
            { label: "6 hours", value: 360 },
            { label: "24 hours", value: 1440 },
            { label: "Until cleared or the entry limit is reached", value: 0 },
        ],
    },
    // Vantacord: the original's own settings page is not ported; its two panels are shown here instead.
    securityPanel: {
        type: OptionType.COMPONENT,
        description: "Protection status, temporary permissions and the block log.",
        component: SecurityPanel,
    },
    requestPanel: {
        type: OptionType.COMPONENT,
        description: "Recorded network requests.",
        component: () => RequestPanel({ controls: null }),
    },
});

export default definePlugin({
    name: "DiscordHardened",
    description: "The best Discord plugin in the world for reducing tracking, improving privacy, offering advanced controls, and strengthening Discord's Electron security.",
    tags: ["Privacy", "Utility", "Voice"],
    authors: [{ name: "irritably", id: 0n }],
    dependencies: ["WebRTCLeakPrevent", "UserSettingsAPI", "MessageAccessoriesAPI"],
    settings,
    patches: [
        {
            find: "maxThumbnailWidth:80",
            replacement: {
                match: /(?<=render\(\)\{)(?=let\{embed:)/,
                replace: "if($self.shouldBlockEmbed(this.props.embed))return null;",
            },
        },
        {
            find: 'displayName="Video"',
            replacement: {
                match: /(?<=\{\.\.\.)(\i)(?=,ref:\i,useReducedMotion:)/,
                replace: "$self.videoProps($1)",
            },
        },
        // Vantacord: the two link patches for the external-browser launcher are not ported.
    ],
    shouldBlockEmbed(embed: Embed) {
        const { blockUnknownEmbeds, allowedEmbedDomains } = settings.store;
        return blockUnknownEmbeds && !isAllowedEmbed(embed, parseDomainList(allowedEmbedDomains));
    },
    videoProps<T extends { autoPlay?: boolean; playOnHover?: boolean; srcObject?: MediaStream; }>(props: T): T {
        return settings.store.blockVideoAutoplay && !props.srcObject ? { ...props, autoPlay: false, playOnHover: false } : props;
    },
    async start() {
        setBlockRecording(settings.store.recordBlockedEvents);
        startPermissionSession(() => {
            refreshCameraPrivacy();
            refreshMicrophonePrivacy();
        });
        startAttachmentWarnings();
        startMicrophonePrivacy(settings.store);
        startRequestLogging(settings.store, false);
        startHardening(settings.store, () => false, browserRequestLog.record);
    },

    async stop() {
        stopAttachmentWarnings();
        stopPermissionSession();
        stopHardening();
        stopMicrophonePrivacy();
        await stopRequestLogging();
    },

    flux: {
        AUDIO_SET_MODE() {
            scheduleMicrophonePrivacyRefresh();
        },
        AUDIO_SET_SELF_MUTE() {
            scheduleMicrophonePrivacyRefresh();
        },
        AUDIO_TOGGLE_SELF_MUTE() {
            scheduleMicrophonePrivacyRefresh();
        },
        VOICE_CHANNEL_SELECT() {
            scheduleMicrophonePrivacyRefresh();
        },
        VOICE_STATE_UPDATES({ voiceStates }: { voiceStates: VoiceState[]; }) {
            const userId = UserStore.getCurrentUser().id;
            if (voiceStates.some(state => state.userId === userId)) scheduleMicrophonePrivacyRefresh();
        },
    },
});
