// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Illegalcord (https://github.com/ImHisako/Illegalcord) src/illegalcordplugins/platformSpoofer/index.tsx at 36c7015
// (Equicord's plugin) after review (see ASSUMPTIONS.md); its notice, if any, follows. Local changes are marked "Vantacord:".
// Vantacord: replaces Nightcord's version, which faked the whole device (OS, model, user agent) and closed the gateway on
// every start and stop; Discord ended those sessions, logging the user out. This one changes only how Discord labels the
// client when it connects, as Equicord does, and applies on reload.
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import definePlugin, { OptionType } from "@utils/types";

const settings = definePluginSettings({
    platform: {
        type: OptionType.SELECT,
        // Vantacord: Equicord shows this warning in an about box, which Vantacord does not render.
        description:
            "What platform to pretend you're on. Not guaranteed safe from warnings or bans; Xbox, PlayStation and VR may make your client look outdated.",
        restartNeeded: true,
        options: [
            { label: "Desktop", value: "desktop", default: true },
            { label: "Web", value: "web" },
            { label: "Android", value: "android" },
            { label: "iOS", value: "ios" },
            { label: "Xbox", value: "xbox" },
            { label: "Playstation", value: "playstation" },
            { label: "VR", value: "vr" },
        ],
    },
});

export default definePlugin({
    name: "PlatformSpoofer",
    description: "Spoof what platform or device you're on",
    tags: ["Utility"],
    authors: [
        { name: "Drag", id: 0n },
        { name: "neoarz", id: 0n },
    ], // Vantacord: not in Vantacord's EquicordDevs
    settings,
    patches: [
        {
            find: "_doIdentify(){",
            replacement: [
                {
                    // Don't reuse the socket Discord's early loader opened, so the spoofed identify is the first one sent.
                    match: /window._ws=null,null!=\i/,
                    replace: "false",
                },
                {
                    // Vantacord: updated for Discord build 700817.
                    match: /(?<=capabilities:\d+,properties:)(\i)/,
                    replace: "{...$1,...$self.getPlatform()}",
                },
            ],
        },
    ],
    // Vantacord: Equicord's extra arguments only served other plugins asking about other users; nothing here does.
    getPlatform() {
        switch (settings.store.platform ?? "desktop") {
            case "web":
                return { browser: "Discord Web" };
            case "ios":
                return { browser: "Discord iOS" };
            case "android":
                return { browser: "Discord Android" };
            case "xbox":
            case "playstation":
                return { browser: "Discord Embedded" };
            case "vr":
                return { os: "android", browser: "Discord VR", device: "Discord VR" };
            default:
                return { browser: "Discord Client" };
        }
    },
});
