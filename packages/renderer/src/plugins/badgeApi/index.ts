// SPDX-License-Identifier: GPL-3.0-or-later

// Connects the profile badge API to Discord. The patch target is a fact about Discord's code,
// learned from Vencord's BadgeAPI plugin (GPL-3.0-or-later); the code is written here.
// FRAGILE: depends on Discord's user profile class and its getBadges() method.

import { definePlugin } from "../../api/plugin";
import type { DiscordBadge } from "../../core/badges";
import { badgesFor } from "../../core/badges";
import { pluginLogger } from "../../core/plugins";

const log = pluginLogger("BadgeAPI");

export default definePlugin({
    name: "BadgeAPI",
    description: "Lets plugins add badges to user profiles.",
    authors: ["Vantacord"],
    dependencies: [],
    required: true,
    patches: [
        {
            find: "getLegacyUsername(){",
            replacement: {
                match: /getBadges\(\)\{.{0,100}?return\[/,
                replace: "$&...$self.getBadges(this),",
            },
        },
    ],
    getBadges(profile: { userId?: unknown } | null | undefined): DiscordBadge[] {
        try {
            return typeof profile?.userId === "string" ? badgesFor(profile.userId) : [];
        } catch (error) {
            log.error("Adding badges failed", error);
            return [];
        }
    },
    start() {},
    stop() {},
});
