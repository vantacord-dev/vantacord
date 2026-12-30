// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Equicord (https://github.com/Equicord/Equicord) src/equicordplugins/commandPalette/state/aliases.ts at 978d3316; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { createPersistedValue } from "./persist";

const aliases = createPersistedValue<Record<string, string>>("aliases", {});

export const loadAliases = aliases.load;

export function getAlias(commandId: string): string | undefined {
    return aliases.get()[commandId];
}

export function setAlias(commandId: string, alias: string) {
    const next = { ...aliases.get() };
    const trimmed = alias.trim();
    if (trimmed) next[commandId] = trimmed;
    else delete next[commandId];
    aliases.set(next);
}
