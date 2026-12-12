// SPDX-License-Identifier: GPL-3.0-or-later

import type { VantacordNative } from "@vantacord/shared";

declare global {
    interface Window {
        VantacordNative?: VantacordNative;
    }
}
