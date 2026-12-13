// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Nightcord (https://source.nightcord.st/nightcord/nightcord) src/nightcordplugins/screenFreeze/types.ts at d3cca3f
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Nightcord, a Discord client mod
 * Copyright (c) 2026 Nightcord contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export interface ScreenFreezeState {
    isFrozen: boolean;
    frozenTimestamp?: number;
    hasActiveStream: boolean;
}
