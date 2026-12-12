// SPDX-License-Identifier: GPL-3.0-or-later

import type { VantacordNative } from "@vantacord/shared";

declare global {
    interface Window {
        VantacordNative?: VantacordNative;
    }
}

/** The desktop bridge from the preload. Absent in the web build and in tests: callers must handle that. */
export function getNative(): VantacordNative | undefined {
    return typeof window === "undefined" ? undefined : window.VantacordNative;
}
