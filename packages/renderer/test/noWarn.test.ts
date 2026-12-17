// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";

import { _resetSourcePatches, addSourcePatches, patchFactory, patchStatuses } from "../src/core/patcher/source";

afterEach(() => {
    _resetSourcePatches();
    vi.restoreAllMocks();
});

describe("noWarn patches", () => {
    it("stay quiet when they change nothing, and say so in their status", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        addSourcePatches("Quiet", [{ find: "marker", replacement: { match: /absent/, replace: "x", noWarn: true } }]);
        addSourcePatches("Loud", [{ find: "marker", replacement: { match: /absent/, replace: "x" } }]);
        patchFactory("m", (0, eval)(`0,(function(){return "marker"})`) as () => unknown);

        const messages = warn.mock.calls.map(call => call.join(" "));
        expect(messages.some(m => m.includes("Patch by Loud had no effect"))).toBe(true);
        expect(messages.some(m => m.includes("Patch by Quiet"))).toBe(false);
        expect(patchStatuses().find(s => s.plugin === "Quiet")?.noWarn).toBe(true);
    });
});
