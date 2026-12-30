// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { pluginHelperFiles } from "../../../scripts/build";
import { isInside, safeName } from "../../renderer/src/vencord/shared/saveFiles";

describe("plugin helpers in Discord's main process", () => {
    const files = pluginHelperFiles();

    it("come from built-in and ported plugins only, never user plugins", () => {
        expect(files.map(f => f.name)).toEqual([
            "AIAssistant",
            "BetterAudioPlayer",
            "BigFileUpload",
            "DirectFileDownload",
            "FavoriteAnything",
            "GhostClient",
            "GifMaker",
            "GifProviderSwitcher",
            "MacOsButtons",
            "OpenInApp",
            "SavedMessages",
            "SaveVideos",
            "ScamLinkDetector",
            "ShikiCodeblocks",
            "SnipeAttachments",
            "SongLink",
            "Translate",
            "VoiceMessages",
            "VoiceServerInfo",
            "WordBomb",
            "XSOverlay",
            "ZipPreview",
        ]);
        expect(files.every(f => !/[\\/]userplugins[\\/]/.test(f.file))).toBe(true);
    });

    // Security rule 2: no code the page can reach may start processes (opening a path or URL launches an app) or run
    // code it was sent.
    it("never start processes or evaluate code", () => {
        for (const { file } of files) {
            const source = readFileSync(file, "utf8");
            expect(source, file).not.toMatch(
                /child_process|\bspawn\(|\bexec(File|Sync)?\(|\beval\(|new Function\(|\bvm\b|worker_threads|shell\.(openPath|showItemInFolder|openExternal)/,
            );
        }
    });

    it("keep saved files inside their folder, whatever a server, channel or file is called", () => {
        const base = join(tmpdir(), "saves");
        for (const name of ["..", ".", "...", " .. ", ". .", "a/../..", "..\\..", "C:\\x", "", "CON", "nul.txt"]) {
            const folder = safeName(name);
            expect(folder, JSON.stringify(name)).not.toMatch(/^[.\s]|[.\s]$|[/\\:]/);
            expect(isInside(join(base, folder, safeName(name), "file"), base), JSON.stringify(name)).toBe(true);
        }
        expect(safeName("CON")).toBe("_CON");
        expect(safeName("clip.mp4")).toBe("clip.mp4");
    });
});
