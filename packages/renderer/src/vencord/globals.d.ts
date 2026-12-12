// SPDX-License-Identifier: GPL-3.0-or-later

// Globals the copied Vencord code expects (Vencord's src/globals.d.ts declares the same names);
// the build defines the IS_* flags (scripts/build.ts, VENCORD_DEFINES).

import type { Style } from "@api/Styles";

declare global {
    export var IS_WEB: boolean;
    export var IS_EXTENSION: boolean;
    export var IS_USERSCRIPT: boolean;
    export var IS_STANDALONE: boolean;
    export var IS_UPDATER_DISABLED: boolean;
    export var IS_DEV: boolean;
    export var IS_REPORTER: boolean;
    export var IS_ANTI_CRASH_TEST: boolean;
    export var IS_DISCORD_DESKTOP: boolean;
    export var IS_VESKTOP: boolean;
    export var IS_EQUIBOP: boolean;
    export var VERSION: string;
    export var BUILD_TIMESTAMP: number;

    export var VencordNative: any;
    export var Vencord: any;
    export var VencordStyles: Map<string, Style>;
    export var VantacordVencordCss: string[] | undefined;
    export var DiscordNative: any;
    export var Vesktop: any;
    export var VesktopNative: any;

    interface Window {
        webpackChunkdiscord_app: { push(chunk: any): any; pop(): any };
        [k: string]: any;
    }
}

export {};
