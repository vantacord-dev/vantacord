// SPDX-License-Identifier: GPL-3.0-or-later

// The `Vencord` and `VencordNative` globals, defined before any copied Vencord module loads (some
// read them while loading). The build imports this module first in the plugin index; bootstrap.ts
// fills in `Vencord` once its parts are loaded.

import type { JsonValue, VantacordNative } from "@vantacord/shared";

import { copyToClipboard, openExternal } from "../api/utils";

// globalThis, not window: the same object in the page, and the build also loads this in Node.
const g = globalThis as typeof globalThis & { Vencord?: object; VencordNative?: object };
g.Vencord ??= {};
g.VencordNative ??= {
    native: {
        openExternal,
        getRendererCss: async () => (window.VantacordVencordCss ?? []).join("\n"),
        onRendererCssUpdate: () => {},
    },
    // Hosts are allowed through PLUGIN_PAGE_SOURCES (@vantacord/shared), including https servers set in settings.
    csp: { isDomainAllowed: async () => true, requestAddOverride: async () => "ok" },
    themes: { getSystemValues: async () => ({}) },
    // VencordNative.pluginHelpers.<Plugin>.<method>(...args) calls that plugin's main-process helper.
    pluginHelpers: new Proxy({} as Record<string, unknown>, {
        get: (_, plugin) =>
            typeof plugin !== "string"
                ? undefined
                : new Proxy({} as Record<string, unknown>, {
                      get: (__, method) =>
                          typeof method !== "string"
                              ? undefined
                              : (...args: unknown[]) => {
                                    const native = (globalThis as { VantacordNative?: VantacordNative })
                                        .VantacordNative;
                                    if (!native)
                                        return Promise.reject(new Error("Vantacord's bridge is not available"));
                                    return native.pluginHelper(plugin, method, ...(args as JsonValue[]));
                                },
                  }),
    }),
};
// Used in patches as Vencord.Util.copyToClipboard.
Object.assign(g.Vencord, { Util: { copyToClipboard } });
