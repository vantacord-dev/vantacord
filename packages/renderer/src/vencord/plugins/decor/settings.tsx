// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/plugins/decor/settings.tsx at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a Discord client mod
 * Copyright (c) 2023 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
// Vantacord: for the server settings.
import { DEFAULT_BASE_URL, DEFAULT_CDN_URL, DEFAULT_CLIENT_ID, setServer } from "./lib/constants";
import { TextButton } from "@components/Button";
import { Margins } from "@components/margins";
import { Paragraph } from "@components/Paragraph";
import { classes } from "@utils/misc";
import { OptionType } from "@utils/types";
import { SettingsRouter } from "@webpack/common";

import DecorPlugin from ".";
import DecorSection from "./ui/components/DecorSection";

// Vantacord: the server settings and applyServer (owner decision 8).
export function applyServer() {
    setServer(settings.store.serverUrl, settings.store.cdnUrl, settings.store.clientId);
}

export const settings = definePluginSettings({
    serverUrl: {
        type: OptionType.STRING,
        description: "Decor server (https). Its owner sees your Discord user ID and the decorations you use.",
        default: DEFAULT_BASE_URL,
        onChange: () => applyServer(),
    },
    cdnUrl: {
        type: OptionType.STRING,
        description: "Where decoration images are loaded from (https)",
        default: DEFAULT_CDN_URL,
        onChange: () => applyServer(),
    },
    clientId: {
        type: OptionType.STRING,
        description: "The server's Discord OAuth application ID (used to sign in to it)",
        default: DEFAULT_CLIENT_ID,
        onChange: () => applyServer(),
    },
    changeDecoration: {
        type: OptionType.COMPONENT,
        component({ closePluginSettings }) {
            if (!DecorPlugin.started) return <Paragraph>
                Enable Decor and restart your client to change your avatar decoration.
            </Paragraph>;

            return <div>
                <DecorSection hideTitle hideDivider noMargin />
                <Paragraph className={classes(Margins.top8, Margins.bottom8)}>
                    You can also access Decor decorations from the <TextButton
                        variant="link"
                        onClick={async () => {
                            closePluginSettings();
                            SettingsRouter.openUserSettings("profile_panel");
                        }}
                    >Profiles</TextButton> page.
                </Paragraph>
            </div>;
        }
    },
    agreedToGuidelines: {
        type: OptionType.BOOLEAN,
        description: "Agreed to guidelines",
        hidden: true,
        default: false
    }
});
