// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import { _resolveReady } from "@webpack";
import { expect, it, vi } from "vitest";

import { setActivePlugins } from "../src/core/plugins";
import { fromVencord } from "../src/vencord/adapter";

it("starts Vencord plugins once Discord has connected, as Vencord does, cancels on an earlier stop, and reports failures", async () => {
    const calls: string[] = [];
    const reportFailure = vi.fn();
    setActivePlugins({ reportFailure } as never);
    const plugin = (name: string, start = () => void calls.push(name)) =>
        fromVencord({ name, description: "", authors: [], start } as never);
    const kept = plugin("Kept");
    const cancelled = plugin("Cancelled");
    const broken = plugin("Broken", () => {
        throw new Error("no user yet");
    });
    try {
        await kept.start();
        await cancelled.start();
        await cancelled.stop();
        await broken.start();
        expect(calls).toEqual([]);

        _resolveReady();
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(calls).toEqual(["Kept"]);
        expect(reportFailure).toHaveBeenCalledWith("Broken", expect.objectContaining({ message: "no user yet" }));
    } finally {
        setActivePlugins(undefined);
    }
});
