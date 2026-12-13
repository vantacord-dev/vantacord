// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: the renderer's handle on native.ts.

import { PluginNative } from "@utils/types";

export const Native = VencordNative.pluginHelpers.GifProviderSwitcher as PluginNative<typeof import("./native")>;
