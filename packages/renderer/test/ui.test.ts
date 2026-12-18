// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { VERSION } from "@vantacord/shared";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { PluginDefinition } from "../src/api/types";
import { OptionType } from "../src/api/types";
import { QuickCssTab, debugInfo, matchesSearch } from "../src/components/SettingsSection";
import { dockStyle, readOffset, Toolbar } from "../src/components/Toolbar";
import { EXIT_MS } from "../src/components/ui";
import { PluginManager, setActivePlugins } from "../src/core/plugins";
import { memoryBackend, setActiveSettings, SettingsStore } from "../src/core/settings";
import { HOST_ID, openSettings, setLayer, startUi, stopUi } from "../src/core/ui";
import { _setCommon } from "../src/core/webpack/common";
import settingsPlugin, { addSection, SECTION_KEY, sidebarEntry } from "../src/plugins/settings";

declare global {
    var IS_REACT_ACT_ENVIRONMENT: boolean;
}

function plugin(name: string, extra: Partial<PluginDefinition> = {}): PluginDefinition {
    return {
        name,
        description: `${name} does things`,
        authors: ["Tester"],
        dependencies: [],
        required: false,
        start() {},
        stop() {},
        ...extra,
    };
}

const schema = {
    greeting: { type: OptionType.STRING, description: "What to say", default: "hi" },
    count: { type: OptionType.NUMBER, description: "How many", default: 1 },
    loud: { type: OptionType.BOOLEAN, description: "Shout" },
    mode: {
        type: OptionType.SELECT,
        description: "Mode",
        options: [
            { label: "Calm", value: "calm", default: true },
            { label: "Wild", value: "wild" },
        ],
    },
};

let settings: SettingsStore;
let manager: PluginManager;

const $ = <T extends Element = HTMLElement>(selector: string) => document.querySelector<T>(selector);
const $$ = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)];
const byText = (selector: string, text: string) => $$(selector).find(e => e.textContent?.trim() === text);
const click = (el: Element | null | undefined) => act(() => (el as HTMLElement).click());
/** Sets an input's value the way a user typing does, so React's onChange fires. */
function type(el: Element | null | undefined, value: string) {
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    act(() => {
        setter?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    _setCommon({ React: React as never, createRoot: createRoot as never });
});

beforeEach(async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    settings = new SettingsStore(memoryBackend());
    setActiveSettings(settings);
    manager = new PluginManager(settings);
    setActivePlugins(manager);
    manager.register(plugin("Alpha", { settings: schema, enabledByDefault: true }));
    manager.register(plugin("Beta", { authors: ["Someone Else"], hosts: ["api.example.com"] }));
    manager.register(plugin("Core", { required: true }));
    manager.register(settingsPlugin);
    await manager.startAll();
    act(() => void startUi());
});

afterEach(() => {
    act(() => stopUi());
    vi.restoreAllMocks();
    document.body.innerHTML = "";
});

describe("settings window", () => {
    it("opens as a labelled dialog, switches tabs and closes on Escape after its exit animation", async () => {
        expect(document.getElementById(HOST_ID)).not.toBeNull();
        act(() => openSettings());
        const dialog = $("[role=dialog]");
        expect(dialog?.getAttribute("aria-modal")).toBe("true");
        expect(byText("[role=tab]", "Plugins")?.getAttribute("aria-selected")).toBe("true");
        click(byText("[role=tab]", "Vantacord"));
        expect($(".vc-pre")?.textContent).toContain(`Vantacord ${VERSION}`);
        act(() => {
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
        });
        expect($(".vc-backdrop")?.getAttribute("data-closing")).toBe("true");
        await act(() => new Promise(resolve => setTimeout(resolve, EXIT_MS + 20)));
        expect($("[role=dialog]")).toBeNull();
    });

    it("lists, searches and toggles plugins; required ones cannot be turned off", async () => {
        act(() => openSettings("plugins"));
        const names = () => $$(".vc-card-name").map(e => e.textContent);
        expect(names()).toEqual(["Alpha", "Beta", "Core", "Settings"]);

        type($("input[type=search]"), "someone");
        expect(names()).toEqual(["Beta"]);
        expect($$(".vc-card-hosts").map(e => e.textContent)).toEqual(["Contacts api.example.com"]);
        type($("input[type=search]"), "");

        const coreSwitch = $("[aria-label='Disable Core']") as HTMLButtonElement;
        expect(coreSwitch.disabled).toBe(true);

        const betaSwitch = $("[aria-label='Enable Beta']");
        await act(async () => (betaSwitch as HTMLElement).click());
        expect(settings.getPluginEnabled("Beta")).toBe(true);
        expect($("[aria-label='Disable Beta']")?.getAttribute("aria-checked")).toBe("true");
    });

    it("shows tags and slash commands under the authors, and finds plugins by them", () => {
        manager.register(
            plugin("Gamma", { tags: ["Voice"], commands: [{ name: "fakemute" }, { name: "fakedeafen" }] }),
        );
        act(() => openSettings("plugins"));
        const tagsOf = (name: string) =>
            $$(".vc-card")
                .find(c => c.querySelector(".vc-card-name")?.textContent === name)
                ?.querySelectorAll(".vc-card-tags .vc-tag");
        expect([...(tagsOf("Gamma") ?? [])].map(t => t.textContent)).toEqual(["Voice", "/fakemute", "/fakedeafen"]);
        expect([...(tagsOf("Settings") ?? [])].map(t => t.textContent)).toEqual(["Utility"]);
        expect(tagsOf("Beta")?.length ?? 0).toBe(0);
        type($("input[type=search]"), "fakedeafen");
        expect($$(".vc-card-name").map(e => e.textContent)).toEqual(["Gamma"]);
    });

    it("edits a plugin's settings with validation", () => {
        act(() => openSettings("plugins", "Alpha"));
        const values = settings.pluginSettings("Alpha", schema);
        const inputs = $$(".vc-input");
        expect((inputs[0] as HTMLInputElement).value).toBe("hi");

        type(inputs[0], "hello");
        expect(values.greeting).toBe("hello");

        type(inputs[1], "abc");
        expect($("[role=alert]")?.textContent).toBe("Enter a number");
        expect(values.count).toBe(1);
        type(inputs[1], "5");
        expect(values.count).toBe(5);
        expect($("[role=alert]")).toBeNull();

        click($("[role=switch]"));
        expect(values.loud).toBe(true);

        const select = $<HTMLSelectElement>("select") as HTMLSelectElement;
        act(() => {
            select.value = "1";
            select.dispatchEvent(new Event("change", { bubbles: true }));
        });
        expect(values.mode).toBe("wild");

        click(byText("button", "← All plugins"));
        expect($$(".vc-card").length).toBe(4);
    });

    it("saves a profile and switches back to it from the Profiles tab", async () => {
        act(() => openSettings("profiles"));
        expect($(".vc-content")?.textContent).toContain("No profiles yet.");
        type($("input[placeholder^='Profile name']"), "Gaming");
        click(byText("button", "Save profile"));
        expect($(".vc-content")?.textContent).toContain("1 plugins on · active");

        await act(async () => void (await manager.setEnabled("Alpha", false)));
        expect($(".vc-content")?.textContent).toContain("active, changed since");
        await act(async () => byText("button", "Switch to it")?.click());
        await act(() => new Promise(r => setTimeout(r, 0)));
        expect(manager.choices()["Alpha"]).toBe(true);
        // Outside a server (no Discord stores here) there is nothing to add.
        expect((byText("button", "Add the server you're in") as HTMLButtonElement).disabled).toBe(true);
    });

    it("imports a Vencord export after showing what it changes", async () => {
        act(() => openSettings("vantacord"));
        const input = $<HTMLInputElement>("input[type=file]") as HTMLInputElement;
        const file = new File(
            [
                JSON.stringify({
                    settings: { plugins: { Beta: { enabled: true }, Alpha: { count: 7 }, Gone: { enabled: true } } },
                }),
            ],
            "vencord-settings-backup.json",
            { type: "application/json" },
        );
        Object.defineProperty(input, "files", { value: [file], configurable: true });
        await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
        await act(() => new Promise(r => setTimeout(r, 0)));
        const preview = $(".vc-content")?.textContent ?? "";
        expect(preview).toContain("Turn on: Beta");
        expect(preview).toContain("1 settings for Alpha");
        expect(preview).toContain("Not in Vantacord, so left out: Gone");
        expect(settings.getPluginEnabled("Beta")).toBeUndefined();

        await act(async () => byText("button", "Import")?.click());
        await act(() => new Promise(r => setTimeout(r, 0)));
        expect(settings.getPluginEnabled("Beta")).toBe(true);
        expect(settings.pluginSettings("Alpha", schema).count).toBe(7);
        expect(byText("button", "Import")).toBeUndefined();
    });

    it("contains a page that throws", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const Broken = () => {
            throw new Error("kaput");
        };
        manager.register(
            plugin("Fragile", { settings: { x: { type: OptionType.COMPONENT, description: "x", component: Broken } } }),
        );
        act(() => openSettings("plugins", "Fragile"));
        expect($("[role=alert]")?.textContent).toContain("could not be shown: kaput");
        expect(byText("button", "← All plugins")).toBeDefined();
    });
});

describe("toolbar and quick toggles", () => {
    it("is shown by the Settings plugin and toggles non-required plugins", async () => {
        expect($("[role=toolbar]")).not.toBeNull();
        click($("[aria-label='Quick plugin toggles']"));
        const labels = $$(".vc-popover .vc-field-label").map(e => e.textContent);
        expect(labels).toEqual(["Alpha", "Beta"]);
        const alpha = $$(".vc-popover [role=switch]")[0] as HTMLElement;
        await act(async () => alpha.click());
        expect(settings.getPluginEnabled("Alpha")).toBe(false);

        click($("[aria-label='Vantacord settings']"));
        expect($("[role=dialog][aria-modal=true]")).not.toBeNull();
    });

    it("shows a plugin's on/off settings in the quick panel", () => {
        click($("[aria-label='Quick plugin toggles']"));
        expect($("[aria-label='Beta options']")).toBeNull();
        click($("[aria-label='Alpha options']"));
        expect($$(".vc-quick-options .vc-field-label").map(e => e.textContent)).toEqual(["Loud"]);
        click($(".vc-quick-options [role=switch]"));
        expect(settings.pluginSettings("Alpha", schema).loud).toBe(true);
        expect($(".vc-quick-options [role=switch]")?.getAttribute("aria-checked")).toBe("true");
        click($("[aria-label='Alpha options']"));
        expect($(".vc-quick-options")).toBeNull();
    });

    it("follows the showToolbar setting", () => {
        const values = settings.pluginSettings("Settings", settingsPlugin.settings ?? {});
        act(() => void (values["showToolbar"] = false));
        expect($("[role=toolbar]")).toBeNull();
        act(() => void (values["showToolbar"] = true));
        expect($("[role=toolbar]")).not.toBeNull();
    });

    it("renders in any corner", () => {
        act(() => setLayer("t2", React.createElement(Toolbar, { corner: "top-left" })));
        expect($("[data-corner=top-left]")).not.toBeNull();
    });

    it("moves with the arrow keys on its grip, saves the spot, and goes back on double-click", () => {
        const grip = $("[aria-label='Move toolbar']") as HTMLElement;
        const dock = () => $("[data-corner=bottom-right]") as HTMLElement;
        act(() => void grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true })));
        act(() => void grip.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true })));
        expect(settings.getCore("toolbarOffset", {})).toEqual({ x: 16, y: 16 });
        expect(dock().style.right).toBe("32px");
        act(() => void grip.dispatchEvent(new MouseEvent("dblclick", { bubbles: true })));
        expect(settings.getCore("toolbarOffset", {})).toEqual({ x: 0, y: 0 });
        expect(dock().style.bottom).toBe("16px");
    });
});

describe("QuickCSS editor", () => {
    it("loads, edits and saves through the bridge", async () => {
        let stored = "a{}";
        const set = vi.fn(async (css: string) => void (stored = css));
        window.VantacordNative = {
            settings: { get: () => ({}), set: async () => {}, onChange: () => () => {} },
            quickCss: { get: async () => stored, set, onChange: () => () => {} },
            runtime: { getVersion: () => "t", getInfo: () => ({}) as never },
            log: () => {},
            openExternal: async () => {},
            pluginHelper: async () => undefined,
        };
        const host = document.createElement("div");
        document.body.appendChild(host);
        const root = createRoot(host);
        await act(async () => root.render(React.createElement(QuickCssTab)));
        const area = host.querySelector("textarea") as HTMLTextAreaElement;
        expect(area.value).toBe("a{}");
        type(area, "b{color:red}");
        expect(host.textContent).toContain("Unsaved changes");
        await act(async () => byText("button", "Save")?.click());
        expect(set).toHaveBeenCalledWith("b{color:red}");
        expect(host.textContent).toContain("Saved");
        act(() => root.unmount());
        Reflect.deleteProperty(window, "VantacordNative");
    });
});

describe("Discord settings integration", () => {
    const layout = [
        { key: "user_section", type: 1 },
        { key: "billing_section", type: 1 },
        { key: "utility_section", type: 1 },
    ];

    it("adds the section at the chosen place, only at the root and only once", () => {
        const keys = (l: unknown) => (l as { key: string }[]).map(n => n.key);
        expect(keys(addSection(layout, "$Root", "aboveNitro"))).toEqual([
            "user_section",
            SECTION_KEY,
            "billing_section",
            "utility_section",
        ]);
        expect(keys(addSection(layout, "$Root", "belowNitro"))).toEqual([
            "user_section",
            "billing_section",
            SECTION_KEY,
            "utility_section",
        ]);
        expect(keys(addSection(layout, "$Root", "bottom"))).toEqual([
            "user_section",
            "billing_section",
            "utility_section",
            SECTION_KEY,
        ]);
        expect(addSection(layout, "$Root", "hidden")).toBe(layout);
        expect(addSection(layout, "other", "top")).toBe(layout);
        const once = addSection(layout, "$Root", "top") as unknown[];
        expect(addSection(once, "$Root", "top")).toBe(once);
    });

    it("builds item -> panel -> category -> custom nodes with a stable component", () => {
        const item = sidebarEntry("plugins", "Plugins") as {
            type: number;
            icon: () => unknown;
            buildLayout(): { buildLayout(): { buildLayout(): { type: number; Component: unknown }[] }[] }[];
        };
        expect(item.type).toBe(2);
        expect(item.icon()).toBeTruthy();
        const custom = item.buildLayout()[0]?.buildLayout()[0]?.buildLayout()[0];
        expect(custom?.type).toBe(19);
        const again = (sidebarEntry("plugins", "Plugins") as typeof item)
            .buildLayout()[0]
            ?.buildLayout()[0]
            ?.buildLayout()[0];
        expect(again?.Component).toBe(custom?.Component);
    });

    it("its buildLayout passes the layout through when anything fails", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const original = [{ key: "user_section", type: 1 }];
        expect(settingsPlugin.buildLayout({ key: "$Root", buildLayout: () => original })).toHaveLength(2);
        setActiveSettings(undefined);
        expect(settingsPlugin.buildLayout({ key: "$Root", buildLayout: () => original })).toBe(original);
    });
});

describe("helpers", () => {
    it("keep the dock offset sane and inside the window", () => {
        expect(readOffset({ x: -5, y: "a" })).toEqual({ x: 0, y: 0 });
        expect(readOffset(null)).toEqual({ x: 0, y: 0 });
        expect(dockStyle("top-left", { x: 5000, y: 10 }, 1000, 800)).toEqual({ left: 16 + 880, top: 50 });
    });

    it("search needs every word; diagnostics list versions and failures only", () => {
        const status = {
            name: "Alpha",
            description: "does things",
            authors: ["Tester"],
            required: false,
            enabled: true,
            started: true,
            restartNeeded: false,
        };
        expect(matchesSearch(status, "alpha tester")).toBe(true);
        expect(matchesSearch(status, "alpha nobody")).toBe(false);
        const text = debugInfo(undefined, [status, { ...status, name: "Bad", started: false, error: "boom" }]);
        expect(text).toContain("Plugins running: Alpha");
        expect(text).toContain("Failed: Bad (boom)");
    });
});
