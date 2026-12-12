// SPDX-License-Identifier: GPL-3.0-or-later
// Adapted from Vencord (https://github.com/Vendicated/Vencord, src/plugins/_api/messageEvents.ts @7d6d15f),
// Copyright (c) 2022 Vendicated and contributors, GPL-3.0-or-later.
// Changes: the patches call this plugin ($self) instead of a global API object.
// FRAGILE: all three patches depend on Discord's message send, edit and click code.

import { definePlugin } from "../../api/plugin";
import { handleClick, handlePreEdit, handlePreSend } from "../../core/messageEvents";

export default definePlugin({
    name: "MessageEventsAPI",
    description: "Lets plugins change or cancel messages before they are sent or edited, and react to message clicks.",
    authors: ["Vencord contributors"],
    dependencies: [],
    required: false,
    patches: [
        {
            find: "#{intl::EDIT_TEXTAREA_HELP}",
            replacement: {
                match: /(?<=,channel:\i,message:\i\}\)\.then\().+?(?=\i\.content!==this\.props\.message\.content&&\i\((.+?)\)\})/,
                replace: (match: string, args: string) =>
                    `async ${match}if(await $self.handlePreEdit(${args}))` +
                    "return Promise.resolve({shouldClear:false,shouldRefocus:true});",
            },
        },
        {
            find: ".handleSendMessage,onResize:",
            replacement: {
                match: /(?<=channel:\i\}\)\.then\()\i=>.+?let (\i)=\i\.\i\.parse\((\i),.+?\.getSendMessageOptions\(\{.+?uploads:(\i).+?\}\)?;(?=.+?(\i)\.flags=)(?<=\)\(({.+?})\)\.then.+?)/,
                replace: (
                    match: string,
                    parsedMessage: string,
                    channel: string,
                    uploads: string,
                    options: string,
                    props: string,
                ) =>
                    `async ${match}if(await $self.handlePreSend(${channel}.id,${parsedMessage},${options},${props}))` +
                    "return{shouldClear:false,shouldRefocus:true};" +
                    // Discord replaces attachmentsToUpload with the draft's uploads; keep the ones listeners added.
                    `if(${options}.attachmentsToUpload?.length)${uploads}=[...${uploads}??[],...${options}.attachmentsToUpload];`,
            },
        },
        {
            find: '("interactionUsernameProfile',
            replacement: {
                match: /let\{id:\i}=(\i),{id:\i}=(\i);return \i\.useCallback\((\i)=>\{/,
                replace: (match: string, message: string, channel: string, event: string) =>
                    `const vcMsg=${message},vcChan=${channel};${match}$self.handleClick(vcMsg,vcChan,${event});`,
            },
        },
    ],
    handlePreSend,
    handlePreEdit,
    handleClick,
    start() {},
    stop() {},
});
