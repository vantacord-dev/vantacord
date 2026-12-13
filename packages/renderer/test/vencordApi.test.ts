// SPDX-License-Identifier: GPL-3.0-or-later

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "src");

function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
        entry.isDirectory()
            ? sources(join(dir, entry.name))
            : /\.(ts|tsx)$/.test(entry.name)
              ? [join(dir, entry.name)]
              : [],
    );
}

describe("Vencord compatibility globals", () => {
    // Patches reach these through the page's global, so a missing one only fails inside Discord:
    // a missing Notices broke Discord's READY handling in PTB (2026-12-12).
    it("provides every Vencord.Api.<name> that copied code uses", () => {
        const bootstrap = readFileSync(join(SRC, "vencord", "bootstrap.ts"), "utf8");
        const block = /Api: \{([^}]*)\}/.exec(bootstrap)?.[1] ?? "";
        const provided = new Set(
            block
                .split(",")
                .map(name => name.trim())
                .filter(Boolean),
        );
        const used = new Set<string>();
        for (const file of sources(SRC))
            for (const match of readFileSync(file, "utf8").matchAll(/\bVencord\.Api\.([A-Za-z]+)/g))
                used.add(match[1] ?? "");
        expect(used.size).toBeGreaterThan(0);
        expect([...used].filter(name => !provided.has(name))).toEqual([]);
    });
});
