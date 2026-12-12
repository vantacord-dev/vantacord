// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from "vitest";

import { createMemorySink, Logger, redact, redactValue } from "../src/index";
import type { LogEntry } from "../src/index";

// Built at runtime so no credential-shaped literal sits in the source tree.
const fakeDiscordToken = ["A".repeat(26), "B".repeat(6), "C".repeat(38)].join(".");
const fakeOpenAiKey = "sk-" + "x".repeat(40);
const fakeAnthropicKey = "sk-ant-" + "y".repeat(40);

describe("redact", () => {
    it("removes Discord tokens", () => {
        expect(redact(`token is ${fakeDiscordToken} ok`)).toBe("token is [REDACTED] ok");
    });

    it("removes legacy MFA tokens", () => {
        expect(redact("mfa." + "z".repeat(84))).toBe("[REDACTED]");
    });

    it("removes API keys and keeps the auth scheme readable", () => {
        expect(redact(fakeOpenAiKey)).toBe("[REDACTED]");
        expect(redact(fakeAnthropicKey)).toBe("[REDACTED]");
        expect(redact("Authorization: Bearer abcdefghijklmnopqrstuvwxyz123456")).toBe(
            "Authorization: Bearer [REDACTED]",
        );
        expect(redact("DeepL-Auth-Key 1234abcd-12ab-34cd-56ef-1234567890ab:fx")).toBe("DeepL-Auth-Key [REDACTED]");
    });

    it("leaves ordinary text alone", () => {
        const text = "Plugin MessageLogger started in 12ms (v0.1.0)";
        expect(redact(text)).toBe(text);
    });
});

describe("redactValue", () => {
    it("masks sensitive keys and redacts nested strings", () => {
        const result = redactValue({
            accessToken: "anything",
            headers: { "x-api-key": "k", note: `uses ${fakeOpenAiKey}` },
            list: [fakeDiscordToken, 3],
        });
        expect(result).toEqual({
            accessToken: "[REDACTED]",
            headers: { "x-api-key": "[REDACTED]", note: "uses [REDACTED]" },
            list: ["[REDACTED]", 3],
        });
    });

    it("marks true cycles but copies shared references", () => {
        const shared = { a: 1 };
        const cyclic: Record<string, unknown> = { shared, again: shared };
        cyclic["self"] = cyclic;
        expect(redactValue(cyclic)).toEqual({ shared: { a: 1 }, again: { a: 1 }, self: "[Circular]" });
    });

    it("serializes errors and dates", () => {
        const error = new Error(`failed with ${fakeOpenAiKey}`);
        const result = redactValue(error) as { name: string; message: string };
        expect(result.name).toBe("Error");
        expect(result.message).toBe("failed with [REDACTED]");
        expect(redactValue(new Date(0))).toBe("1970-01-01T00:00:00.000Z");
        expect(redactValue(new Date(Number.NaN))).toBe("Invalid Date");
    });

    it("truncates very deep values", () => {
        let deep: Record<string, unknown> = { end: true };
        for (let i = 0; i < 10; i++) deep = { next: deep };
        expect(JSON.stringify(redactValue(deep))).toContain("[Truncated]");
    });
});

describe("Logger", () => {
    it("drops entries below the level and redacts what it keeps", () => {
        const memory = createMemorySink();
        const log = new Logger("Test", { level: "info", sinks: [memory.sink] });
        log.debug("hidden");
        log.info(`login with ${fakeDiscordToken}`, { token: "x" });
        const entries = memory.entries();
        expect(entries).toHaveLength(1);
        expect(entries[0]).toMatchObject({
            level: "info",
            scope: "Test",
            message: "login with [REDACTED]",
            data: [{ token: "[REDACTED]" }],
        });
    });

    it("children share level and sinks and extend the scope", () => {
        const memory = createMemorySink();
        const root = new Logger("Root", { sinks: [memory.sink] });
        const child = root.child("Plugins").child("Example");
        root.setLevel("warn");
        child.info("dropped");
        child.warn("kept");
        expect(memory.entries().map(e => [e.scope, e.message])).toEqual([["Root.Plugins.Example", "kept"]]);
        expect(child.level).toBe("warn");
    });

    it("keeps logging when a sink throws", () => {
        const memory = createMemorySink();
        const log = new Logger("Test", {
            sinks: [
                () => {
                    throw new Error("broken sink");
                },
                memory.sink,
            ],
        });
        expect(() => log.error("still delivered")).not.toThrow();
        expect(memory.entries()).toHaveLength(1);
    });

    it("addSink returns a remover", () => {
        const seen: LogEntry[] = [];
        const log = new Logger("Test", { sinks: [] });
        const remove = log.addSink(entry => seen.push(entry));
        log.info("one");
        remove();
        log.info("two");
        expect(seen.map(e => e.message)).toEqual(["one"]);
    });

    it("rejects unknown levels", () => {
        const log = new Logger("Test", { sinks: [] });
        expect(() => log.setLevel("verbose" as never)).toThrow(TypeError);
    });
});

describe("createMemorySink", () => {
    it("keeps only the newest entries", () => {
        const memory = createMemorySink(2);
        const log = new Logger("Test", { sinks: [memory.sink] });
        log.info("1");
        log.info("2");
        log.info("3");
        expect(memory.entries().map(e => e.message)).toEqual(["2", "3"]);
        memory.clear();
        expect(memory.entries()).toEqual([]);
    });

    it("rejects invalid capacities", () => {
        expect(() => createMemorySink(0)).toThrow(RangeError);
        expect(() => createMemorySink(1.5)).toThrow(RangeError);
    });
});
