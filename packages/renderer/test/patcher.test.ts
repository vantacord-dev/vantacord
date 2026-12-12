// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";

import { PatchHelper } from "../src/core/patcher";

afterEach(() => vi.restoreAllMocks());

function target() {
    return {
        factor: 2,
        multiply(a: number, b: number): number {
            return a * b * this.factor;
        },
    };
}

describe("PatchHelper", () => {
    it("before can change arguments; after sees and can replace the result", () => {
        const obj = target();
        const patches = new PatchHelper("Test");
        patches.before(obj, "multiply", ctx => {
            ctx.$args[0] = 10;
        });
        patches.after(obj, "multiply", ctx => {
            expect(ctx.$self).toBe(obj);
            return (ctx.result ?? 0) + 1;
        });
        expect(obj.multiply(1, 3)).toBe(61);
    });

    it("chains insteads, newest outermost, each able to call the next", () => {
        const obj = target();
        const patches = new PatchHelper("Test");
        patches.instead(obj, "multiply", ctx => ctx.original(...ctx.$args) + 100, "first");
        patches.instead(obj, "multiply", ctx => ctx.original(...ctx.$args) * -1, "second");
        expect(obj.multiply(1, 1)).toBe(-102);
    });

    it("isolates throwing callbacks", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const obj = target();
        const patches = new PatchHelper("Test");
        patches.before(obj, "multiply", () => {
            throw new Error("before");
        });
        patches.instead(obj, "multiply", () => {
            throw new Error("instead");
        });
        patches.after(obj, "multiply", () => {
            throw new Error("after");
        });
        expect(obj.multiply(2, 3)).toBe(12);
    });

    it("unpatches by name and restores the original method when none remain", () => {
        const obj = target();
        const original = obj.multiply;
        const patches = new PatchHelper("Test");
        patches.after(obj, "multiply", () => 0, "zero");
        patches.after(obj, "multiply", ctx => ctx.result, "noop");
        expect(() => patches.after(obj, "multiply", () => 1, "zero")).toThrow(/already exists/);
        expect(obj.multiply(1, 1)).toBe(0);
        expect(patches.unpatch("zero")).toBe(true);
        expect(patches.unpatch("zero")).toBe(false);
        expect(obj.multiply(1, 1)).toBe(2);
        patches.unpatchAll();
        expect(obj.multiply).toBe(original);
        expect(patches.names).toEqual([]);
    });

    it("keeps the wrapper when someone else wrapped the method after it", () => {
        const obj = target();
        const patches = new PatchHelper("Test");
        patches.after(obj, "multiply", ctx => (ctx.result ?? 0) + 1);
        const ours = obj.multiply;
        obj.multiply = function (a, b) {
            return ours.call(this, a, b) * 10;
        };
        patches.unpatchAll();
        expect(obj.multiply(1, 1)).toBe(20);
    });

    it("for() returns one shared registry per owner", () => {
        expect(PatchHelper.for("A")).toBe(PatchHelper.for("A"));
        expect(PatchHelper.for("A")).not.toBe(PatchHelper.for("B"));
    });
});
