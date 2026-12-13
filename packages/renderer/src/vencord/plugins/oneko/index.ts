// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: copied from Vencord (https://github.com/Vendicated/Vencord) src/plugins/oneko/index.ts at 7d6d15f; its notice follows.
// Local changes are marked "Vantacord:".
/*
 * Vencord, a modification for Discord's desktop app
 * Copyright (c) 2022 Vendicated and contributors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

import { Devs } from "@utils/constants";
import definePlugin from "@utils/types";

import { startOneko } from "./oneko";
// Vantacord: the script and sprite are bundled (oneko.ts, oneko.gif) instead of fetched from GitHub and evaluated.
import sprite from "./oneko.gif?dataurl";

let stopOneko: (() => void) | undefined;

export default definePlugin({
    name: "oneko",
    description: "cat follow mouse (real)",
    tags: ["Fun", "Appearance"],
    // Listing adryd here because this literally just evals her script
    authors: [Devs.Ven, Devs.adryd],

    start() {
        stopOneko = startOneko(sprite);
    },

    stop() {
        stopOneko?.();
        stopOneko = undefined;
    }
});
