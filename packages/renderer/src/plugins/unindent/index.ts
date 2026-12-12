// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Vencord (https://github.com/Vendicated/Vencord, src/plugins/unindent/index.ts @7d6d15f),
// Copyright (c) 2022 Vendicated and contributors, GPL-3.0-or-later.
// Changes: imports adapted to Vantacord's API.
// FRAGILE: both patches depend on Discord's markdown code-block rules.

import { definePlugin } from "../../api";
import type { MessageObject } from "../../api";

export default definePlugin({
    name: "Unindent",
    description: "Trims leading indentation from code blocks.",
    authors: ["V"],
    dependencies: ["MessageEventsAPI"],
    required: false,
    patches: [
        {
            find: "inQuote:",
            replacement: {
                match: /,content:([^,]+),inQuote/,
                replace: (_: string, content: string) => `,content:$self.unindent(${content}),inQuote`,
            },
        },
        {
            find: "code_block:function(",
            replacement: {
                match: /code_block:function\(\i\)\{let\{language:\i,content:(\i)\}=\i;/,
                replace: "$&$1=$self.unindent($1);",
            },
        },
    ],

    unindent(str: string): string {
        // Users cannot send tabs, they get converted to spaces. However, a bot may send tabs, so convert them to 4 spaces first
        str = str.replace(/\t/g, "    ");
        const minIndent = str.match(/^ *(?=\S)/gm)?.reduce((prev, curr) => Math.min(prev, curr.length), Infinity) ?? 0;

        if (!minIndent || minIndent === Infinity) return str;
        return str.replace(new RegExp(`^ {${minIndent}}`, "gm"), "");
    },

    unindentMsg(msg: MessageObject): void {
        msg.content = msg.content.replace(/```(.|\n)*?```/g, m => {
            const lines = m.split("\n");
            if (lines.length < 2) return m; // Do not affect inline codeblocks
            let suffix = "";
            if (lines[lines.length - 1] === "```") suffix = lines.pop() as string;
            return `${lines[0]}\n${this.unindent(lines.slice(1).join("\n"))}\n${suffix}`;
        });
    },

    onBeforeMessageSend(_channelId, msg) {
        this.unindentMsg(msg);
    },

    onBeforeMessageEdit(_channelId, _messageId, msg) {
        this.unindentMsg(msg);
    },

    start() {},
    stop() {},
});
