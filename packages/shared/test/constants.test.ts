// SPDX-License-Identifier: GPL-3.0-or-later

import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
    compareVersions,
    err,
    INSTALL_STATUS_LABELS,
    INSTALL_STATUSES,
    isInstallStatus,
    isLogLevel,
    isReleaseChannel,
    ok,
    RELEASE_CHANNEL_LABELS,
    RELEASE_CHANNELS,
    VERSION,
} from "../src/index";

describe("constants", () => {
    it("VERSION matches the root package.json", () => {
        const root = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as {
            version: string;
        };
        expect(VERSION).toBe(root.version);
    });

    it("has a label for every channel and status", () => {
        expect(Object.keys(RELEASE_CHANNEL_LABELS).sort()).toEqual([...RELEASE_CHANNELS].sort());
        expect(Object.keys(INSTALL_STATUS_LABELS).sort()).toEqual([...INSTALL_STATUSES].sort());
    });
});

describe("type guards", () => {
    it("accept known values and reject everything else", () => {
        expect(isReleaseChannel("ptb")).toBe(true);
        expect(isReleaseChannel("development")).toBe(false);
        expect(isReleaseChannel(1)).toBe(false);
        expect(isInstallStatus("repair-required")).toBe(true);
        expect(isInstallStatus("broken")).toBe(false);
        expect(isLogLevel("warn")).toBe(true);
        expect(isLogLevel(undefined)).toBe(false);
    });
});

describe("compareVersions", () => {
    it("compares numerically, not lexically", () => {
        expect(compareVersions("1.0.10", "1.0.9")).toBe(1);
        expect(compareVersions("1.0.9", "1.0.10")).toBe(-1);
        expect(compareVersions("1.0", "1.0.0")).toBe(0);
        expect(compareVersions("22.12.0", "22.9.1")).toBe(1);
    });

    it("sorts malformed parts below valid ones", () => {
        expect(compareVersions("1.x", "1.0")).toBe(-1);
    });
});

describe("Result helpers", () => {
    it("build both variants", () => {
        expect(ok(5)).toEqual({ ok: true, value: 5 });
        const failure = err(new Error("x"));
        expect(failure.ok).toBe(false);
    });
});
