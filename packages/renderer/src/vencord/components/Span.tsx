// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/components/Span.tsx at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Text, type TextProps } from "./Text";

export type SpanProps = TextProps<"span">;

export function Span({ children, ...restProps }: SpanProps) {
    return (
        <Text tag="span" size="sm" weight="normal" {...restProps}>
            {children}
        </Text>
    );
}
