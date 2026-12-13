// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/components/BaseText.tsx at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Text, TextProps, TextTag } from "./Text";
export * from "./Text";

// #region Old compability

/** @deprecated use `Text` from `@components/Text` instead */
export const BaseText = Text; // Vantacord: typed (Vencord types it `never`) for the plugins copied from Nightcord
export type BaseTextProps<Tag extends TextTag = "div"> = TextProps<Tag>;

// #endregion
