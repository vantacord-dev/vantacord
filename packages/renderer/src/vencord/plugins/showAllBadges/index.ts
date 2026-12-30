// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from ItzMeShadow999/showAllBadges (https://github.com/ItzMeShadow999/showAllBadges) index.ts at 080592d
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import definePlugin from "@utils/types";

export default definePlugin({
    name: "ShowAllBadges",
    description: "Shows every profile badge instead of collapsing the rest behind +n",
    authors: [{ name: "ItzMeShadow999", id: 1065604516399026176n }],

    patches: [
        {
            find: '"UserProfileBadgeList"',
            replacement: {
                // Vantacord: updated for Discord build 700817. Shows people's badges the way Discord shows a bot's: all of them.
                match: /let (\i)=\i\?0:(Math\.max\(\i\.length-6,0\);return \i=)\i\?/,
                replace: "let $1=!0?0:$2!0?"
            }
        }
    ]
});
