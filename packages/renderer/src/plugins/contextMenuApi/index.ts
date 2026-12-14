// SPDX-License-Identifier: GPL-3.0-or-later

// Connects the context-menu API to Discord. The patch targets are facts about Discord's code,
// learned from Vencord's ContextMenuAPI plugin (GPL-3.0-or-later); the code is written here.
// FRAGILE: all three patches depend on Discord's current menu code.

import { definePlugin } from "../../api/plugin";
import type { MenuProps } from "../../core/contextmenu";
import { patchMenuProps } from "../../core/contextmenu";
import { pluginLogger } from "../../core/plugins";
import { Common } from "../../core/webpack/common";

const log = pluginLogger("ContextMenuAPI");

/** Discord's item type strings mapped to the names plugins use (Menu.MenuItem, ...). */
export const MENU_ITEM_NAMES: Record<string, string> = {
    item: "MenuItem",
    customitem: "MenuItem",
    groupstart: "MenuGroup",
    separator: "MenuSeparator",
    checkbox: "MenuCheckboxItem",
    radio: "MenuRadioItem",
    control: "MenuControlItem",
    compositecontrol: "MenuControlItem",
};

/** Inside Discord's menu-item parser, emits a call naming each `x.type === Component` it checks. */
export function nameMenuItems(source: string, self: string): string {
    const calls: string[] = [];
    const typeCheck = /\(\w+\.type===([\w$]+\.[\w$]+)\)/g;
    const pushType = /type:"(\w+)"/g;
    let check: RegExpExecArray | null;
    while ((check = typeCheck.exec(source)) !== null) {
        pushType.lastIndex = typeCheck.lastIndex;
        const type = pushType.exec(source)?.[1];
        const name = type ? MENU_ITEM_NAMES[type] : undefined;
        if (name) calls.push(`${self}.registerMenuItem(${JSON.stringify(name)},${check[1]})`);
    }
    return calls.join(";");
}

const plugin = definePlugin({
    name: "ContextMenuAPI",
    description: "Lets plugins add items to Discord's context menus.",
    authors: ["Vantacord"],
    dependencies: [],
    required: true,
    patches: [
        {
            // Every menu: pass along the arguments it was opened with (user, channel, message...).
            find: "navId:",
            replacement: {
                all: true,
                match: /navId:(?=.+?([,}].*?\)))/g,
                replace: (whole: unknown, rest: unknown) =>
                    // Leave destructuring (`{navId:x}=props`) alone; only object literals get the arguments.
                    /}=.+/.test(String(rest))
                        ? String(whole)
                        : `contextMenuAPIArguments:typeof arguments!=="undefined"?arguments:[],${String(whole)}`,
                // `arguments` is a SyntaxError in class fields; there the component's props are on `this`.
                fallback: (whole: unknown, rest: unknown) =>
                    /}=.+/.test(String(rest))
                        ? String(whole)
                        : `contextMenuAPIArguments:[this?.props],${String(whole)}`,
            },
        },
        {
            // The central menu component: route its props through the API.
            find: "Menu API only allows Items",
            replacement: {
                match: /(?=let{navId:)(?<=function \i\((\i)\).+?)/,
                replace: "$1=$self.patchProps($1);",
            },
        },
        {
            // Its item parser: record which component is which item type.
            find: "Menu API only allows Items",
            replacement: {
                match: /(?<=(\(\i\.type===(\i\.\i)\).{0,50}?navigable:.+Menu API).+?)}$/s,
                // Runs when the module loads, after its last statement.
                replace: (_whole: unknown, parser: unknown) => `;${nameMenuItems(String(parser), "$self")};}`,
            },
        },
    ],
    patchProps(props: MenuProps): MenuProps {
        try {
            return patchMenuProps(props);
        } catch (error) {
            log.error("Patching a menu failed; showing it unchanged", error);
            return props;
        }
    },
    registerMenuItem(name: string, component: unknown): void {
        if (typeof component !== "function" && (typeof component !== "object" || component === null)) return;
        Common.Menu[name] = component as never;
    },
    start() {},
    stop() {},
});

export default plugin;
