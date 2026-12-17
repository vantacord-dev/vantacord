// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
    validateBackupId,
    validateBuildMode,
    validateChannel,
    validateFolder,
    validateInstallId,
    validateKnownPath,
    validateOperation,
    validateSettingsUpdate,
} from "../src/api";
import { parseArgs } from "../src/cli";
import { packageHolding } from "../src/install";
import { parsePs, parseTasklist } from "../src/process";
import { findRepoRoot } from "../src/service";
import { InstallState, sanitizeSettings } from "../src/state";
import { Transaction } from "../src/transaction";
import { DEFAULT_SETTINGS } from "../src/types";
import { resolvePaths } from "../src/paths";
import { memoryLogger, tempDir } from "./helpers";

describe("IPC validators", () => {
    const known = new Set(["0123456789ab"]);

    it("accept only detected installation ids", () => {
        expect(validateInstallId("0123456789ab", known)).toBe("0123456789ab");
        expect(() => validateInstallId("fedcba987654", known)).toThrow(/Unknown installation/);
        expect(() => validateInstallId("../../etc", known)).toThrow(/Invalid/);
        expect(() => validateInstallId(42, known)).toThrow(/Invalid/);
    });

    it("accept only listed operations, channels, folders and modes", () => {
        expect(validateOperation("install")).toBe("install");
        expect(() => validateOperation("restore")).toThrow();
        expect(() => validateOperation("rm -rf")).toThrow();
        expect(validateChannel("ptb")).toBe("ptb");
        expect(() => validateChannel("PTB")).toThrow();
        expect(validateFolder("logs")).toBe("logs");
        expect(() => validateFolder("C:\\Windows")).toThrow();
        expect(validateBuildMode("production")).toBe("production");
        expect(() => validateBuildMode("--inspect")).toThrow();
    });

    it("keep backup ids inside the backups folder", () => {
        expect(validateBackupId("2026-12-12T01-00-00-000Z-ptb-1.0.1239")).toMatch(/ptb/);
        for (const bad of ["..", "../x", "a/b", "a\\b", ".hidden", "", "x".repeat(200)])
            expect(() => validateBackupId(bad)).toThrow();
    });

    it("only removes manual paths that are already listed", () => {
        expect(validateKnownPath("C:\\D", ["C:\\D"])).toBe("C:\\D");
        expect(() => validateKnownPath("C:\\Other", ["C:\\D"])).toThrow();
    });

    it("never lets the window change manual paths through settings", () => {
        const current = { ...DEFAULT_SETTINGS, manualPaths: ["C:\\D"] };
        const next = validateSettingsUpdate({ restartDiscordAfter: false, manualPaths: ["C:\\Evil"] }, current);
        expect(next).toEqual({ ...current, restartDiscordAfter: false });
        expect(() => validateSettingsUpdate({ logLevel: "trace" }, current)).toThrow();
        expect(() => validateSettingsUpdate({ closeDiscordAutomatically: "yes" }, current)).toThrow();
        expect(() => validateSettingsUpdate(null, current)).toThrow();
    });

    it("accepts plugin names to leave out of builds, nothing else", () => {
        const next = validateSettingsUpdate(
            { excludedPlugins: ["Translate", "Translate", "GhostClient"] },
            DEFAULT_SETTINGS,
        );
        expect(next.excludedPlugins).toEqual(["Translate", "GhostClient"]);
        expect(() => validateSettingsUpdate({ excludedPlugins: ["--production"] }, DEFAULT_SETTINGS)).toThrow();
        expect(() => validateSettingsUpdate({ excludedPlugins: ["a,b"] }, DEFAULT_SETTINGS)).toThrow();
        expect(() => validateSettingsUpdate({ excludedPlugins: ["x y"] }, DEFAULT_SETTINGS)).toThrow();
        expect(() => validateSettingsUpdate({ excludedPlugins: "Translate" }, DEFAULT_SETTINGS)).toThrow();
        expect(sanitizeSettings({ excludedPlugins: ["Ok", "not ok", 5] }).excludedPlugins).toEqual(["Ok"]);
    });
});

describe("stored settings", () => {
    it("falls back to defaults field by field", () => {
        expect(
            sanitizeSettings({ logLevel: "nope", restartDiscordAfter: false, manualPaths: ["a", "a", 3, ""] }),
        ).toEqual({
            ...DEFAULT_SETTINGS,
            restartDiscordAfter: false,
            manualPaths: ["a"],
        });
        expect(sanitizeSettings("garbage")).toEqual(DEFAULT_SETTINGS);
    });
});

describe("install state", () => {
    let dir: string;
    let cleanup: () => Promise<void>;
    beforeEach(async () => {
        ({ dir, cleanup } = await tempDir());
    });
    afterEach(() => cleanup());

    it("persists records across loads", async () => {
        const paths = resolvePaths(join(dir, "data"));
        const state = await InstallState.load(paths);
        const record = {
            installId: "0123456789ab",
            channel: "ptb" as const,
            installDir: "x",
            resourcesDir: "y",
            discordVersion: "1",
            vantacordVersion: "0.1.0",
            originalSha256: "abc",
            backupId: "b",
            installedAt: "t",
            updatedAt: "t",
        };
        await state.set(record);
        expect((await InstallState.load(paths)).get(record.installId)).toEqual(record);
        await state.remove(record.installId);
        expect((await InstallState.load(paths)).all()).toEqual([]);
    });
});

describe("Transaction", () => {
    it("undoes completed steps in reverse order on failure", async () => {
        const order: string[] = [];
        const tx = new Transaction(memoryLogger().log);
        await tx.step(
            "a",
            () => order.push("do a"),
            () => void order.push("undo a"),
        );
        await tx.step(
            "b",
            () => order.push("do b"),
            () => void order.push("undo b"),
        );
        const error = await tx.step("c", () => Promise.reject(new Error("boom"))).catch((e: unknown) => e);
        expect(order).toEqual(["do a", "do b", "undo b", "undo a"]);
        expect(error).toMatchObject({ step: "c", rolledBack: true });
        expect(tx.completed).toEqual(["a", "b"]);
    });

    it("reports an incomplete rollback and keeps undoing the rest", async () => {
        const order: string[] = [];
        const tx = new Transaction(memoryLogger().log);
        await tx.step(
            "a",
            () => undefined,
            () => void order.push("undo a"),
        );
        await tx.step(
            "b",
            () => undefined,
            () => {
                throw new Error("cannot undo b");
            },
        );
        const error = await tx
            .step("c", () => {
                throw new Error("boom");
            })
            .catch((e: unknown) => e);
        expect(order).toEqual(["undo a"]);
        expect(error).toMatchObject({ rolledBack: false });
        expect(String(error)).toMatch(/Rollback was incomplete/);
    });
});

describe("process list parsing", () => {
    it("parses tasklist CSV", () => {
        const output =
            '"System Idle Process","0","Services","0","8 K"\r\n"DiscordPTB.exe","27024","Console","1","150,000 K"\r\n"Discord.exe","1234","Console","1","90,000 K"\r\n';
        expect(parseTasklist(output)).toEqual([
            { name: "DiscordPTB.exe", pid: 27024 },
            { name: "Discord.exe", pid: 1234 },
        ]);
    });

    it("parses ps output with full paths", () => {
        expect(
            parsePs(
                "  1 /sbin/launchd\n 512 /Applications/Discord PTB.app/Contents/MacOS/Discord PTB\n77 DiscordCanary\n",
            ),
        ).toEqual([
            { pid: 1, name: "launchd" },
            { pid: 512, name: "Discord PTB" },
            { pid: 77, name: "DiscordCanary" },
        ]);
    });
});

describe("CLI arguments", () => {
    it("parses commands and options", () => {
        expect(parseArgs(["install", "--channel", "ptb", "--close"])).toMatchObject({
            command: "install",
            channel: "ptb",
            close: true,
        });
        expect(parseArgs([])).toMatchObject({ command: "help" });
        expect(() => parseArgs(["install", "--channel"])).toThrow(/needs a value/);
        expect(() => parseArgs(["install", "--force"])).toThrow(/Unknown option/);
    });
});

describe("findRepoRoot", () => {
    it("finds this checkout from inside a package", () => {
        expect(findRepoRoot(__dirname)).toBe(join(__dirname, "..", "..", ".."));
    });
});

describe("packageHolding", () => {
    it.runIf(process.platform === "win32")("names the packaged app whose storage received a new file", async () => {
        const { dir, cleanup } = await tempDir();
        try {
            const env = { APPDATA: join(dir, "Roaming"), LOCALAPPDATA: join(dir, "Local") };
            const target = join(dir, "Roaming", "Vantacord", "dist");
            expect(await packageHolding(target, env)).toBeNull();
            await mkdir(join(dir, "Local", "Packages", "Some.App_1234", "LocalCache", "Roaming", "Vantacord", "dist"), {
                recursive: true,
            });
            expect(await packageHolding(target, env)).toBe("Some.App_1234");
            expect(await packageHolding(join(dir, "Elsewhere"), env)).toBeNull();
        } finally {
            await cleanup();
        }
    });
});
