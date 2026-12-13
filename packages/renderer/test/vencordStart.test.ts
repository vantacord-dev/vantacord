// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import { _resolveReady } from "@webpack";
import { expect, it } from "vitest";

import { fromVencord } from "../src/vencord/adapter";

it("starts Vencord plugins once Discord has connected, as Vencord does, and cancels on an earlier stop", async () => {
    const calls: string[] = [];
    const plugin = (name: string) =>
        fromVencord({ name, description: "", authors: [], start: () => void calls.push(name) } as never);
    const kept = plugin("Kept");
    const cancelled = plugin("Cancelled");
    await kept.start();
    await cancelled.start();
    await cancelled.stop();
    expect(calls).toEqual([]);

    _resolveReady();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toEqual(["Kept"]);
});
