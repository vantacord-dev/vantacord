// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's entry points in Discord: a section in Discord's own settings, and the floating
// toolbar. The settings section uses Discord's settings layout builder; the layout node types and
// section keys were checked against Discord's web bundle (2026-12-12). The `.buildLayout().map`
// patch target was learned from Vencord's Settings plugin (GPL-3.0-or-later) and could not be
// checked: that code is in a chunk Discord loads on demand. FRAGILE.
// If the patch finds nothing, the toolbar and openSettings() still reach every page.

import { definePlugin, definePluginSettings } from "../../api/plugin";
import { OptionType } from "../../api/types";
import type { SettingsTab } from "../../core/ui";
import { removeLayer, setLayer } from "../../core/ui";
import { React } from "../../core/ui/react";
import { activeSettings } from "../../core/settings";
import { pluginLogger } from "../../core/plugins";
import { waitFor } from "../../core/webpack";
import { SettingsTabContent } from "../../components/SettingsSection";
import type { ToolbarCorner } from "../../components/Toolbar";
import { GearIcon, TogglesIcon, Toolbar } from "../../components/Toolbar";
import { injectStyles } from "../../styles";

const log = pluginLogger("Settings");

/** Discord's settings layout node types (values seen in its web bundle). Replaced by the live enum when found. */
let LayoutType = { SECTION: 1, SIDEBAR_ITEM: 2, PANEL: 3, CATEGORY: 5, CUSTOM: 19 };

export type SidebarLocation =
    "top" | "aboveNitro" | "belowNitro" | "aboveActivity" | "belowActivity" | "bottom" | "hidden";

/** Where each location goes: the key of a section in Discord's settings, and before or after it. */
const PLACES: Record<Exclude<SidebarLocation, "hidden">, { key: string; after: boolean }> = {
    top: { key: "user_section", after: false },
    aboveNitro: { key: "billing_section", after: false },
    belowNitro: { key: "billing_section", after: true },
    aboveActivity: { key: "games_and_apps_section", after: false },
    belowActivity: { key: "games_and_apps_section", after: true },
    bottom: { key: "utility_section", after: true },
};

export const SECTION_KEY = "vantacord_section";
const TOOLBAR_LAYER = "toolbar";

const settings = definePluginSettings({
    sidebarLocation: {
        type: OptionType.SELECT,
        description:
            "Where Vantacord appears in Discord's settings. Takes effect the next time Discord's settings open.",
        options: [
            { label: "At the very top", value: "top" },
            { label: "Above Nitro", value: "aboveNitro", default: true },
            { label: "Below Nitro", value: "belowNitro" },
            { label: "Above Activity", value: "aboveActivity" },
            { label: "Below Activity", value: "belowActivity" },
            { label: "At the very bottom", value: "bottom" },
            { label: "Not in Discord's settings", value: "hidden" },
        ],
    },
    showToolbar: {
        type: OptionType.BOOLEAN,
        description: "Show the floating Vantacord toolbar (settings and quick plugin toggles).",
        default: true,
    },
    toolbarCorner: {
        type: OptionType.SELECT,
        description: "Corner of the window for the toolbar.",
        options: [
            { label: "Bottom right", value: "bottom-right", default: true },
            { label: "Bottom left", value: "bottom-left" },
            { label: "Top right", value: "top-right" },
            { label: "Top left", value: "top-left" },
        ],
    },
});

interface LayoutNode {
    key?: string;
    type: number;
    [prop: string]: unknown;
}

const panelComponents = new Map<SettingsTab, () => React.ReactElement>();

/** One stable component per tab, so Discord's settings do not remount it on every render. */
function panelFor(tab: SettingsTab): () => React.ReactElement {
    let component = panelComponents.get(tab);
    if (!component) {
        component = function VantacordSettingsPanel() {
            injectStyles();
            return (
                <div className="vc-root">
                    <SettingsTabContent tab={tab} />
                </div>
            );
        };
        panelComponents.set(tab, component);
    }
    return component;
}

/**
 * A sidebar entry in Discord's settings: item -> panel -> category -> our component. Discord renders
 * a sidebar item's `icon`; without one, opening settings failed with React error #130 (PTB, 2026-12-12).
 */
export function sidebarEntry(tab: SettingsTab, title: string): LayoutNode {
    const key = `vantacord_${tab}`;
    return {
        key,
        type: LayoutType.SIDEBAR_ITEM,
        useTitle: () => title,
        icon: () => (tab === "plugins" ? <TogglesIcon /> : <GearIcon />),
        buildLayout: () => [
            {
                key: `${key}_panel`,
                type: LayoutType.PANEL,
                useTitle: () => title,
                buildLayout: () => [
                    {
                        key: `${key}_category`,
                        type: LayoutType.CATEGORY,
                        buildLayout: () => [
                            {
                                key: `${key}_custom`,
                                type: LayoutType.CUSTOM,
                                Component: panelFor(tab),
                                useSearchTerms: () => ["Vantacord", title],
                            },
                        ],
                    },
                ],
            },
        ],
    };
}

/** Adds Vantacord's section to the root of Discord's settings layout; anything else passes through. */
export function addSection(layout: unknown, builderKey: unknown, location: SidebarLocation): unknown {
    if (builderKey !== "$Root" || !Array.isArray(layout) || location === "hidden") return layout;
    if (layout.some(node => (node as LayoutNode | null)?.key === SECTION_KEY)) return layout;
    const section: LayoutNode = {
        key: SECTION_KEY,
        type: LayoutType.SECTION,
        useTitle: () => "Vantacord",
        buildLayout: () => [
            sidebarEntry("vantacord", "Vantacord"),
            sidebarEntry("plugins", "Plugins"),
            sidebarEntry("quickcss", "QuickCSS"),
            sidebarEntry("health", "Health"),
        ],
    };
    const place = PLACES[location];
    const index = layout.findIndex(node => (node as LayoutNode | null)?.key === place.key);
    const copy = [...layout];
    copy.splice(index === -1 ? copy.length : index + (place.after ? 1 : 0), 0, section);
    return copy;
}

const plugin = definePlugin({
    name: "Settings",
    description: "Adds Vantacord to Discord's settings and the floating toolbar.",
    authors: ["Vantacord"],
    dependencies: [],
    required: true,
    settings,
    patches: [
        {
            find: ".buildLayout().map",
            replacement: {
                match: /(\i)\.buildLayout\(\)(?=\.map)/,
                replace: "$self.buildLayout($1)",
            },
        },
    ],

    /** Called by Discord's patched settings code with each layout builder. */
    buildLayout(builder: { key?: unknown; buildLayout(): unknown }): unknown {
        const layout = builder.buildLayout();
        try {
            const values = activeSettings().pluginSettings("Settings", settings);
            return addSection(layout, builder.key, values.sidebarLocation as SidebarLocation);
        } catch (error) {
            log.error("Adding Vantacord to Discord's settings failed; showing them unchanged", error);
            return layout;
        }
    },

    unsubscribe: undefined as (() => void) | undefined,

    start() {
        waitFor<typeof LayoutType>(
            ["SECTION", "SIDEBAR_ITEM", "PANEL", "CATEGORY", "CUSTOM"],
            found => (LayoutType = found),
        );
        const store = activeSettings();
        const values = store.pluginSettings("Settings", settings);
        const render = () => {
            if (values.showToolbar) setLayer(TOOLBAR_LAYER, <Toolbar corner={values.toolbarCorner as ToolbarCorner} />);
            else removeLayer(TOOLBAR_LAYER);
        };
        render();
        this.unsubscribe = store.subscribe("plugins.Settings", render);
    },

    stop() {
        this.unsubscribe?.();
        this.unsubscribe = undefined;
        removeLayer(TOOLBAR_LAYER);
    },
});

export default plugin;
