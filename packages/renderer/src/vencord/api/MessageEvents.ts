// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's version of Vencord's @api/MessageEvents: Vantacord's message events under Vencord's names.

export type {
    MessageClickListener,
    MessageEditListener,
    MessageObject,
    MessageSendListener,
    SendMessageOptions,
} from "../../core/messageEvents";
export {
    addMessageClickListener,
    addMessagePreEditListener,
    addMessagePreSendListener,
} from "../../core/messageEvents";
