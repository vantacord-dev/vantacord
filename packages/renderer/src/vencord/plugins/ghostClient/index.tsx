// SPDX-License-Identifier: GPL-3.0-or-later

// GhostClient, written for Vantacord: links the Discord apps you run side by side (Stable, PTB,
// Canary, each signed in to its own account by you) so you can see them, switch between them,
// mute or restart them, and keep one of them on the microphone.

import { ChatBarButton, type ChatBarButtonFactory } from "@api/ChatButtons";
import definePlugin from "@utils/types";

import { closeOverlay, toggleOverlay } from "./Overlay";
import managedStyle from "./styles.css?managed";
import { settings, startSync, stopSync } from "./sync";

const GhostIcon = () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 2a8 8 0 0 0-8 8v12l2.7-2 2.6 2 2.7-2 2.7 2 2.6-2 2.7 2V10a8 8 0 0 0-8-8zm-3 7a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" />
    </svg>
);

const GhostChatBarButton: ChatBarButtonFactory = ({ isMainChat }) =>
    isMainChat ? (
        <ChatBarButton tooltip="Instances (GhostClient)" onClick={toggleOverlay}>
            <GhostIcon />
        </ChatBarButton>
    ) : null;

export default definePlugin({
    name: "GhostClient",
    description:
        "Links the Discord apps you run side by side (Stable, PTB, Canary, each signed in by you): shows their status, switches between them, mutes, deafens or restarts them, and keeps only one on the microphone. Works on this computer only.",
    authors: [{ name: "Vantacord", id: 0n }],
    settings,
    managedStyle,
    chatBarButton: { icon: GhostIcon, render: GhostChatBarButton },
    start: startSync,
    stop() {
        stopSync();
        closeOverlay();
    },
});
