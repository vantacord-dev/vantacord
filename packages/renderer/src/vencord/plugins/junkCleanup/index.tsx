// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Sqaaakoi/vc-junkCleanup (https://github.com/Sqaaakoi/vc-junkCleanup) index.tsx at 2a3b173
// after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
import { Devs } from "@utils/constants";
import definePlugin, { OptionType, PluginSettingDef } from "@utils/types";
import Patches from "./patches";
import { definePluginSettings } from "@api/Settings";
import { Forms } from "@api/nightcordCompat"; // Vantacord: older Vencord APIs
import { Link } from "@components/Link";

export const ParsedPatches = Object.entries(Patches).map(([patchName, { description, default: defaultValue, patches }]) => {
    return {
        name: patchName,
        setting: {
            type: OptionType.BOOLEAN,
            description,
            default: !!(defaultValue ?? true),
            restartNeeded: true
        } as PluginSettingDef,
        patches: (Array.isArray(patches) ? patches : [patches]).map(p => ({
            ...p,
            predicate: () => ((p?.predicate ?? (() => true))() && settings.store[patchName]) || settings.store.enableAllPatches
        })),
    };
});

const settings = definePluginSettings(Object.fromEntries([
    ...ParsedPatches.map(p => [p.name, p.setting]),
    ["enableAllPatches", {
        type: OptionType.BOOLEAN,
        description: "Enable all patches (intended for testing)",
        default: false,
        restartNeeded: true
    }]
]));

export default definePlugin({
    name: "JunkCleanup",
    description: "Another plugin that cleans up common annoyances in Discord",
    authors: [Devs.Sqaaakoi],
    settings,
    patches: ParsedPatches.flatMap(p => p.patches),
    tags: ["Appearance", "Utility"], // Vantacord: only known tags (the source had search words: junk, bloat, shop, nitro, ad)
    settingsAboutComponent: () => {
        return <div>
            <Forms.FormTitle>Total patch count: {ParsedPatches.length}</Forms.FormTitle>
            <Forms.FormTitle style={{ marginBottom: 0 }}><Link href="https://github.com/Sqaaakoi/vc-junkCleanup">View repository on GitHub</Link></Forms.FormTitle>
        </div>;
    }
});
