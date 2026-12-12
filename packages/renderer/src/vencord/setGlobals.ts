// SPDX-License-Identifier: GPL-3.0-or-later

// The `Vencord` and `VencordNative` globals, defined before any copied Vencord module loads (some
// read them while loading). The build imports this module first in the plugin index; bootstrap.ts
// fills in `Vencord` once its parts are loaded.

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
    themes: { getSystemValues: async () => ({}) },
    // Main-process helpers of individual plugins; see ASSUMPTIONS.md (Translate, OpenInApp).
    pluginHelpers: {},
};
// Used in patches as Vencord.Util.copyToClipboard.
Object.assign(g.Vencord, { Util: { copyToClipboard } });
