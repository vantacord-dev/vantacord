// SPDX-License-Identifier: GPL-3.0-or-later

import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

import { VENCORD_DEFINES, vencordAliases } from "./scripts/vencord-paths.ts";

const root = fileURLToPath(new URL(".", import.meta.url));

export default defineConfig({
    resolve: {
        // Tests run against source, so they never depend on a stale build.
        alias: [
            {
                find: "@vantacord/shared",
                replacement: fileURLToPath(new URL("./packages/shared/src/index.ts", import.meta.url)),
            },
            // Vencord's aliases, for tests of the copied Vencord layer.
            ...vencordAliases(root).map(([alias, target]) => ({
                find: new RegExp(`^${alias.replace("/", "\\/")}(?=/|$)`),
                replacement: target.replaceAll("\\", "/"),
            })),
        ],
    },
    define: VENCORD_DEFINES,
    test: {
        include: ["packages/*/test/**/*.test.ts", "scripts/test/**/*.test.ts"],
        testTimeout: 20_000,
    },
});
