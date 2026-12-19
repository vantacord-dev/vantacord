// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord. Stands in for Vencord's plugin settings modal by opening Vantacord's settings at the plugin.

import { openSettings } from "../../../../../core/ui";

export function openPluginModal(plugin: { name: string }, _onRestartNeeded?: unknown): void {
    openSettings("plugins", plugin.name);
}
