// SPDX-License-Identifier: GPL-3.0-or-later

// AIAssistant, written for Vantacord: a side panel that summarizes and explains conversations and
// drafts replies with a model the user chooses. Channel content is only sent when the user presses
// a button in the panel.

import { ChatBarButton, type ChatBarButtonFactory } from "@api/ChatButtons";
import { findGroupChildrenByChildId, type NavContextMenuPatchCallback } from "@api/ContextMenu";
import definePlugin from "@utils/types";
import { Menu } from "@webpack/common";

import { clearSessionState, closePanel, rerender, selection, togglePanel, toTranscriptMessage } from "./Panel";
import { settings } from "./settings";
import managedStyle from "./styles.css?managed";

const AssistantIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2l1.9 5.6L19.5 9.5l-5.6 1.9L12 17l-1.9-5.6L4.5 9.5l5.6-1.9L12 2zm7 11l.9 2.6 2.6.9-2.6.9L19 20l-.9-2.6-2.6-.9 2.6-.9L19 13z" />
    </svg>
);

const AssistantChatBarButton: ChatBarButtonFactory = ({ isMainChat }) =>
    isMainChat ? (
        <ChatBarButton tooltip="AI Assistant" onClick={togglePanel}>
            <AssistantIcon />
        </ChatBarButton>
    ) : null;

const messageMenuPatch: NavContextMenuPatchCallback = (children, { message }: { message: any }) => {
    if (!message?.id) return;
    const selected = selection.has(message.id);
    const item = (
        <Menu.MenuItem
            id="vc-ai-select"
            label={selected ? "Remove from AI Assistant selection" : "Select for AI Assistant"}
            action={() => {
                if (selected) selection.delete(message.id);
                else selection.set(message.id, { ...toTranscriptMessage(message), channelId: message.channel_id });
                rerender();
            }}
        />
    );
    const group = findGroupChildrenByChildId("copy-text", children) ?? children;
    group.push(item);
};

export default definePlugin({
    name: "AIAssistant",
    description:
        "A side panel (chat bar button) that summarizes conversations, explains threads, summarizes messages you select and drafts replies, using Anthropic or an OpenAI-compatible service with your own API key. Messages are only sent when you press a button.",
    authors: [{ name: "Vantacord", id: 0n }],
    settings,
    managedStyle,
    contextMenus: { message: messageMenuPatch },
    chatBarButton: { icon: AssistantIcon, render: AssistantChatBarButton },
    stop() {
        closePanel();
        clearSessionState();
    },
});
