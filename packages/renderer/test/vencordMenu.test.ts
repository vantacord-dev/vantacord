// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import { Menu } from "@webpack/common";
import { expect, it } from "vitest";

import { Common } from "../src/core/webpack/common";
import { installVencordCompat } from "../src/vencord/bootstrap";

it("gives copied Vencord plugins the menu item components Vantacord's ContextMenuAPI registers", () => {
    (window as unknown as { Vencord: object }).Vencord = {};
    installVencordCompat();
    const MenuItem = () => null;
    (Common.Menu as Record<string, unknown>)["MenuItem"] = MenuItem;
    expect(Menu.MenuItem).toBe(MenuItem);
});
