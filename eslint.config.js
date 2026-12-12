// SPDX-License-Identifier: GPL-3.0-or-later

import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig(
    globalIgnores(["**/dist/**", "**/node_modules/**", "release/**", "coverage/**", ".cache/**"]),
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
);
