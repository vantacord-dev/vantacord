// SPDX-License-Identifier: GPL-3.0-or-later

import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
    resolve: {
        // Tests run against source, so they never depend on a stale build.
        alias: { "@vantacord/shared": fileURLToPath(new URL("./packages/shared/src/index.ts", import.meta.url)) },
    },
    test: {
        include: ["packages/*/test/**/*.test.ts"],
        testTimeout: 20_000,
    },
});
