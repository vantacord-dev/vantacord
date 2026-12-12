// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/components/Paragraph.tsx at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Text, type TextProps } from "./Text";

export type ParagraphProps = TextProps<"p">;

export function Paragraph({ children, ...restProps }: ParagraphProps) {
    return (
        <Text tag="p" size="sm" weight="normal" {...restProps}>
            {children}
        </Text>
    );
}
