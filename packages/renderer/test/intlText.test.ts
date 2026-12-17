// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";

vi.mock("@webpack/common", () => ({}));

const { intlText } = await import("../src/vencord/utils/discord");

describe("intlText", () => {
    it("passes strings and React nodes through", () => {
        expect(intlText("Edited")).toBe("Edited");
        expect(intlText(null)).toBeNull();
        const node = { type: "span", props: {} };
        expect(intlText(node)).toBe(node);
    });

    it("turns Discord's message objects into text", () => {
        expect(intlText({ locale: "en-US", ast: ["x"], reserialize: () => "edited" })).toBe("edited");
        expect(intlText({ locale: "en-US", ast: ["Message ", ["b", 1], "edited"] })).toBe("Message edited");
    });
});
