// SPDX-License-Identifier: GPL-3.0-or-later

// Starts the copied Vencord library on top of Vantacord: feeds Vencord's webpack finders from
// Vantacord's webpack hook, provides the `Vencord` and `VencordNative` globals that ported code and
// patches call, adds Vencord's stylesheets and runs queued settings migrations. The module-load loop
// follows Vencord's src/webpack/patchWebpack.ts (GPL-3.0-or-later, Copyright (c) 2022 Vendicated
// and contributors).

import * as ChatButtons from "@api/ChatButtons";
import * as Commands from "@api/Commands";
import * as HeaderBar from "@api/HeaderBar";
import * as MemberListDecorators from "@api/MemberListDecorators";
import * as MessageAccessories from "@api/MessageAccessories";
import * as MessageDecorations from "@api/MessageDecorations";
import * as MessagePopover from "@api/MessagePopover";
import * as Notices from "@api/Notices";
import * as PluginManager from "@api/PluginManager";
import * as ServerList from "@api/ServerList";
import { runPendingMigrations, Settings } from "@api/Settings";
import * as Styles from "@api/Styles";
import * as SurfaceClasses from "@api/SurfaceClasses";
import * as UserArea from "@api/UserArea";
import * as Webpack from "@webpack";
import * as Common from "@webpack/common";

import { logger } from "../core/logger";
import { Common as VantacordCommon } from "../core/webpack/common";
import { MENU_ITEM_NAMES } from "../plugins/contextMenuApi";
import { onModuleLoad, webpackFound } from "../core/webpack";

const log = logger.child("Vencord");

declare global {
    interface Window {
        Vencord?: unknown;
        VencordNative?: unknown;
        VantacordVencordCss?: string[];
    }
}

/** Runs Vencord's module listeners and waitFor subscriptions for one module (as Vencord's patcher does). */
function onModule(exports: unknown, id: PropertyKey): void {
    // As Vencord's own webpack hook does: hide modules whose exports answer every property name (and such
    // exports) from Vencord's finders, or findByProps matches them first (Flux, stores) and plugins crash.
    if (Webpack.cache && Webpack._blacklistBadModules(Webpack.cache, exports as never, id)) return;
    if (exports == null) return;
    for (const callback of Webpack.moduleListeners) {
        try {
            callback(exports, id);
        } catch (error) {
            log.error("A Vencord module listener threw", error);
        }
    }
    for (const [filter, callback] of Webpack.waitForSubscriptions) {
        try {
            if (filter(exports)) {
                Webpack.waitForSubscriptions.delete(filter);
                callback(exports, id);
                continue;
            }
            if (typeof exports !== "object") continue;
            for (const key in exports) {
                let value: unknown;
                try {
                    value = (exports as Record<string, unknown>)[key];
                } catch {
                    continue; // not initialized yet (circular import)
                }
                if (value != null && filter(value)) {
                    Webpack.waitForSubscriptions.delete(filter);
                    callback(value, id);
                    break;
                }
            }
        } catch (error) {
            log.error("A Vencord waitFor subscription threw", error);
        }
    }
}

/** Call before Discord's modules load. */
export function installVencordCompat(): void {
    Object.assign(window.Vencord as object, {
        Api: {
            ChatButtons,
            Commands,
            HeaderBar,
            MemberListDecorators,
            MessageAccessories,
            MessageDecorations,
            MessagePopover,
            Notices,
            PluginManager,
            ServerList,
            Styles,
            SurfaceClasses,
            UserArea,
        },
        Webpack: { ...Webpack, Common },
        Settings,
    });

    // Vencord's ContextMenuAPI fills Vencord's Menu with Discord's menu item components; Vantacord's fills
    // its own. Without this, Menu.MenuItem and the rest stay undefined in copied plugins, and Discord's
    // menu throws ("only allows Items") on the first plugin item, crashing the whole menu.
    for (const name of new Set(Object.values(MENU_ITEM_NAMES)))
        Object.defineProperty(Common.Menu, name, {
            get: () => (VantacordCommon.Menu as Record<string, unknown>)[name],
            configurable: true,
            enumerable: true,
        });

    void webpackFound.then(wreq => {
        Webpack._initWebpack(wreq as never);
        // Modules that ran before Vantacord adopted webpack.
        for (const [id, module] of Object.entries(wreq.c ?? {})) onModule(module?.exports, id);
    });
    onModuleLoad((exports, id) => onModule(exports, id));
}

/** Call once Vantacord's settings are loaded. */
export function startVencordCompat(): void {
    runPendingMigrations();
    Styles.initStyles();
}
