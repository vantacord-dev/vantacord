// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's SupportHelper, written for Vantacord (Vencord's is tied to Vencord's support server and
// updater). It posts a summary of the user's setup when they run a command, and nothing otherwise.

import { ApplicationCommandInputType } from "@api/Commands";
import definePlugin from "@utils/types";

import { getNative } from "../../../core/native";
import { activePlugins } from "../../../core/plugins";

/** What helps someone troubleshoot: versions and plugin state. No user IDs, paths or settings values. */
export function debugInfo(): string {
    const info = getNative()?.runtime.getInfo();
    const status = activePlugins()?.status() ?? [];
    const enabled = status.filter(p => p.enabled);
    const failed = enabled.filter(p => p.error || !p.started);
    const lines = [
        "**Vantacord debug info**",
        `> Vantacord: ${info?.vantacordVersion ?? "unknown"}${info?.safeMode ? " (safe mode)" : ""}`,
        `> Discord: ${info?.discord.channel ?? "unknown"} ${info?.discord.version ?? ""}`.trimEnd(),
        `> Platform: ${info?.platform ?? navigator.platform}`,
        info?.host === "web" ? "> In the browser (extension)" : `> Electron ${info?.electron ?? "?"}, Chrome ${info?.chrome ?? "?"}`,
        `> Compatibility: ${info?.compatibility.level ?? "unknown"}`,
        `> Plugins: ${enabled.length} enabled of ${status.length}`,
    ];
    if (failed.length) lines.push(`> Not running: ${failed.map(p => p.name).join(", ")}`);
    return lines.join("\n");
}

export function enabledPlugins(): string {
    const names = (activePlugins()?.status() ?? []).filter(p => p.enabled && !p.required).map(p => p.name);
    return `**Enabled Vantacord plugins (${names.length})**\n${names.join(", ") || "none"}`;
}

export default definePlugin({
    name: "SupportHelper",
    description: "Adds /vantacord-debug and /vantacord-plugins, which post your Vantacord versions and plugin list into the chat for troubleshooting",
    authors: [{ name: "Vantacord", id: 0n }],
    dependencies: ["CommandsAPI"],
    commands: [
        {
            inputType: ApplicationCommandInputType.BUILT_IN,
            name: "vantacord-debug",
            description: "Post your Vantacord and Discord versions and any plugins that are not running",
            execute: () => ({ content: debugInfo() }),
        },
        {
            inputType: ApplicationCommandInputType.BUILT_IN,
            name: "vantacord-plugins",
            description: "Post the list of Vantacord plugins you have enabled",
            execute: () => ({ content: enabledPlugins() }),
        },
    ],
});
