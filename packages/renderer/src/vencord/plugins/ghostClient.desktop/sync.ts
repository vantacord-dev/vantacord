// SPDX-License-Identifier: GPL-3.0-or-later

// GhostClient's page side, written for Vantacord: checks in every two seconds, carries out commands
// from the other instances, and keeps one instance on the microphone.

import { definePluginSettings } from "@api/Settings";
import { Logger } from "@utils/Logger";
import { OptionType, type PluginNative } from "@utils/types";
import { findByPropsLazy, findStoreLazy } from "@webpack";
import { MediaEngineStore, React, SelectedChannelStore, UserStore } from "@webpack/common";

import type * as NativeHelpers from "./native";
import { InstanceList } from "./Overlay";
import { type Command, type InstanceStatus, micDecision, type SyncResult } from "./state";

export const Native = VencordNative.pluginHelpers.GhostClient as PluginNative<typeof NativeHelpers>;
const logger = new Logger("GhostClient");

// FRAGILE: Discord's voice actions and gateway store, found by their property and store names.
const VoiceActions: { toggleSelfMute(): void; toggleSelfDeaf(): void } = findByPropsLazy("toggleSelfMute", "toggleSelfDeaf");
const GatewayConnectionStore: { isConnected?(): boolean } = findStoreLazy("GatewayConnectionStore");

const INTERVAL_MS = 2000;

let timer: ReturnType<typeof setInterval> | undefined;
let wasLive = false;
let claimedAt = 0;
let lastError = "";
let latest: SyncResult | null = null;
const listeners = new Set<() => void>();

export const settings = definePluginSettings({
    label: {
        type: OptionType.STRING,
        description: "A name for this instance in the switcher, such as Work or Alt (other instances see it)",
        default: "",
    },
    micOwnership: {
        type: OptionType.BOOLEAN,
        description: "Keep one instance on the microphone: unmuting or joining voice here mutes the others",
        default: true,
    },
    instances: {
        type: OptionType.COMPONENT,
        description: "Linked instances",
        component: () => React.createElement(InstanceList, { compact: true }),
    },
});

function readStatus(): InstanceStatus & { live: boolean } {
    const inVoice = Boolean(SelectedChannelStore.getVoiceChannelId());
    const muted = MediaEngineStore.isSelfMute();
    const deafened = MediaEngineStore.isSelfDeaf();
    const user = UserStore.getCurrentUser();
    const connected = GatewayConnectionStore?.isConnected?.();
    return {
        label: settings.store.label,
        user: user ? user.globalName || user.username : null,
        connection: connected ? "connected" : navigator.onLine ? "connecting" : "offline",
        inVoice,
        muted,
        deafened,
        live: inVoice && !muted && !deafened,
    };
}

function apply(command: Command): void {
    switch (command) {
        case "focus":
            void Native.focusWindow();
            break;
        case "restart":
            // Discord's own relaunch; GhostClient starts no processes itself.
            DiscordNative?.app?.relaunch?.();
            break;
        case "mute":
        case "unmute":
            if (MediaEngineStore.isSelfMute() !== (command === "mute")) VoiceActions.toggleSelfMute();
            break;
        case "deafen":
        case "undeafen":
            if (MediaEngineStore.isSelfDeaf() !== (command === "deafen")) VoiceActions.toggleSelfDeaf();
            break;
    }
}

export async function tick(): Promise<void> {
    try {
        const { live, ...status } = readStatus();
        const result = await Native.sync(status);
        for (const command of result.commands) apply(command);
        let nowLive = live;
        if (settings.store.micOwnership) {
            const action = micDecision({ live, wasLive, owner: result.mic, self: result.self, claimedAt });
            if (action === "claim") {
                const owner = await Native.claimMic();
                claimedAt = owner.at;
                result.mic = owner;
            } else if (action === "mute") {
                VoiceActions.toggleSelfMute();
                nowLive = false;
            }
        }
        wasLive = nowLive;
        latest = result;
        lastError = "";
    } catch (e: any) {
        lastError = String(e?.message ?? e);
        logger.error("Check-in failed", e);
    }
    for (const listener of listeners) listener();
}

export function startSync(): void {
    stopSync();
    void tick();
    timer = setInterval(() => void tick(), INTERVAL_MS);
}

export function stopSync(): void {
    if (timer) clearInterval(timer);
    timer = undefined;
    wasLive = false;
}

export function useSync(): { result: SyncResult | null; error: string } {
    React.useSyncExternalStore(
        l => (listeners.add(l), () => void listeners.delete(l)),
        () => latest,
    );
    return { result: latest, error: lastError };
}
