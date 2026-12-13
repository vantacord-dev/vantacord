// SPDX-License-Identifier: GPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";

import type { JsonObject } from "@vantacord/shared";

import { definePluginSettings, makeRange } from "../src/api/plugin";
import { OptionType } from "../src/api/types";
import {
    memoryBackend,
    migrate,
    SAVE_DELAY_MS,
    SETTINGS_VERSION,
    SettingsStore,
    validateSchema,
} from "../src/core/settings";

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const schema = definePluginSettings({
    name: { type: OptionType.STRING, description: "Name", default: "anon" },
    count: { type: OptionType.NUMBER, description: "Count" },
    big: { type: OptionType.BIGINT, description: "Big", default: 5n },
    on: { type: OptionType.BOOLEAN, description: "On" },
    mode: {
        type: OptionType.SELECT,
        description: "Mode",
        options: [
            { label: "A", value: "a" },
            { label: "B", value: "b", default: true },
        ],
    },
    level: { type: OptionType.SLIDER, description: "Level", range: makeRange(1, 10) },
    tags: {
        type: OptionType.CUSTOM,
        description: "Tags",
        toValue: (raw: string) => raw.split(",").length,
        fromValue: (n: number) => Array.from({ length: n }, () => "x").join(","),
    },
});

describe("settings", () => {
    it("migrates unversioned documents", () => {
        expect(migrate({ plugins: { A: { enabled: true } } })).toEqual({
            version: SETTINGS_VERSION,
            core: {},
            plugins: { A: { enabled: true } },
        });
    });

    it("gives defaults, decodes stored values and ignores ones that do not fit", () => {
        const store = new SettingsStore(
            memoryBackend({
                version: 1,
                plugins: { P: { count: "seven", big: "12345678901234567890", level: 99, tags: "a,b,c" } },
            }),
        );
        const s = store.pluginSettings("P", schema);
        expect(s.name).toBe("anon");
        expect(s.count).toBe(0);
        expect(s.big).toBe(12345678901234567890n);
        expect(s.on).toBe(false);
        expect(s.mode).toBe("b");
        expect(s.level).toBe(1);
        expect(s.tags).toBe(3);
        expect(Object.keys(s)).toEqual(Object.keys(schema));
    });

    it("validates writes, notifies listeners and saves debounced", async () => {
        vi.useFakeTimers();
        const backend = memoryBackend();
        const store = new SettingsStore(backend);
        const s = store.pluginSettings("P", schema);
        const changed = vi.fn();
        store.subscribe("plugins.P", changed);

        s.big = 99n;
        s.mode = "a";
        s.tags = 2;
        expect(() => (s.count = Number.NaN)).toThrow(TypeError);
        expect(() => ((s as Record<string, unknown>)["mode"] = "c")).toThrow(/not one of the options/);
        expect(() => (s.level = 11)).toThrow(/from 1 to 10/);
        expect(() => ((s as Record<string, unknown>)["missing"] = 1)).toThrow(/no setting/);
        expect(changed).toHaveBeenCalledTimes(3);
        expect(backend.saved).toHaveLength(0);

        await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
        expect(backend.saved).toHaveLength(1);
        expect(backend.saved[0]?.["plugins"]).toEqual({ P: { big: "99", mode: "a", tags: "x,x" } });
    });

    it("takes in another window's save in place, keeping its own unsaved sections", async () => {
        vi.useFakeTimers();
        let push: (settings: JsonObject) => void = () => {};
        const backend = {
            ...memoryBackend({ version: 1, core: {}, plugins: { A: { x: 1 }, B: { y: 1 } } }),
            onExternalChange: (listener: typeof push) => void (push = listener),
        };
        const store = new SettingsStore(backend);
        const heldByPlugin = store.pluginData("A");
        const changedA = vi.fn();
        store.subscribe("plugins.A", changedA);

        store.setPluginEnabled("B", true); // changed here, not saved yet
        push({ version: 1, core: { theme: "dark" }, plugins: { A: { x: 2 }, B: { y: 2 }, C: { enabled: true } } });

        expect(heldByPlugin).toEqual({ x: 2 }); // the same object, updated
        expect(changedA).toHaveBeenCalledTimes(1);
        expect(store.getCore("theme", "")).toBe("dark");
        expect(store.getPluginEnabled("C")).toBe(true);
        expect(store.pluginData("B")).toEqual({ y: 1, enabled: true }); // this window's change wins

        await vi.advanceTimersByTimeAsync(SAVE_DELAY_MS);
        expect(backend.saved.at(-1)?.["plugins"]).toEqual({
            A: { x: 2 },
            B: { y: 1, enabled: true },
            C: { enabled: true },
        });
    });

    it("stores enabled state and core values", () => {
        const store = new SettingsStore(memoryBackend());
        expect(store.getPluginEnabled("P")).toBeUndefined();
        store.setPluginEnabled("P", true);
        expect(store.getPluginEnabled("P")).toBe(true);
        store.setCore("useQuickCss", false);
        expect(store.getCore("useQuickCss", true)).toBe(false);
        expect(store.getCore("missing", 3)).toBe(3);
    });

    it("survives a backend that fails to load", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const store = new SettingsStore({
            load: () => {
                throw new Error("disk");
            },
            save: async () => {},
        });
        expect(store.snapshot()).toEqual({ version: SETTINGS_VERSION, core: {}, plugins: {} });
    });

    it("reports schema problems", () => {
        expect(validateSchema(schema)).toEqual([]);
        expect(
            validateSchema({
                a: { type: OptionType.SELECT, description: "x" },
                b: { type: OptionType.SLIDER, description: "x" },
                c: { type: OptionType.NUMBER, description: "x", default: "no" as unknown as number },
            }),
        ).toEqual([
            'setting "a" needs options',
            'setting "b" needs a range',
            'setting "c" has an invalid default: Expected a finite number, got string',
        ]);
    });

    it("makeRange checks its bounds", () => {
        expect(makeRange(0, 1, 0.5)).toEqual([0, 1, 0.5]);
        expect(() => makeRange(1, 1)).toThrow(RangeError);
        expect(() => makeRange(0, 1, 2)).toThrow(RangeError);
    });
});

it("types each setting by its option type (checked by tsc)", () => {
    const typed = new SettingsStore(memoryBackend()).pluginSettings("T", {
        on: { type: OptionType.BOOLEAN, description: "x", default: true },
        pick: {
            type: OptionType.SELECT,
            description: "x",
            options: [
                { label: "A", value: "a" },
                { label: "B", value: "b" },
            ],
        },
        size: { type: OptionType.SLIDER, description: "x", range: makeRange(0, 4) },
    });
    typed.on = false satisfies boolean;
    typed.pick = "b" satisfies "a" | "b";
    typed.size = 2 satisfies number;
    expect(() => {
        // @ts-expect-error -- not one of the options
        typed.pick = "c";
    }).toThrow(TypeError);
});
