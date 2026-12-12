// SPDX-License-Identifier: GPL-3.0-or-later

// The public plugin API. Plugins import everything from here; nothing else in the renderer is a
// stable interface. Discord's modules (React, Flux, ...) are found at run time: reading one before
// Discord has loaded it throws a clear error instead of returning undefined.

import { commonsReady, Common } from "../core/webpack/common";
import type { ComponentDispatchApi, FluxDispatcherApi, MenuComponents, ReactDomApi } from "../core/webpack/common";
import {
    filters,
    find,
    findAll,
    findByCode,
    findByProps,
    findComponentByCode,
    findStore,
    lazyWebpack,
    onModuleLoad,
    waitFor,
} from "../core/webpack";

export * from "./types";
export * from "./discord";
export { definePlugin, definePluginSettings, getSettings, makeRange, useSettings } from "./plugin";
export { copyToClipboard, debounce, openExternal, sleep } from "./utils";
export { PatchHelper } from "../core/patcher";
export type { PatchContext } from "../core/patcher";
export {
    addContextMenuPatch,
    addGlobalContextMenuPatch,
    findGroupChildrenByChildId,
    removeContextMenuPatch,
} from "../core/contextmenu";
export { addProfileBadge, removeProfileBadge } from "../core/badges";
export type { ProfileBadge } from "../core/badges";
export { showToast } from "../core/toast";
export type { ToastHandle, ToastOptions, ToastType } from "../core/toast";
export { pluginLogger } from "../core/plugins";
export { openSettings } from "../core/ui";
export type { SettingsTab } from "../core/ui";
export { React } from "../core/ui/react";
export { CopyIcon, ImageInvisible, ImageVisible } from "../components/icons";
export type { IconProps } from "../components/icons";
export type { MessageObject, SendMessageOptions } from "../core/messageEvents";
export { Button, ErrorBoundary, Forms, Margins, Select, Slider, Switch, TextArea, TextInput } from "../components/ui";
export { lazyWebpack };
export { Common };

export const Webpack = {
    find,
    findAll,
    findByProps,
    findByCode,
    findComponentByCode,
    findStore,
    waitFor,
    onModuleLoad,
    filters,
    lazyWebpack,
    /** Resolves when React and the Flux dispatcher have loaded. */
    onceReady: commonsReady,
};

export const ReactDOM: ReactDomApi = lazyWebpack(() => Common.ReactDOM, "ReactDOM");
export const FluxDispatcher: FluxDispatcherApi = lazyWebpack(() => Common.FluxDispatcher, "FluxDispatcher");
export const ComponentDispatch: ComponentDispatchApi = lazyWebpack(() => Common.ComponentDispatch, "ComponentDispatch");
/** Discord's menu components; individual items appear once the ContextMenuAPI plugin has named them. */
export const Menu: MenuComponents = Common.Menu;
