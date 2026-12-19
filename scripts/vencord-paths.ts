// SPDX-License-Identifier: GPL-3.0-or-later

// Where Vencord's import aliases point in Vantacord (its tsconfig paths, longest first), and its
// build-time globals; shared by the build and the tests. See ASSUMPTIONS.md (Vencord compatibility).

import { join } from "node:path";

export function vencordAliases(root: string): [string, string][] {
    const dir = join(root, "packages", "renderer", "src", "vencord");
    return [
        ["@webpack/common", join(dir, "webpack", "common")],
        ["@webpack/types", join(dir, "webpack", "types")],
        ["@webpack", join(dir, "webpack", "webpack")],
        ["@api", join(dir, "api")],
        ["@components", join(dir, "components")],
        ["@utils/updater", join(dir, "shims", "updater")],
        ["@utils", join(dir, "utils")],
        ["@shared", join(dir, "shared")],
        ["@plugins/vencordToolbox", join(dir, "shims", "vencordToolbox")],
        ["@plugins", join(dir, "plugins")],
        // Equicord plugins import one another by this path; they live beside Vencord's here.
        ["@equicordplugins", join(dir, "plugins")],
        ["@debug/Tracer", join(dir, "shims", "Tracer")],
        // The enums are code; everything else in the package is declarations.
        ["@vencord/discord-types/enums", join(root, "packages", "renderer", "vendor", "discord-types", "enums")],
        ["@vencord/discord-types", join(root, "packages", "renderer", "vendor", "discord-types", "src")],
    ];
}

/** Vencord's build-time globals, for Discord's desktop app. */
export const VENCORD_DEFINES: Record<string, string> = {
    IS_WEB: "false",
    IS_EXTENSION: "false",
    IS_USERSCRIPT: "false",
    IS_STANDALONE: "false",
    IS_UPDATER_DISABLED: "true",
    IS_DEV: "false",
    IS_REPORTER: "false",
    IS_ANTI_CRASH_TEST: "false",
    IS_DISCORD_DESKTOP: "true",
    IS_VESKTOP: "false",
    IS_EQUIBOP: "false",
    VERSION: '"vantacord"',
    BUILD_TIMESTAMP: "0",
};
