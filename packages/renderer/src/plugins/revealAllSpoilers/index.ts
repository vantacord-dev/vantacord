// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Vencord (https://github.com/Vendicated/Vencord, src/plugins/revealAllSpoilers/index.ts @7d6d15f),
// Copyright (c) 2023 Vendicated and contributors, GPL-3.0-or-later.
// Changes: imports adapted to Vantacord's API.
// FRAGILE: the patch and both CSS class lookups depend on Discord's spoiler and chat code.

import { definePlugin, findCssClassesLazy, IS_MAC } from "../../api";

const SpoilerClasses = findCssClassesLazy("spoilerContent", "hidden");
const MessagesClasses = findCssClassesLazy("messagesWrapper", "navigationDescription");

export default definePlugin({
    name: "RevealAllSpoilers",
    description: "Reveal all spoilers in a message by Ctrl-clicking a spoiler, or in the chat with Ctrl+Shift-click.",
    authors: ["whqwert"],
    dependencies: [],
    required: false,
    patches: [
        {
            find: ".removeObscurity,",
            replacement: {
                match: /(?<=removeObscurity(?:",|=)(\i)=>{)/,
                replace: (_: string, event: string) => `$self.reveal(${event});`,
            },
        },
    ],

    reveal(event: MouseEvent): void {
        const { ctrlKey, metaKey, shiftKey, target } = event;

        if (!(IS_MAC ? metaKey : ctrlKey)) return;

        const { spoilerContent, hidden } = SpoilerClasses;
        const { messagesWrapper } = MessagesClasses;

        const parent = shiftKey
            ? document.querySelector(`div.${messagesWrapper}`)
            : (target as HTMLElement | null)?.parentElement;

        for (const spoiler of parent?.querySelectorAll<HTMLElement>(`span.${spoilerContent}.${hidden}`) ?? []) {
            spoiler.click();
        }
    },

    start() {},
    stop() {},
});
