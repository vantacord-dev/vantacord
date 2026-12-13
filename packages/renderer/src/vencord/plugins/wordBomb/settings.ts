// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord. WordBomb's options were kept in Discord's localStorage (and its Groq key in
// Nightcord's AI module); they are plugin settings here. The overlay's own toggles are saved as hidden strings.

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

export const settings = definePluginSettings({
    groqApiKey: {
        type: OptionType.STRING,
        description: "Groq API key for the word definitions shown in Safe Mode (stored in Vantacord's settings file)",
        default: "",
    },
    overlayState: {
        type: OptionType.STRING,
        description: "The overlay's saved options",
        default: "{}",
        hidden: true,
    },
});
