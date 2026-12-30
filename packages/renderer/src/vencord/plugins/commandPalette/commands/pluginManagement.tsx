// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Equicord (https://github.com/Equicord/Equicord) src/equicordplugins/commandPalette/commands/pluginManagement.tsx at 978d3316; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { openPluginModal } from "@components/settings/tabs/plugins/PluginModal";
import { showToast } from "@webpack/common";

import { activePlugins } from "../../../../core/plugins";
import type { PaletteCommand, PaletteListItem } from "../api/types";
import { GearIcon, PlugIcon } from "../ui/icons";

// Vantacord: switches plugins through Vantacord's own plugin manager.
async function togglePlugin(name: string, enable: boolean) {
    const result = await activePlugins()?.setEnabled(name, enable);
    if (!result?.ok) {
        showToast({ text: result?.error ?? `Could not switch ${name}.`, variant: "critical" });
        return;
    }
    const state = enable ? "enabled" : "disabled";
    showToast({ text: `${name} ${state}.${result.restartNeeded ? " Reload to apply." : ""}`, variant: "success" });
}

function pluginItems(): PaletteListItem[] {
    return (activePlugins()?.status() ?? [])
        .filter(plugin => !plugin.required)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(plugin => {
            const { enabled } = plugin;
            return {
                id: plugin.name,
                label: plugin.name,
                sublabel: enabled ? "Enabled" : "Disabled",
                icon: PlugIcon,
                actions: [
                    {
                        id: "toggle",
                        label: enabled ? "Disable Plugin" : "Enable Plugin",
                        keepOpen: true,
                        run: () => void togglePlugin(plugin.name, !enabled)
                    },
                    {
                        id: "settings",
                        label: "Open Plugin Settings",
                        icon: GearIcon,
                        run: () => openPluginModal(plugin)
                    }
                ]
            };
        });
}

export const pluginCommands: PaletteCommand[] = [
    {
        id: "plugins.manage",
        title: "Manage Plugins",
        section: "Plugins",
        keywords: ["plugins", "enable", "disable", "toggle"],
        icon: PlugIcon,
        page: () => ({
            title: "Manage Plugins",
            icon: PlugIcon,
            spec: { type: "list", placeholder: "Search plugins...", items: pluginItems }
        })
    }
];
