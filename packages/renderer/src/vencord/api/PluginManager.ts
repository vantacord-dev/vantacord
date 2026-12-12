// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's version of Vencord's @api/PluginManager: only what ported plugins use.

import { activePlugins } from "../../core/plugins";

export function isPluginEnabled(name: string): boolean {
    return activePlugins()?.status().find(p => p.name === name)?.started ?? false;
}

/**
 * Vencord's webpack commons call this once Discord's Flux dispatcher loads. Vantacord's plugin manager
 * subscribes each plugin's flux handlers itself when the plugin starts, so there is nothing to do.
 */
export function subscribeAllPluginsFluxEvents(_dispatcher: unknown): void {}
