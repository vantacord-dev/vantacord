// SPDX-License-Identifier: GPL-3.0-or-later

// GhostClient's shared rules, written for Vantacord. No Electron or Discord imports: the main-process
// helper, the page and the tests all use these.

export const CHANNELS = ["stable", "ptb", "canary", "development"] as const;
export type Channel = (typeof CHANNELS)[number];
export const CHANNEL_NAMES: Record<Channel, string> = {
    stable: "Stable",
    ptb: "PTB",
    canary: "Canary",
    development: "Development",
};

export const COMMANDS = ["focus", "restart", "mute", "unmute", "deafen", "undeafen"] as const;
export type Command = (typeof COMMANDS)[number];

/** An instance that has not checked in for this long is shown as not running. */
export const STALE_MS = 15_000;
/** Commands nobody picked up within this time are dropped. */
export const COMMAND_TTL_MS = 30_000;

export interface InstanceStatus {
    label: string;
    /** The display name of the account signed in there, for the switcher. Never a token or ID. */
    user: string | null;
    connection: "connected" | "connecting" | "offline";
    inVoice: boolean;
    muted: boolean;
    deafened: boolean;
}

export interface MicOwner {
    channel: Channel;
    at: number;
}

export interface InstanceView {
    channel: Channel;
    /** Its folder exists on this computer (Windows only). */
    installed: boolean;
    /** It has run with Vantacord's GhostClient at least once. */
    linked: boolean;
    running: boolean;
    status: InstanceStatus | null;
    lastSeen: number | null;
}

export interface SyncResult {
    self: Channel;
    instances: InstanceView[];
    mic: MicOwner | null;
    commands: Command[];
}

export const isChannel = (v: unknown): v is Channel => CHANNELS.includes(v as Channel);
export const isCommand = (v: unknown): v is Command => COMMANDS.includes(v as Command);

/** Discord.exe, DiscordPTB.exe, "Discord Canary", discord-ptb… → the release channel. */
export function channelFromExecutable(path: string): Channel | null {
    const name = (path.split(/[\\/]/).pop() ?? "")
        .replace(/\.exe$/i, "")
        .toLowerCase()
        .replace(/[^a-z]/g, "");
    const map: Record<string, Channel> = {
        discord: "stable",
        discordptb: "ptb",
        discordcanary: "canary",
        discorddevelopment: "development",
    };
    return map[name] ?? null;
}

/** Checks a status from the page before it is written where other instances read it. */
export function checkStatus(raw: unknown): InstanceStatus {
    const r = (raw ?? {}) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === "string" ? v.slice(0, 100) : "");
    if (!["connected", "connecting", "offline"].includes(r.connection as string)) throw new Error("Invalid status.");
    return {
        label: text(r.label),
        user: typeof r.user === "string" ? text(r.user) : null,
        connection: r.connection as InstanceStatus["connection"],
        inVoice: r.inVoice === true,
        muted: r.muted === true,
        deafened: r.deafened === true,
    };
}

export interface MicState {
    /** This instance is in a voice channel and can be heard. */
    live: boolean;
    /** It was live at the previous check. */
    wasLive: boolean;
    owner: MicOwner | null;
    self: Channel;
    /** When this instance last took the microphone. */
    claimedAt: number;
}

/**
 * One instance owns the microphone. An instance that becomes live (joins voice or unmutes) takes it;
 * a live instance that sees a later claim by another instance mutes itself.
 */
export function micDecision(s: MicState): "claim" | "mute" | "none" {
    if (!s.live) return "none";
    if (!s.wasLive) return "claim";
    if (s.owner && s.owner.channel !== s.self && s.owner.at > s.claimedAt) return "mute";
    return "none";
}
