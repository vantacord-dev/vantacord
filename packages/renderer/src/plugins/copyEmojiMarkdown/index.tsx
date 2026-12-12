// SPDX-License-Identifier: GPL-3.0-or-later
// Copied from Vencord (https://github.com/Vendicated/Vencord, src/plugins/copyEmojiMarkdown/index.tsx @7d6d15f),
// Copyright (c) 2024 Vendicated and contributors, GPL-3.0-or-later.
// Changes: imports adapted to Vantacord's API.
// FRAGILE: depends on Discord's expression-picker context menu and its emoji name utilities.

import {
    copyWithToast,
    CopyIcon,
    definePlugin,
    definePluginSettings,
    getSettings,
    lazyWebpack,
    Menu,
    OptionType,
    React,
    Webpack,
} from "../../api";

const EmojiUtils = lazyWebpack(
    () => Webpack.findByProps<{ convertNameToSurrogate(name: string): string }>("convertNameToSurrogate"),
    "emoji utilities",
);

interface Target {
    dataset: { type?: string; id?: string; name?: string };
    firstChild: HTMLImageElement;
}

export function getEmojiMarkdown(target: Target, copyUnicode: boolean): string {
    const { id: emojiId, name: emojiName = "" } = target.dataset;

    if (!emojiId) {
        return copyUnicode ? EmojiUtils.convertNameToSurrogate(emojiName) : `:${emojiName}:`;
    }

    const url = new URL(target.firstChild.src);
    const hasParam = url.searchParams.get("animated") === "true";
    const isGif = url.pathname.endsWith(".gif");

    return `<${hasParam || isGif ? "a" : ""}:${emojiName.replace(/~\d+$/, "")}:${emojiId}>`;
}

const settings = definePluginSettings({
    copyUnicode: {
        type: OptionType.BOOLEAN,
        description: "Copy the raw unicode character instead of :name: for default emojis (👽)",
        default: true,
    },
});

const plugin = definePlugin({
    name: "CopyEmojiMarkdown",
    description: "Allows you to copy emojis as formatted string (<:blobcatcozy:1026533070955872337>).",
    authors: ["Happy enderman", "Vishnya"],
    dependencies: ["ContextMenuAPI"],
    required: false,
    settings,

    contextMenus: {
        "expression-picker"(children, props) {
            const { target } = props as { target: Target };
            const { MenuItem } = Menu;
            if (!MenuItem || target.dataset.type !== "emoji" || !target.dataset.id) return;

            children.push(
                <MenuItem
                    id="vc-copy-emoji-markdown"
                    key="vc-copy-emoji-markdown"
                    label="Copy Emoji Markdown"
                    action={() => {
                        void copyWithToast(
                            getEmojiMarkdown(target, getSettings(plugin).copyUnicode),
                            "Success! Copied emoji markdown.",
                        );
                    }}
                    leadingAccessory={{ type: "icon", icon: CopyIcon }}
                />,
            );
        },
    },

    start() {},
    stop() {},
});

export default plugin;
