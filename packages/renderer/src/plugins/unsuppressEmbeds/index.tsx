// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Vencord (https://github.com/Vendicated/Vencord, src/plugins/unsuppressEmbeds/index.tsx @7d6d15f),
// Copyright (c) 2022 Vendicated and contributors, GPL-3.0-or-later.
// Changes: imports adapted to Vantacord's API.
// FRAGILE: depends on Discord's message context menu ("delete" item) and its REST client.

import {
    Constants,
    definePlugin,
    findGroupChildrenByChildId,
    ImageInvisible,
    ImageVisible,
    Menu,
    PermissionsBits,
    PermissionStore,
    React,
    RestAPI,
    UserStore,
} from "../../api";
import type { ContextMenuPatchCallback, DiscordChannel, DiscordMessage } from "../../api";

const EMBED_SUPPRESSED = 1 << 2;

const messageContextMenuPatch: ContextMenuPatchCallback = (children, props) => {
    const { channel, message } = props as { channel: DiscordChannel; message: DiscordMessage };
    const { author, messageSnapshots = [], embeds, flags, id: messageId } = message;
    const { MenuItem } = Menu;
    if (!MenuItem) return;

    const isEmbedSuppressed = (flags & EMBED_SUPPRESSED) !== 0;
    const hasEmbedsInSnapshots = messageSnapshots.some(s => s.message.embeds.length);

    if (!isEmbedSuppressed && !embeds.length && !hasEmbedsInSnapshots) return;

    const hasEmbedPerms =
        channel.isPrivate() ||
        !!(PermissionStore.getChannelPermissions({ id: channel.id }) & (PermissionsBits["EMBED_LINKS"] ?? 0n));
    if (author.id === UserStore.getCurrentUser().id && !hasEmbedPerms) return;

    const menuGroup = findGroupChildrenByChildId("delete", children);
    const deleteIndex = menuGroup?.findIndex(
        i => !Array.isArray(i) && (i?.props as { id?: string } | undefined)?.id === "delete",
    );
    if (deleteIndex == null || deleteIndex < 0 || !menuGroup) return;

    const Icon = isEmbedSuppressed ? ImageVisible : ImageInvisible;
    menuGroup.splice(
        deleteIndex - 1,
        0,
        <MenuItem
            id="unsuppress-embeds"
            key="unsuppress-embeds"
            label={isEmbedSuppressed ? "Unsuppress Embeds" : "Suppress Embeds"}
            color={isEmbedSuppressed ? undefined : "danger"}
            icon={Icon}
            leadingAccessory={{ type: "icon", icon: Icon }}
            action={() =>
                RestAPI.patch({
                    url: Constants.Endpoints.MESSAGE(channel.id, messageId),
                    body: { flags: isEmbedSuppressed ? flags & ~EMBED_SUPPRESSED : flags | EMBED_SUPPRESSED },
                })
            }
        />,
    );
};

export default definePlugin({
    name: "UnsuppressEmbeds",
    description: "Allows you to unsuppress embeds in messages.",
    authors: ["rad", "HypedDomi"],
    dependencies: ["ContextMenuAPI"],
    required: false,
    contextMenus: {
        message: messageContextMenuPatch,
    },
    start() {},
    stop() {},
});
