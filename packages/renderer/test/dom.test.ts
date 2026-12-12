// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";

import { startQuickCss } from "../src/core/quickcss";
import { memoryBackend, SettingsStore } from "../src/core/settings";
import { showToast } from "../src/core/toast";

afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
});

describe("toasts", () => {
    it("shows an announced message that hides itself", async () => {
        vi.useFakeTimers();
        showToast("Saved", { type: "success", duration: 1000 });
        const root = document.getElementById("vantacord-toasts");
        expect(root?.getAttribute("role")).toBe("status");
        expect(root?.getAttribute("aria-live")).toBe("polite");
        const toast = root?.querySelector(".vc-toast") as HTMLElement;
        expect(toast.textContent).toBe("Saved");
        expect(toast.dataset["type"]).toBe("success");
        await vi.advanceTimersByTimeAsync(1200);
        expect(root?.childElementCount).toBe(0);
    });

    it("keeps at most five and dismisses on click", () => {
        for (let i = 0; i < 7; i++) showToast(`t${i}`, { duration: 0 });
        const root = document.getElementById("vantacord-toasts") as HTMLElement;
        expect([...root.children].map(c => c.textContent)).toEqual(["t2", "t3", "t4", "t5", "t6"]);
        const handle = showToast("x", { duration: 0 });
        handle.dismiss();
        expect(root.lastElementChild?.classList.contains("vc-hiding")).toBe(true);
    });
});

describe("QuickCSS", () => {
    it("applies the CSS, follows changes and the on/off setting, and removes itself", async () => {
        let listener: ((css: string) => void) | undefined;
        const source = {
            get: async () => "body { color: red; }",
            onChange: (l: (css: string) => void) => {
                listener = l;
                return () => (listener = undefined);
            },
        };
        const settings = new SettingsStore(memoryBackend());
        const before = document.adoptedStyleSheets.length;
        const quickCss = await startQuickCss(source, settings);
        expect(document.adoptedStyleSheets.length).toBe(before + 1);
        expect(quickCss.css).toBe("body { color: red; }");

        listener?.("a { color: blue; }");
        expect(quickCss.css).toBe("a { color: blue; }");
        quickCss.setEnabled(false);
        expect(quickCss.css).toBe("");
        quickCss.setEnabled(true);
        expect(quickCss.css).toBe("a { color: blue; }");

        quickCss.stop();
        expect(listener).toBeUndefined();
        expect(document.adoptedStyleSheets.length).toBe(before);
    });
});
