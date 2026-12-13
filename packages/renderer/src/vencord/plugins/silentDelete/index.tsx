// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's SilentDelete, written for Vantacord (not in Vencord or Equicord; Nightcord's plugin of this name was
// not used). Deletes one of your own messages after first editing it to a replacement text, so message loggers that
// keep only a deleted message's last version record the replacement. Loggers that also keep edit history (such as
// MessageLogger with "Log edits" on, its default) still have the original text: nothing can take back what another
// client has seen. Your own MessageLogger is told to forget the message, as its "Remove message history" does.

import { findGroupChildrenByChildId, type NavContextMenuPatchCallback } from "@api/ContextMenu";
import { definePluginSettings } from "@api/Settings";
import { TrashIcon } from "@components/Icons";
import { Logger } from "@utils/Logger";
import definePlugin, { OptionType } from "@utils/types";
import { FluxDispatcher, Menu, MessageActions, showToast, UserStore } from "@webpack/common";

const logger = new Logger("SilentDelete");

const settings = definePluginSettings({
    replacementText: {
        type: OptionType.STRING,
        description: "What the message is edited to just before it is deleted",
        default: ".",
        isValid: (value: string) => value.trim().length > 0 || "Discord does not allow an empty edit",
    },
    delay: {
        type: OptionType.NUMBER,
        description: "Milliseconds between the edit and the delete (time for the edit to reach other clients)",
        default: 500,
        isValid: (value: number) => (value >= 0 && value <= 10_000) || "Between 0 and 10000",
    },
});

interface OwnMessage {
    id: string;
    channel_id: string;
    author?: { id: string };
    type?: number;
}

/** Only the user's own normal messages and replies can be edited, so only those can be deleted this way. */
const canSilentDelete = (message: OwnMessage | undefined): message is OwnMessage =>
    !!message?.id && message.author?.id === UserStore.getCurrentUser()?.id && (message.type === 0 || message.type === 19);

async function silentDelete(message: OwnMessage) {
    const { replacementText, delay } = settings.store;
    try {
        await MessageActions.editMessage(message.channel_id, message.id, { content: replacementText });
        await new Promise(resolve => setTimeout(resolve, delay));
        await MessageActions.deleteMessage(message.channel_id, message.id);
        // MessageLogger drops a message on a delete marked mlDeleted, edit history included; without it, it does nothing.
        FluxDispatcher.dispatch({ type: "MESSAGE_DELETE", channelId: message.channel_id, id: message.id, mlDeleted: true });
    } catch (error) {
        logger.error("Could not delete the message", error);
        showToast({ text: "SilentDelete: the message could not be deleted", variant: "critical" });
    }
}

const messageMenuPatch: NavContextMenuPatchCallback = (children, { message }: { message?: OwnMessage }) => {
    if (!canSilentDelete(message)) return;
    const group = findGroupChildrenByChildId("delete", children) ?? children;
    group.push(
        <Menu.MenuItem id="vc-silent-delete" label="Silent Delete" color="danger" action={() => silentDelete(message)} />,
    );
};

export default definePlugin({
    name: "SilentDelete",
    description:
        "Adds Silent Delete to your own messages: edits the message to a replacement text, then deletes it, so message loggers that keep only the last version log the replacement. Your own MessageLogger forgets it. Other people's loggers that keep edit history (MessageLogger does by default) still see the original.",
    authors: [{ name: "Vantacord", id: 0n }],
    tags: ["Chat", "Privacy"],
    settings,
    contextMenus: { message: messageMenuPatch },
    messagePopoverButton: {
        icon: TrashIcon,
        render(message: OwnMessage) {
            if (!canSilentDelete(message)) return null;
            return { label: "Silent Delete", icon: TrashIcon, dangerous: true, onClick: () => silentDelete(message) };
        },
    },
});
