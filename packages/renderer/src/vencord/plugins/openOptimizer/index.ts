// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Illegalcord (https://github.com/ImHisako/Illegalcord) src/illegalcordplugins/openOptimizer/index.ts at 36c7015
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { EquicordDevs } from "@utils/constants";
import definePlugin from "@utils/types";

export default definePlugin({
    name: "OpenOptimizer",
    description: "Uses Hisako's Optimizations to reduce interface animations without delaying updates.",
    tags: ["Utility"],
    authors: [{ name: "S€th", id: 1273447359417942128n }],
    hidden: true,
    dependencies: ["HisakosOptimizations"] // Vantacord: renamed (see that plugin)
});
