// SPDX-License-Identifier: GPL-3.0-or-later

import type { InjectorApi } from "../api";

declare global {
    interface Window {
        vantacord: InjectorApi;
    }
}
