// SPDX-License-Identifier: GPL-3.0-or-later

import type * as ReactNamespace from "react";

import { lazyWebpack } from "../webpack";
import { Common } from "../webpack/common";

/**
 * Discord's own React. Vantacord's components compile JSX to `React.createElement` with this binding
 * (see tsconfig jsxFactory), so React is never bundled and hooks share Discord's React instance.
 */
export const React: typeof ReactNamespace = lazyWebpack(() => Common.React, "React");
