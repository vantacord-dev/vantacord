// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Equicord (https://github.com/Equicord/Equicord) src/equicordplugins/profileSets/index.tsx at 978d3316; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { definePluginSettings } from "@api/Settings";
import { EquicordDevs } from "@utils/constants";
import { classNameFactory } from "@utils/css";
import definePlugin, { OptionType } from "@utils/types";
import { openPluginModal } from "@components/settings";

import { loadPresets } from "./utils/storage";

export const cl = classNameFactory("vc-profile-presets-");
export const settings = definePluginSettings({
    // Vantacord: the page lives here, since plugins cannot add their own settings pages.
    profileSets: {
        type: OptionType.COMPONENT,
        description: "Your saved profile sets",
        component: () => {
            const ProfileSetsTab = require("./components/profileSetsTab").default;
            return <ProfileSetsTab />;
        }
    },
    avatarSize: {
        type: OptionType.SLIDER,
        description: "Avatar size in preset list.",
        markers: [56, 64, 72, 80, 88, 96],
        default: 56,
        stickToMarkers: true
    },
});

export default definePlugin({
    name: "ProfileSets",
    description: "Allows you to save and load different profile presets.",
    tags: ["Appearance", "Customisation", "Utility"],
    authors: [EquicordDevs.omaw, EquicordDevs.justjxke],
    settings,
    toolboxActions: {
        "Open Profile Sets": () => {
            openPluginModal({ name: "ProfileSets" });
        },
    },

    start() {
        loadPresets("main");
    },
});
