// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";

import { chunkReferences } from "../src/core/patcher/report";
import { _resetSourcePatches, addSourcePatches, dryRunPatches } from "../src/core/patcher/source";

afterEach(() => _resetSourcePatches());

describe("patch report", () => {
    it("finds chunk ids loaded through the chunk loader", () => {
        const ids = chunkReferences(['Promise.all([n.e("12"),n.e(345)]).then(n.bind(n,6))', "r.e(7)"]);
        expect([...ids].sort()).toEqual(["12", "345", "7"]);
    });

    it("tells applying, missing, ineffective and breaking patches apart without running modules", () => {
        addSourcePatches("P", [
            { find: "alpha", replacement: { match: /return 1/, replace: "return 2" } },
            { find: "nowhere", replacement: { match: /x/, replace: "y" } },
            { find: "alpha", replacement: { match: /not-there/, replace: "z" } },
            { find: "alpha", replacement: { match: /return 1/, replace: "return +* broken" } },
        ]);
        const sources = new Map([["1", 'function(e){"alpha";throw new Error("must not run");return 1}']]);
        expect(dryRunPatches(sources).map(r => r.outcome)).toEqual(["applies", "noModule", "noEffect", "breaks"]);
    });

    it("reports a module an all-places patch breaks even when it applies elsewhere", () => {
        addSourcePatches("P", [
            { find: "beta", replacement: { match: /navId:/, replace: "a:arguments,navId:", all: true } },
        ]);
        const sources = new Map([
            ["1", 'function(){"beta";return{navId:1}}'],
            ["2", 'function(){"beta";class C{x={navId:1}}}'],
        ]);
        const [result] = dryRunPatches(sources);
        expect(result).toMatchObject({ outcome: "applies", detail: "1" });
        expect(result?.broken).toMatch(/^2: SyntaxError/);
    });
});
