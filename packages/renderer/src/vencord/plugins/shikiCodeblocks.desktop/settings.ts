// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/plugins/shikiCodeblocks.desktop/settings.ts at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a modification for Discord's desktop app
 * Copyright (c) 2023 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { definePluginSettings } from "@api/Settings";
import { disableStyle, enableStyle } from "@api/Styles";
import { parseUrl } from "@utils/misc";
import { wordsFromPascal, wordsToTitle } from "@utils/text";
import { OptionType } from "@utils/types";

import { shiki } from "./api/shiki";
import { themes } from "./api/themes";
import deviconStyle from "./devicon.css?managed";
import { DeviconSetting, HighlighterSetting } from "./types";

const themeNames = Object.keys(themes) as (keyof typeof themes)[];

export type ShikiSettings = typeof settings.store;
export const settings = definePluginSettings({
    theme: {
        type: OptionType.SELECT,
        description: "Default themes",
        options: themeNames.map(themeName => ({
            label: wordsToTitle(wordsFromPascal(themeName)),
            value: themes[themeName],
            default: themes[themeName] === themes.DarkPlus,
        })),
        onChange: shiki.setTheme,
    },
    customTheme: {
        type: OptionType.STRING,
        // Vantacord: themes are fetched by the main-process helper, which only loads from GitHub and jsDelivr.
        description: "A link to a custom vscode theme, on raw.githubusercontent.com or cdn.jsdelivr.net",
        placeholder: themes.MaterialCandy,
        onChange: value => {
            shiki.setTheme(value || settings.store.theme);
        },
    },
    tryDiscordHighlighter: {
        type: OptionType.SELECT,
        displayName: "Try Discord's highlighter",
        description: "Use the more lightweight default Discord highlighter and theme.",
        options: [
            {
                label: "Never",
                value: HighlighterSetting.Never,
            },
            {
                label: "Prefer Shiki instead of Discord's highlighter",
                value: HighlighterSetting.Secondary,
                default: true,
            },
            {
                label: "Prefer Discord's highlighter instead of Shiki",
                value: HighlighterSetting.Primary,
            },
            {
                label: "Always",
                value: HighlighterSetting.Always,
            },
        ],
    },
    useDevIcon: {
        type: OptionType.SELECT,
        // Vantacord: icons need the devicon font, which Discord's CSP blocks (see devicon.css); off by default.
        description: "How to show language icons on codeblocks (the icon font is not available in Vantacord)",
        options: [
            {
                label: "Disabled",
                value: DeviconSetting.Disabled,
                default: true,
            },
            {
                label: "Colorless",
                value: DeviconSetting.Greyscale,
            },
            {
                label: "Colored",
                value: DeviconSetting.Color,
            },
        ],
        onChange: (newValue: DeviconSetting) => {
            if (newValue === DeviconSetting.Disabled) disableStyle(deviconStyle);
            else enableStyle(deviconStyle);
        },
    },
    bgOpacity: {
        type: OptionType.SLIDER,
        description: "Background opacity",
        markers: [0, 20, 40, 60, 80, 100],
        default: 100,
        stickToMarkers: false,
        componentProps: {
            onValueRender: null, // Defaults to percentage
        },
    },
}, {
    theme: {
        disabled() { return !!this.store.customTheme; },
    },
    customTheme: {
        isValid(value) {
            if (!value) return true;
            const url = parseUrl(value);
            if (!url) return "Must be a valid URL";

            if (!url.pathname.endsWith(".json")) return "Must be a json file";
            // Vantacord: the hosts the helper may fetch from (native.ts).
            if (url.protocol !== "https:" || !["raw.githubusercontent.com", "cdn.jsdelivr.net"].includes(url.hostname))
                return "Must be an https link on raw.githubusercontent.com or cdn.jsdelivr.net";

            return true;
        },
    }
});
