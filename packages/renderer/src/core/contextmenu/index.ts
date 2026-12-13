// SPDX-License-Identifier: GPL-3.0-or-later

// Context-menu API. The ContextMenuAPI plugin patches Discord's central menu component so that,
// on every render, the menu's props pass through patchMenuProps: registered callbacks receive a
// copy of the menu's children (and the arguments the menu was opened with) and may add, remove
// or change items. Discord's own elements are never mutated in place.

import type { ReactElement } from "react";

import type { ContextMenuPatchCallback } from "../../api/types";
import { logger } from "../logger";
import { Common } from "../webpack/common";

const log = logger.child("ContextMenu");

export type GlobalContextMenuPatchCallback = (
    navId: string,
    children: (ReactElement | null)[],
    ...args: unknown[]
) => void;

const byNavId = new Map<string, Set<ContextMenuPatchCallback>>();
const global = new Set<GlobalContextMenuPatchCallback>();

/** Adds a patch for one or more menus (by Discord's navId). Returns a function that removes it. */
export function addContextMenuPatch(navId: string | string[], patch: ContextMenuPatchCallback): () => void {
    const ids = Array.isArray(navId) ? navId : [navId];
    for (const id of ids) {
        let set = byNavId.get(id);
        if (!set) byNavId.set(id, (set = new Set()));
        set.add(patch);
    }
    return () => removeContextMenuPatch(ids, patch);
}

export function removeContextMenuPatch(navId: string | string[], patch: ContextMenuPatchCallback): void {
    for (const id of Array.isArray(navId) ? navId : [navId]) byNavId.get(id)?.delete(patch);
}

/** Adds a patch that sees every menu. Returns a function that removes it. */
export function addGlobalContextMenuPatch(patch: GlobalContextMenuPatchCallback): () => void {
    global.add(patch);
    return () => void global.delete(patch);
}

export type MenuChild = ReactElement | MenuChild[] | null | undefined;

/**
 * Finds the array that contains the item with the given id (searching groups recursively), so a
 * patch can insert next to it. Returns null when no such item exists.
 */
export function findGroupChildrenByChildId(id: string | string[], children: MenuChild[]): MenuChild[] | null {
    const ids = Array.isArray(id) ? id : [id];
    for (const child of children) {
        if (child == null) continue;
        if (Array.isArray(child)) {
            const found = findGroupChildrenByChildId(ids, child);
            if (found) return found;
            continue;
        }
        const props = child.props as { id?: string; children?: unknown } | undefined;
        if (ids.includes(props?.id as string)) return children;
        const nested = props?.children;
        if (nested != null) {
            const list = Array.isArray(nested) ? (nested as MenuChild[]) : [nested as MenuChild];
            const found = findGroupChildrenByChildId(ids, list);
            if (found) return found;
        }
    }
    return null;
}

/** Copies elements (and their child arrays) so patches can change them without touching Discord's. */
function cloneChildren(node: unknown): unknown {
    const React = Common.React;
    if (Array.isArray(node)) return node.map(cloneChildren);
    if (!React || !React.isValidElement(node)) return node;
    const props = node.props as { children?: unknown; control?: unknown };
    if (props.children == null) return React.cloneElement(node);
    return React.cloneElement(node, undefined, cloneChildren(props.children) as never);
}

export interface MenuProps {
    navId: string;
    children: unknown;
    contextMenuAPIArguments?: unknown[];
    [key: string]: unknown;
}

/** Called from Discord's menu component (via the ContextMenuAPI patch) with its props. */
export function patchMenuProps(props: MenuProps): MenuProps {
    // React calls components without props while building an error's component stack.
    if (props == null) return props;
    const patches = byNavId.get(props.navId);
    if (!patches?.size && !global.size) return props;
    if (!Common.React) return props;

    const children = cloneChildren(props.children);
    const list = (Array.isArray(children) ? children : [children]) as (ReactElement | null)[];
    const args = props.contextMenuAPIArguments ?? [];
    for (const patch of patches ?? []) {
        try {
            patch(list, ...args);
        } catch (error) {
            log.error(`Context-menu patch for ${props.navId} failed`, error);
        }
    }
    for (const patch of global) {
        try {
            patch(props.navId, list, ...args);
        } catch (error) {
            log.error("Global context-menu patch failed", error);
        }
    }
    return { ...props, children: list };
}
