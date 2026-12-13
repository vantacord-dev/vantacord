// SPDX-License-Identifier: GPL-3.0-or-later

// Discord's shared modules that plugins use. Each is found by what it exports; the filters are
// facts about Discord's bundle, learned from Vencord's (GPL-3.0-or-later) common modules.
// FRAGILE: every filter here depends on Discord's current code.

import type * as ReactNamespace from "react";

import { logger } from "../logger";
import { filters, find, waitFor } from "./index";

const log = logger.child("Common");

type ReactApi = typeof ReactNamespace;

export interface FluxDispatcherApi {
    dispatch(action: { type: string; [key: string]: unknown }): unknown;
    subscribe(type: string, handler: (action: unknown) => void): void;
    unsubscribe(type: string, handler: (action: unknown) => void): void;
}

export interface ComponentDispatchApi {
    dispatchToLastSubscribed(event: string, data?: unknown): void;
    [key: string]: unknown;
}

export interface ReactDomApi {
    createPortal(children: ReactNamespace.ReactNode, container: Element): ReactNamespace.ReactElement;
    [key: string]: unknown;
}

/** Discord's context-menu components. Menu items are named by the ContextMenuAPI plugin's patch. */
export interface MenuComponents {
    Menu?: ReactNamespace.ComponentType<Record<string, unknown>>;
    MenuItem?: ReactNamespace.ComponentType<Record<string, unknown>>;
    MenuGroup?: ReactNamespace.ComponentType<Record<string, unknown>>;
    MenuSeparator?: ReactNamespace.ComponentType<Record<string, unknown>>;
    MenuCheckboxItem?: ReactNamespace.ComponentType<Record<string, unknown>>;
    MenuRadioItem?: ReactNamespace.ComponentType<Record<string, unknown>>;
    MenuControlItem?: ReactNamespace.ComponentType<Record<string, unknown>>;
    [name: string]: ReactNamespace.ComponentType<Record<string, unknown>> | undefined;
}

export interface ReactRoot {
    render(node: ReactNamespace.ReactNode): void;
    unmount(): void;
}

export const Common: {
    React?: ReactApi;
    ReactDOM?: ReactDomApi;
    /** react-dom/client's createRoot, for Vantacord's own UI layer. */
    createRoot?: (container: Element) => ReactRoot;
    FluxDispatcher?: FluxDispatcherApi;
    ComponentDispatch?: ComponentDispatchApi;
    Menu: MenuComponents;
} = { Menu: {} };

let resolveReady!: () => void;
/** Resolves once React and the Flux dispatcher are found: the point where plugins can start. */
export const commonsReady = new Promise<void>(resolve => (resolveReady = resolve));

function checkReady(): void {
    if (Common.React && Common.FluxDispatcher) resolveReady();
}

/** Starts watching for the common modules. Call once, before Discord's modules load. */
export function watchCommons(): void {
    waitFor<ReactApi>(["createElement", "useEffect", "useState"], react => {
        Common.React = react;
        log.info(`Found React ${String(react.version)}`);
        checkReady();
    });
    waitFor<ReactDomApi>(["createPortal", "flushSync"], dom => (Common.ReactDOM = dom));
    waitFor<FluxDispatcherApi>(["dispatch", "subscribe", "unsubscribe"], flux => {
        Common.FluxDispatcher = flux;
        log.info("Found the Flux dispatcher");
        checkReady();
    });
    // react-dom/client; its createRoot checks the container's nodeType (seen in Discord's web bundle, React DOM 19.2.3).
    waitFor<{ createRoot: NonNullable<(typeof Common)["createRoot"]> }>(
        m =>
            typeof (m as { createRoot?: unknown } | null)?.createRoot === "function" &&
            filters.byCode("nodeType")((m as { createRoot: unknown }).createRoot),
        client => {
            Common.createRoot = client.createRoot;
            resolveRoot();
        },
    );
    waitFor<ComponentDispatchApi>(["dispatchToLastSubscribed"], dispatch => (Common.ComponentDispatch = dispatch));
    waitFor<MenuComponents[string]>(filters.componentByCode('path:["empty"]'), menu => (Common.Menu.Menu = menu));
}

/**
 * For a start that stalled: looks for React and the Flux dispatcher in webpack's module cache, in case they
 * loaded without being seen (a module that ran outside Vantacord's wrapper). Returns what it found this way
 * and what is still missing, for the log.
 */
export function recheckCommons(): { foundLate: string[]; missing: string[] } {
    const foundLate: string[] = [];
    if (!Common.React) {
        const react = find<ReactApi>(filters.byProps("createElement", "useEffect", "useState"));
        if (react) {
            Common.React = react;
            foundLate.push("React");
        }
    }
    if (!Common.FluxDispatcher) {
        const flux = find<FluxDispatcherApi>(filters.byProps("dispatch", "subscribe", "unsubscribe"));
        if (flux) {
            Common.FluxDispatcher = flux;
            foundLate.push("FluxDispatcher");
        }
    }
    checkReady();
    const missing = (["React", "FluxDispatcher"] as const).filter(name => !Common[name]);
    return { foundLate, missing };
}

let resolveRoot!: () => void;
/** Resolves once react-dom/client's createRoot is found: the point where Vantacord's UI can mount. */
export const createRootReady = new Promise<void>(resolve => (resolveRoot = resolve));

/** For tests: put modules in place without webpack. */
export function _setCommon(values: Partial<typeof Common>): void {
    Object.assign(Common, values);
    checkReady();
    if (values.createRoot) resolveRoot();
}
