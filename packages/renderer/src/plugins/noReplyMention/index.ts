// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Vencord (https://github.com/Vendicated/Vencord, src/plugins/noReplyMention/index.tsx @7d6d15f),
// Copyright (c) 2022 Vendicated and contributors, GPL-3.0-or-later.
// Changes: imports adapted to Vantacord's API; the behaviour option has string values (Vantacord's
// SELECT settings hold strings or numbers).
// FRAGILE: the patch depends on Discord's reply action code.

import { ChannelStore, definePlugin, definePluginSettings, getSettings, GuildMemberStore, OptionType } from "../../api";
import type { DiscordMessage } from "../../api";

const settings = definePluginSettings({
    userList: {
        description: "List of user ids to allow or exempt pings for (separated by commas or spaces)",
        type: OptionType.STRING,
        default: "1234567890123445,1234567890123445",
    },
    roleList: {
        description: "List of role ids to allow or exempt pings for (separated by commas or spaces)",
        type: OptionType.STRING,
        default: "1234567890123445,1234567890123445",
    },
    shouldPingListed: {
        description: "Behaviour",
        type: OptionType.SELECT,
        options: [
            { label: "Do not ping the listed users / roles", value: "except" },
            { label: "Only ping the listed users / roles", value: "only" },
        ],
        default: "only",
    },
    inverseShiftReply: {
        description: "Invert Discord's shift replying behaviour (enable to make shift reply mention user)",
        type: OptionType.BOOLEAN,
        default: false,
    },
});

const plugin = definePlugin({
    name: "NoReplyMention",
    description: "Disables reply pings by default.",
    authors: ["DustyAngel47", "rae", "pylix", "outfoxxed"],
    dependencies: [],
    required: false,
    settings,

    shouldMention(message: DiscordMessage, isHoldingShift: boolean): boolean {
        const store = getSettings(plugin);
        let isListed = store.userList.includes(message.author.id);

        const channel = ChannelStore.getChannel(message.channel_id);
        if (channel?.guild_id && !isListed) {
            const roles = GuildMemberStore.getMember(channel.guild_id, message.author.id)?.roles;
            isListed = !!roles && roles.some(role => store.roleList.includes(role));
        }

        const isExempt = store.shouldPingListed === "only" ? isListed : !isListed;
        return store.inverseShiftReply ? isHoldingShift !== isExempt : !isHoldingShift && isExempt;
    },

    patches: [
        {
            find: 'source:"message-actions"',
            replacement: {
                match: /:(\i),shouldMention:!(\i)\.shiftKey/,
                replace: ":$1,shouldMention:$self.shouldMention($1,$2.shiftKey)",
            },
        },
    ],

    start() {},
    stop() {},
});

export default plugin;
