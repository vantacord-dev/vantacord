// SPDX-License-Identifier: GPL-3.0-or-later

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { writeZip } from "../../injector/src/zip";
import {
    type DeleteFn,
    emptyProgress,
    outcomeOf,
    pickChannels,
    purge,
    readDataPackage,
} from "../src/vencord/plugins/dmPurger/logic";

const dir = mkdtempSync(join(tmpdir(), "vantacord-dmpurger-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let zips = 0;
function zipOf(files: Record<string, unknown>): Blob {
    const inputs = Object.entries(files).map(([name, value], i) => {
        const file = join(dir, `${zips}-${i}.json`);
        writeFileSync(file, JSON.stringify(value));
        return { name, file };
    });
    const target = join(dir, `${zips++}.zip`);
    writeZip(target, inputs);
    return new Blob([readFileSync(target)]);
}

const ME = "182736451092837465"; // no repeats, so its user.json is too short to deflate and is stored as is
const FRIEND = "100000000000000002";
const DM = "300000000000000001";
const GROUP = "300000000000000002";
const SERVER = "300000000000000003";
const messages = (count: number, first: bigint) =>
    Array.from({ length: count }, (_, i) => ({
        ID: String(first + BigInt(i)),
        Timestamp: "",
        Contents: "hi",
        Attachments: "",
    }));

describe("dmPurger data package", () => {
    const pkgZip = zipOf({
        "Account/user.json": { id: ME },
        "Messages/index.json": { [DM]: "Direct Message with friend" },
        [`Messages/c${DM}/channel.json`]: { id: DM, type: "DM", recipients: [ME, FRIEND] },
        // Long enough to be stored deflated.
        [`Messages/c${DM}/messages.json`]: [...messages(300, 200000000000000000n), { ID: "../../guilds/1" }],
        [`Messages/c${GROUP}/channel.json`]: { id: GROUP, type: 3, recipients: [ME, FRIEND] },
        [`Messages/c${GROUP}/messages.json`]: messages(2, 210000000000000000n),
        [`Messages/c${SERVER}/channel.json`]: { id: SERVER, type: "GUILD_TEXT" },
        [`Messages/c${SERVER}/messages.json`]: messages(5, 220000000000000000n),
    });

    it("reads DMs and group DMs, leaves out server channels and IDs that are not snowflakes", async () => {
        const pkg = await readDataPackage(pkgZip);
        expect(pkg.userId).toBe(ME);
        expect(pkg.channels.map(c => [c.id, c.kind, c.name, c.messageIds.length])).toEqual([
            [DM, "dm", "Direct Message with friend", 300],
            [GROUP, "group", undefined, 2],
        ]);
        expect(pkg.channels[0]?.messageIds[299]).toBe("200000000000000299");
    });

    it("picks DMs, group DMs only when asked, and leaves kept channels and DM partners alone", async () => {
        const pkg = await readDataPackage(pkgZip);
        const ids = (includeGroups: boolean, keep: string) => pickChannels(pkg, { includeGroups, keep }).map(c => c.id);
        expect(ids(false, "")).toEqual([DM]);
        expect(ids(true, "")).toEqual([DM, GROUP]);
        expect(ids(true, ` ${FRIEND} `)).toEqual([GROUP]);
        expect(ids(true, `${DM},${GROUP}`)).toEqual([]);
        expect(ids(false, ME)).toEqual([DM]); // your own ID keeps nothing
    });

    it("refuses files that are not a data package", async () => {
        await expect(readDataPackage(new Blob(["not a zip"]))).rejects.toThrow("not a zip");
        await expect(readDataPackage(zipOf({ "Account/user.json": { id: ME } }))).rejects.toThrow("No messages found");
    });
});

describe("dmPurger deletion", () => {
    it("sorts Discord's errors", () => {
        expect(outcomeOf(404, 10008)).toBe("gone");
        expect(outcomeOf(404, 10003)).toBe("noAccess");
        expect(outcomeOf(403, 50001)).toBe("noAccess");
        expect(outcomeOf(400, 50021)).toBe("skipped");
        expect(outcomeOf(403, 50013)).toBe("skipped");
        expect(outcomeOf(500, undefined)).toBe("failed");
        expect(outcomeOf(undefined, undefined)).toBe("failed");
    });

    function harness(answers: Record<string, (ReturnType<DeleteFn> extends Promise<infer R> ? R : never)[]>) {
        const calls: string[] = [];
        const waits: number[] = [];
        const del: DeleteFn = async (channelId, messageId) => {
            const key = `${channelId}/${messageId}`;
            calls.push(key);
            return answers[key]?.shift() ?? "deleted";
        };
        const hooks = {
            keepGoing: () => true,
            wait: async (ms: number) => void waits.push(ms),
            delay: () => 500,
            onStep() {},
        };
        return { calls, waits, del, hooks };
    }

    it("deletes in order, waits when asked, and skips a channel it cannot reach", async () => {
        const items = ["a/1", "a/2", "b/1", "b/2", "b/3", "c/1", "c/2"];
        const { calls, waits, del, hooks } = harness({
            "a/2": [1250, "deleted"],
            "b/1": ["noAccess"],
            "c/1": ["gone"],
        });
        const progress = emptyProgress();
        expect(await purge(items, progress, del, hooks)).toBe("done");
        expect(calls).toEqual(["a/1", "a/2", "a/2", "b/1", "c/1", "c/2"]);
        expect(waits).toEqual([500, 1250, 500, 500, 500]);
        expect(progress).toEqual({ index: 7, deleted: 3, gone: 1, skipped: 3, failed: 0 });
    });

    it("stops after ten failures in a row, and when told to", async () => {
        const items = Array.from({ length: 20 }, (_, i) => `a/${i}`);
        const failing = harness(Object.fromEntries(items.map(item => [item, ["failed" as const]])));
        const progress = emptyProgress();
        expect(await purge(items, progress, failing.del, failing.hooks)).toBe("failing");
        expect(progress).toMatchObject({ index: 10, failed: 10 });

        const stopping = harness({});
        let left = 3;
        expect(await purge(items, progress, stopping.del, { ...stopping.hooks, keepGoing: () => left-- > 0 })).toBe(
            "stopped",
        );
        expect(stopping.calls).toEqual(["a/10", "a/11", "a/12"]);
    });
});
