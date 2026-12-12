// SPDX-License-Identifier: GPL-3.0-or-later

import { createWebNative } from "./shim";

window.VantacordNative ??= createWebNative();
