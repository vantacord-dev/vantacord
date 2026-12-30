// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";

import { canonicalizeMatch } from "../src/core/patcher/source";

const store: Record<string, unknown> = {};
vi.mock("@api/Settings", () => ({
    definePluginSettings: (defs: Record<string, { options: { value: string; default?: boolean }[] }>) => {
        store.platform = defs.platform?.options.find(o => o.default)?.value;
        return { store };
    },
}));

const { default: plugin } = await import("../src/vencord/plugins/platformSpoofer");

// Shaped like Discord's gateway socket code around the identify payload (build 700817).
const IDENTIFY =
    "_doIdentify(){let t=this.token;window._ws=null,null!=n&&n.readyState===1?this.reuse(n):this.connect();" +
    "let{properties:s={},presence:a}=e;let r={token:t,capabilities:1767421,properties:s,presence:a};this.send(2,r)}";

describe("PlatformSpoofer", () => {
    it("changes only the identify properties, merged over Discord's own", () => {
        const patch = plugin.patches?.[0];
        expect(IDENTIFY.includes(patch?.find as string)).toBe(true);
        let code = IDENTIFY;
        for (const { match, replace } of [patch?.replacement].flat()) {
            const re = canonicalizeMatch(match as RegExp) as RegExp;
            expect(re.test(code)).toBe(true);
            code = code.replace(re, replace as string);
        }
        expect(code).toContain(";false&&n.readyState===1?this.reuse(n):this.connect();");
        expect(code).toContain("properties:{...s,...$self.getPlatform()},presence:a");
    });

    it("labels the client by the chosen platform and touches nothing else", () => {
        const getPlatform = (plugin as unknown as { getPlatform(): Record<string, string> }).getPlatform;
        expect(getPlatform()).toEqual({ browser: "Discord Client" });
        store.platform = "android";
        expect(getPlatform()).toEqual({ browser: "Discord Android" });
        store.platform = "vr";
        expect(getPlatform()).toEqual({ os: "android", browser: "Discord VR", device: "Discord VR" });
    });
});
