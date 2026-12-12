// SPDX-License-Identifier: GPL-3.0-or-later

import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
    globalIgnores([
        "**/dist/**",
        "**/node_modules/**",
        "release/**",
        "coverage/**",
        ".cache/**",
        // Copied from Vencord and kept as upstream wrote it (checked by tsconfig.vencord.json instead).
        "packages/renderer/vendor/**",
        "packages/renderer/src/vencord/**",
        "!packages/renderer/src/vencord/adapter.ts",
        "!packages/renderer/src/vencord/bootstrap.ts",
        "!packages/renderer/src/vencord/setGlobals.ts",
        "!packages/renderer/src/vencord/globals.d.ts",
        "!packages/renderer/src/vencord/ambient.d.ts",
        "!packages/renderer/src/vencord/shims/**",
        "!packages/renderer/src/vencord/api/Settings.ts",
        "!packages/renderer/src/vencord/api/PluginManager.ts",
        "!packages/renderer/src/vencord/api/Badges.ts",
        "!packages/renderer/src/vencord/api/index.ts",
        "!packages/renderer/src/vencord/api/MessageEvents.ts",
        "!packages/renderer/src/vencord/utils/intlHash.ts",
    ]),
    js.configs.recommended,
    tseslint.configs.strict,
    {
        rules: {
            "@typescript-eslint/no-explicit-any": "error",
            "@typescript-eslint/consistent-type-imports": "error",
            "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
            eqeqeq: ["error", "always", { null: "ignore" }],
            "no-console": "off",
        },
    },
    {
        // Patch regexes use `\i` as Vantacord's identifier placeholder (see canonicalizeMatch).
        files: ["packages/renderer/src/plugins/**", "userplugins/**", "packages/renderer/test/**"],
        rules: { "no-useless-escape": "off" },
    },
    {
        // Vantacord's own files in the Vencord layer mirror Vencord's loosely typed API.
        files: ["packages/renderer/src/vencord/**", "packages/renderer/test/vencord.test.ts"],
        rules: { "@typescript-eslint/no-explicit-any": "off", "@typescript-eslint/no-empty-object-type": "off" },
    },
);
