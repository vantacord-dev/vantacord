// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Illegalcord (https://github.com/ImHisako/Illegalcord) src/illegalcordplugins/clanSwitcher/index.ts at 36c7015
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { RestAPI } from "@webpack/common";
import { definePluginSettings } from "@api/Settings";
import { EquicordDevs } from "@utils/constants";
import definePlugin, { OptionType } from "@utils/types";

// ─── Settings ────────────────────────────────────────────────────────────────

const settings = definePluginSettings({
    clans: {
        type: OptionType.STRING,
        default: "",
        description: "Clan IDs (comma-separated)"
    },
    intervalSeconds: {
        type: OptionType.NUMBER,
        default: 60, // Vantacord: was 5; each switch is a request to Discord
        description: "Interval between clan switches (in seconds, min 60)"
    },
    randomizeOrder: {
        type: OptionType.BOOLEAN,
        default: false,
        description: "Randomize clan rotation order"
    },
    enableLogs: {
        type: OptionType.BOOLEAN,
        default: true,
        description: "Enable console logging"
    }
});

// ─── Helpers ─────────────────────────────────────────────────────────────────


function getClanList(): string[] {
    return settings.store.clans
        .split(",")
        .map(c => c.trim())
        .filter(Boolean);
}

function log(...args: any[]) {
    if (settings.store.enableLogs)
        console.log("[Clan Switcher]", ...args);
}

function warn(...args: any[]) {
    if (settings.store.enableLogs)
        console.warn("[Clan Switcher]", ...args);
}

async function switchClan(clanId: string): Promise<void> {
    try {
        // Vantacord: Illegalcord read the login token for a direct request; Discord's own request module is used instead.
        const res = await RestAPI.put({
            url: "/users/@me/clan",
            body: { identity_enabled: true, identity_guild_id: clanId },
        });

        if (!res.ok) {
            warn(`Switch to clan ${clanId} failed: HTTP ${res.status}`);
        } else {
            log(`Switched to clan: ${clanId}`);
        }
    } catch (err) {
        warn("Network error during clan switch:", err);
    }
}

// ─── Plugin State ─────────────────────────────────────────────────────────────

let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
let clanIndex = 0;
let isRunning = false;

function getIntervalMs(): number {
    return Math.max(60, settings.store.intervalSeconds ?? 60) * 1000; // Vantacord: was min 1 s (request spam)
}

function getNextClanId(list: string[]): string {
    if (settings.store.randomizeOrder) {
        return list[Math.floor(Math.random() * list.length)];
    }
    const id = list[clanIndex % list.length];
    clanIndex++;
    return id;
}

function scheduleNext() {
    if (!isRunning) return;
    timeoutHandle = setTimeout(tick, getIntervalMs());
}

async function tick() {
    if (!isRunning) return;

    const clanList = getClanList();
    if (clanList.length === 0) {
        warn("No IDs available. Check settings.");
        scheduleNext();
        return;
    }

    const clanId = getNextClanId(clanList);
    await switchClan(clanId);
    scheduleNext();
}

// ─── Plugin ──────────────────────────────────────────────────────────────────

export default definePlugin({
    name: "ClanSwitcher",
    description: "Automatically rotates Discord clan tags at a configurable interval.",
    tags: ["Appearance", "Utility"],
    authors: [{ name: "irritably", id: 928787166916640838n }],
    settings,

    start() {
        if (isRunning) return;

        const clanList = getClanList();
        if (clanList.length === 0) {
            warn("No clan IDs configured. Add them in plugin settings.");
        }

        clanIndex = 0;
        isRunning = true;
        log("Started.");
        tick();
    },

    stop() {
        isRunning = false;
        if (timeoutHandle !== null) {
            clearTimeout(timeoutHandle);
            timeoutHandle = null;
        }
        log("Stopped.");
    }
});
