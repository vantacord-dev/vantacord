// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

// The injector's plugin catalog: choosing which built-in plugins go into the build.

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

import type { InjectorApi, Snapshot } from "../src/api";
import { DEFAULT_SETTINGS } from "../src/types";
import { Plugins } from "../src/ui/pages/Plugins";

function snapshot(overrides: Partial<Snapshot> = {}): Snapshot {
    return {
        version: "0.1.0",
        platform: "win32",
        dataDir: "C:\\data",
        installations: [],
        processes: [],
        settings: { ...DEFAULT_SETTINGS, excludedPlugins: ["Translate"] },
        runtimeDeployed: true,
        repoRoot: "C:\\repo",
        plugins: [
            { name: "Settings", description: "core", authors: [], required: true, included: true },
            { name: "Translate", description: "t", authors: ["a"], required: false, included: true },
            { name: "Unindent", description: "u", authors: ["b"], required: false, included: true },
        ],
        building: false,
        userPlugins: [],
        ...overrides,
    } as Snapshot;
}

async function render(snap: Snapshot) {
    const setSettings = vi.fn(async (s: unknown) => s);
    (window as unknown as { vantacord: Partial<InjectorApi> }).vantacord = { setSettings } as Partial<InjectorApi>;
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    document.body.replaceChildren(host);
    const refresh = vi.fn(async () => {});
    await act(async () => createRoot(host).render(createElement(Plugins, { snapshot: snap, refresh })));
    return { host, setSettings, refresh };
}

describe("plugin catalog", () => {
    it("shows a build toggle per optional plugin and saves the choice", async () => {
        const { host, setSettings } = await render(snapshot());
        const boxes = [...host.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
        expect(boxes.map(b => [b.getAttribute("aria-label"), b.checked])).toEqual([
            ["Include Translate in the build", false],
            ["Include Unindent in the build", true],
        ]);
        expect(host.textContent).toContain("Always");
        // Translate is excluded in settings but in the deployed build: a rebuild is pending.
        expect(host.textContent).toContain("Build again to apply it");

        await act(async () => boxes[1]?.click());
        expect(setSettings).toHaveBeenCalledWith(
            expect.objectContaining({ excludedPlugins: ["Translate", "Unindent"] }),
        );
        await act(async () => boxes[0]?.click());
        expect(setSettings).toHaveBeenLastCalledWith(expect.objectContaining({ excludedPlugins: [] }));
    });

    it("is read-only without a source checkout", async () => {
        const { host } = await render(
            snapshot({
                repoRoot: null,
                settings: DEFAULT_SETTINGS,
                plugins: [{ name: "Translate", description: "t", authors: [], required: false, included: false }],
            }),
        );
        expect(host.querySelectorAll("input[type=checkbox]")).toHaveLength(0);
        expect(host.textContent).toContain("No");
        expect(host.textContent).not.toContain("Build again");
    });
});
