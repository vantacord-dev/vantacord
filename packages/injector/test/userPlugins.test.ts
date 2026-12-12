// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { inspectPlugin, installPlugin, listUserPlugins, uninstallPlugin } from "../src/userPlugins";

let root: string;
let target: string;
beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), "vantacord-userplugins-"));
    target = join(root, "userplugins");
    mkdirSync(target);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function plugin(name: string, files: Record<string, string>): string {
    const dir = join(root, name);
    for (const [path, text] of Object.entries(files)) {
        mkdirSync(join(dir, path, ".."), { recursive: true });
        writeFileSync(join(dir, path), text);
    }
    return dir;
}

describe("PluginInstaller", () => {
    it("shows every file and flags risky code before installing", async () => {
        const dir = plugin("myPlugin", {
            "index.tsx": "export default definePlugin({ name: 'My' }); fetch('https://x.example');",
            "utils/helper.ts": "localStorage.getItem('x')",
            "native.ts": "export const a = 1;",
        });
        const review = await inspectPlugin(dir, target);
        expect(review.id).toBe("myPlugin");
        expect(review.files.map(f => f.path)).toEqual(["index.tsx", "native.ts", "utils/helper.ts"]);
        expect(review.warnings.join("\n")).toMatch(/native\.ts[\s\S]*storage[\s\S]*servers/);
        expect(review.alreadyInstalled).toBe(false);
    });

    it("installs exactly what was reviewed, and removes it again", async () => {
        const dir = plugin("myPlugin", { "index.ts": "reviewed" });
        const review = await inspectPlugin(dir, target);
        writeFileSync(join(dir, "index.ts"), "changed after review");
        await installPlugin(review, target);
        expect(readFileSync(join(target, "myPlugin", "index.ts"), "utf8")).toBe("reviewed");
        expect(await listUserPlugins(target)).toEqual(["myPlugin"]);
        expect((await inspectPlugin(dir, target)).alreadyInstalled).toBe(true);

        await expect(uninstallPlugin("../..", target)).rejects.toThrow(/not installed/);
        await uninstallPlugin("myPlugin", target);
        expect(await listUserPlugins(target)).toEqual([]);
    });

    it("installs a single file as a plugin folder", async () => {
        const file = join(root, "quick.tsx");
        writeFileSync(file, "export default {}");
        const review = await inspectPlugin(file, target);
        expect([review.id, review.files[0]?.path]).toEqual(["quick", "index.tsx"]);
    });

    it("refuses folders that are not plain plugin source", async () => {
        await expect(inspectPlugin(plugin("noIndex", { "a.ts": "" }), target)).rejects.toThrow(/index\.ts/);
        await expect(inspectPlugin(plugin("bin", { "index.ts": "", "x.exe": "MZ" }), target)).rejects.toThrow(
            /not a source file/,
        );
        await expect(inspectPlugin(plugin("bad name", { "index.ts": "" }), target)).rejects.toThrow(/folder name/);
        const linked = plugin("linked", { "index.ts": "" });
        try {
            symlinkSync(join(root, "bin"), join(linked, "link"), "junction");
        } catch {
            return; // Creating links needs extra rights on some systems.
        }
        await expect(inspectPlugin(linked, target)).rejects.toThrow(/link/);
    });
});
