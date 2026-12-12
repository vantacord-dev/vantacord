// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's version of Vencord's @api/MessageEvents: Vantacord's message events under Vencord's
// names and types. The type declarations are copied from Vencord's src/api/MessageEvents.ts at 7d6d15f
// (GPL-3.0-or-later, Copyright (c) 2022 Vendicated and contributors).

import type { Channel, CloudUpload, CustomEmoji, Message } from "@vencord/discord-types";
import type { Promisable } from "type-fest";

import * as core from "../../core/messageEvents";

export interface MessageObject {
    content: string;
    validNonShortcutEmojis: CustomEmoji[];
    invalidEmojis: any[];
    tts: boolean;
}

export interface SendMessageOptions {
    messageReference?: Message["messageReference"];
    allowedMentions?: {
        parse: string[];
        repliedUser: boolean;
    };
    location: string;
    stickerIds?: string[];
    attachmentsToUpload?: CloudUpload[];
    alsoForwardToChannelId?: string;
    scheduledTimestamp?: unknown;
    mediaMention?: unknown;
}

export interface SendMessageProps {
    hasStickers: boolean;
    hasAttachments: boolean;
    content: string;
    channel: Channel;
    type?: any;
    openWarningPopout: (props: any) => any;
}

// Vencord's listener types: plugins' listeners return nothing or a cancel flag.
/* eslint-disable @typescript-eslint/no-invalid-void-type */
export type MessageSendListener = (channelId: string, messageObj: MessageObject, options: SendMessageOptions, props: SendMessageProps) => Promisable<void | { cancel: boolean; }>;
export type MessageEditListener = (channelId: string, messageId: string, messageObj: MessageObject) => Promisable<void | { cancel: boolean; }>;
/* eslint-enable @typescript-eslint/no-invalid-void-type */
export type MessageClickListener = (message: Message, channel: Channel, event: MouseEvent) => void;

// Vencord adds and removes by listener; Vantacord's adders return a remover.
const removers = new Map<unknown, () => void>();
function keep<T>(listener: T, remove: () => void): T {
    removers.set(listener, remove);
    return listener;
}
function drop(listener: unknown): void {
    removers.get(listener)?.();
    removers.delete(listener);
}

export const addMessagePreSendListener = (l: MessageSendListener) => keep(l, core.addMessagePreSendListener(l as unknown as core.MessageSendListener));
export const addMessagePreEditListener = (l: MessageEditListener) => keep(l, core.addMessagePreEditListener(l as unknown as core.MessageEditListener));
export const addMessageClickListener = (l: MessageClickListener) => keep(l, core.addMessageClickListener(l as unknown as core.MessageClickListener));
export const removeMessagePreSendListener = (l: MessageSendListener) => drop(l);
export const removeMessagePreEditListener = (l: MessageEditListener) => drop(l);
export const removeMessageClickListener = (l: MessageClickListener) => drop(l);
