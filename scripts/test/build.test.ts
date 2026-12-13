// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { parseExclude, selectPlugins } from "../build";

const plugins = [
    { name: "Core", required: true },
    { name: "MessageEventsAPI", required: false },
    { name: "Unindent", required: false, dependencies: ["MessageEventsAPI"] },
    { name: "Chain", required: false, dependencies: ["Unindent"] },
    { name: "Translate", required: false },
];

describe("plugin selection", () => {
    it("leaves out the requested plugins", () => {
        expect(selectPlugins(plugins, ["Translate"])).toEqual({ excluded: new Set(["Translate"]), notes: [] });
    });

    it("keeps required plugins and reports unknown names", () => {
        const { excluded, notes } = selectPlugins(plugins, ["Core", "Nope"]);
        expect(excluded.size).toBe(0);
        expect(notes).toEqual(["Core: required, kept", "Nope: no such plugin, ignored"]);
    });

    it("keeps what an included plugin needs, through chains", () => {
        const { excluded, notes } = selectPlugins(plugins, ["MessageEventsAPI", "Unindent"]);
        expect(excluded.size).toBe(0);
        expect(notes).toContain("Unindent: kept, Chain needs it");
        expect(notes).toContain("MessageEventsAPI: kept, Unindent needs it");
        // Leaving out the whole chain works.
        expect(selectPlugins(plugins, ["MessageEventsAPI", "Unindent", "Chain"]).excluded.size).toBe(3);
    });

    it("parses --exclude and refuses anything that is not a plugin name", () => {
        expect(parseExclude(["--production", "--exclude=A,B", "--exclude", " C ,"])).toEqual(["A", "B", "C"]);
        expect(() => parseExclude(["--exclude=--production"])).toThrow(/Not a plugin name/);
        expect(() => parseExclude(["--exclude=a b"])).toThrow();
    });
});
