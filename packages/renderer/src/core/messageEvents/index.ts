// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from Vencord (https://github.com/Vendicated/Vencord, src/api/MessageEvents.ts @7d6d15f),
// Copyright (c) 2022 Vendicated and contributors, GPL-3.0-or-later.
// Changes: Vantacord's logger; listeners are registered per plugin by the plugin manager.

import { logger } from "../logger";

const log = logger.child("MessageEvents");

/** The message Discord is about to send or save; listeners may change `content`. */
export interface MessageObject {
    content: string;
    validNonShortcutEmojis: unknown[];
    invalidEmojis: unknown[];
    tts: boolean;
}

export interface SendMessageOptions {
    messageReference?: unknown;
    allowedMentions?: { parse: string[]; repliedUser: boolean };
    location?: string;
    stickerIds?: string[];
    attachmentsToUpload?: unknown[];
    [key: string]: unknown;
}

// Listeners return nothing, or { cancel: true } to stop the message.
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type
type Cancel = void | { cancel: boolean };
export type MessageSendListener = (
    channelId: string,
    message: MessageObject,
    options: SendMessageOptions,
    props: Record<string, unknown>,
) => Cancel | Promise<Cancel>;
export type MessageEditListener = (
    channelId: string,
    messageId: string,
    message: MessageObject,
) => Cancel | Promise<Cancel>;
export type MessageClickListener = (message: unknown, channel: unknown, event: MouseEvent) => void;

const sendListeners = new Set<MessageSendListener>();
const editListeners = new Set<MessageEditListener>();
const clickListeners = new Set<MessageClickListener>();

/** Runs the send listeners in order; true when one cancelled the send. */
export async function handlePreSend(
    channelId: string,
    message: MessageObject,
    options: SendMessageOptions,
    props: Record<string, unknown>,
): Promise<boolean> {
    for (const listener of sendListeners) {
        try {
            if ((await listener(channelId, message, options, props))?.cancel) return true;
        } catch (error) {
            log.error("A message send listener threw", error);
        }
    }
    return false;
}

/** Runs the edit listeners in order; true when one cancelled the edit. */
export async function handlePreEdit(channelId: string, messageId: string, message: MessageObject): Promise<boolean> {
    for (const listener of editListeners) {
        try {
            if ((await listener(channelId, messageId, message))?.cancel) return true;
        } catch (error) {
            log.error("A message edit listener threw", error);
        }
    }
    return false;
}

export function handleClick(message: unknown, channel: unknown, event: MouseEvent): void {
    for (const listener of clickListeners) {
        try {
            listener(message, channel, event);
        } catch (error) {
            log.error("A message click listener threw", error);
        }
    }
}

const adder =
    <T>(set: Set<T>) =>
    (listener: T): (() => void) => {
        set.add(listener);
        return () => set.delete(listener);
    };

/** Each returns a function that removes the listener. */
export const addMessagePreSendListener = adder(sendListeners);
export const addMessagePreEditListener = adder(editListeners);
export const addMessageClickListener = adder(clickListeners);
