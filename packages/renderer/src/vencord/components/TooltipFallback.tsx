// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/components/TooltipFallback.tsx at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2025 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Tooltip } from "@vencord/discord-types";

const NOOP = () => { };

/** Don't use this */
export const TooltipFallback: Tooltip = ({ children }) => {
    if (typeof children !== "function") {
        return null;
    }

    const node = children({
        onBlur: NOOP,
        onFocus: NOOP,
        onMouseEnter: NOOP,
        onMouseLeave: NOOP,
        onClick: NOOP,
        onContextMenu: NOOP
    });

    // Vantacord: cast for the newer React types, which allow async nodes that Fragment does not take.
    return <>{node as React.ReactNode}</>;
};

TooltipFallback.Colors = {} as any;
