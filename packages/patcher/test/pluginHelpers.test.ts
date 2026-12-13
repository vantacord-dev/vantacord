// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { pluginHelperFiles } from "../../../scripts/build";

describe("plugin helpers in Discord's main process", () => {
    const files = pluginHelperFiles();

    it("come from built-in and ported plugins only, never user plugins", () => {
        expect(files.map(f => f.name)).toEqual([
            "AIAssistant",
            "BetterAudioPlayer",
            "DirectFileDownload",
            "GhostClient",
            "GifProviderSwitcher",
            "MacOsButtons",
            "OpenInApp",
            "ShikiCodeblocks",
            "Translate",
            "VoiceMessages",
        ]);
        expect(files.every(f => !/[\\/]userplugins[\\/]/.test(f.file))).toBe(true);
    });

    // Security rule 2: no code the page can reach may start processes or run code it was sent.
    it("never start processes or evaluate code", () => {
        for (const { file } of files) {
            const source = readFileSync(file, "utf8");
            expect(source, file).not.toMatch(
                /child_process|\bspawn\(|\bexec(File|Sync)?\(|\beval\(|new Function\(|\bvm\b|worker_threads/,
            );
        }
    });
});
