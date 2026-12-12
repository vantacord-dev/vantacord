// SPDX-License-Identifier: GPL-3.0-or-later

// Injected by the build into files that use JSX without importing React (Vencord's build injects
// its own factory the same way): Discord's React, found at run time by Vencord's common modules.

export { React } from "@webpack/common";
