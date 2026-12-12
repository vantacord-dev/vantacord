// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";

import { TypedEmitter } from "../src/index";

interface TestEvents {
    saved: [path: string, size: number];
    reset: [];
}

describe("TypedEmitter", () => {
    it("delivers typed arguments and unsubscribes", () => {
        const emitter = new TypedEmitter<TestEvents>();
        const calls: [string, number][] = [];
        const off = emitter.on("saved", (path, size) => calls.push([path, size]));
        emitter.emit("saved", "a.json", 10);
        off();
        emitter.emit("saved", "b.json", 20);
        expect(calls).toEqual([["a.json", 10]]);
        expect(emitter.listenerCount("saved")).toBe(0);
    });

    it("runs once listeners a single time", () => {
        const emitter = new TypedEmitter<TestEvents>();
        const listener = vi.fn();
        emitter.once("reset", listener);
        emitter.emit("reset");
        emitter.emit("reset");
        expect(listener).toHaveBeenCalledTimes(1);
    });

    it("isolates a throwing listener from the others", () => {
        const onListenerError = vi.fn();
        const emitter = new TypedEmitter<TestEvents>({ onListenerError });
        const after = vi.fn();
        emitter.on("reset", () => {
            throw new Error("plugin bug");
        });
        emitter.on("reset", after);
        expect(() => emitter.emit("reset")).not.toThrow();
        expect(after).toHaveBeenCalledTimes(1);
        expect(onListenerError).toHaveBeenCalledWith(expect.any(Error), "reset");
    });

    it("survives an error handler that throws", () => {
        const emitter = new TypedEmitter<TestEvents>({
            onListenerError: () => {
                throw new Error("handler bug");
            },
        });
        emitter.on("reset", () => {
            throw new Error("plugin bug");
        });
        expect(() => emitter.emit("reset")).not.toThrow();
    });

    it("lets a listener remove another during emit without skipping it this round", () => {
        const emitter = new TypedEmitter<TestEvents>();
        const second = vi.fn();
        emitter.on("reset", () => emitter.off("reset", second));
        emitter.on("reset", second);
        emitter.emit("reset");
        emitter.emit("reset");
        expect(second).toHaveBeenCalledTimes(1);
    });

    it("clears one event or all events", () => {
        const emitter = new TypedEmitter<TestEvents>();
        emitter.on("reset", () => undefined);
        emitter.on("saved", () => undefined);
        emitter.clear("reset");
        expect(emitter.listenerCount("reset")).toBe(0);
        expect(emitter.listenerCount("saved")).toBe(1);
        emitter.clear();
        expect(emitter.listenerCount("saved")).toBe(0);
    });
});
