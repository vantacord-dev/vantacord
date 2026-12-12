// SPDX-License-Identifier: GPL-3.0-or-later

// Entry point of the extension's page script: install the browser bridge, then start the same
// renderer the desktop app runs. The extension injects this before Discord's own scripts, and
// imports run in order, so the bridge exists before the renderer looks for it.

import "./install";
// The shared renderer (packages/renderer/src/runtime.ts), built with the web plugin set.
import "~renderer";
