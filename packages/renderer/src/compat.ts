// SPDX-License-Identifier: GPL-3.0-or-later

// What the page allows, checked before Vantacord changes anything. A missing capability turns the
// matching feature off with a logged reason instead of failing later.

import { getNative } from "./core/native";
import type { PatchStatus } from "./core/patcher/source";

export interface Capabilities {
    /** The desktop bridge from the preload (settings file, QuickCSS file, log file). */
    native: boolean;
    /** eval is allowed by the page's Content-Security-Policy; source patches need it. */
    eval: boolean;
    /** Constructed stylesheets, used for QuickCSS and toasts. */
    constructedStyles: boolean;
}

export function detectCapabilities(): Capabilities {
    let evalAllowed = false;
    try {
        evalAllowed = (0, eval)("1+1") === 2;
    } catch {
        // Blocked by CSP.
    }
    let constructedStyles = false;
    try {
        constructedStyles =
            typeof CSSStyleSheet === "function" &&
            "replaceSync" in CSSStyleSheet.prototype &&
            "adoptedStyleSheets" in document;
    } catch {
        // Not a document.
    }
    return { native: !!getNative(), eval: evalAllowed, constructedStyles };
}

/** Patches that never reached a module: their plugin's Discord integration is not working. */
export function unappliedPatches(statuses: PatchStatus[]): PatchStatus[] {
    return statuses.filter(s => s.applied.length === 0);
}
