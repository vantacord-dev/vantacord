// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's version of Vencord's @api/ContextMenu: Vantacord's context-menu API under Vencord's
// names. findGroupChildrenByChildId is copied from Vencord's src/api/ContextMenu.ts at 7d6d15f
// (GPL-3.0-or-later, Copyright (c) 2023 Vendicated and contributors): it can match id substrings and
// turns a lone child into an array in place, so items inserted next to it are kept.

import type { ReactElement } from "react";

export { addContextMenuPatch, removeContextMenuPatch } from "../../core/contextmenu";

export type NavContextMenuPatchCallback = (children: Array<ReactElement<any> | null>, ...args: Array<any>) => void;

export function findGroupChildrenByChildId(id: string | string[], children: Array<ReactElement<any> | null | undefined>, matchSubstring = false): Array<ReactElement<any> | null | undefined> | null {
    for (const child of children) {
        if (child == null) continue;

        if (Array.isArray(child)) {
            const found = findGroupChildrenByChildId(id, child, matchSubstring);
            if (found !== null) return found;
        }

        if (
            (Array.isArray(id) && id.some(id => matchSubstring ? child.props?.id?.includes(id) : child.props?.id === id))
            || (matchSubstring ? child.props?.id?.includes(id) : child.props?.id === id)
        ) return children;

        let nextChildren = child.props?.children;
        if (nextChildren) {
            if (!Array.isArray(nextChildren)) {
                nextChildren = [nextChildren];
                child.props.children = nextChildren;
            }

            const found = findGroupChildrenByChildId(id, nextChildren, matchSubstring);
            if (found !== null) return found;
        }
    }

    return null;
}
