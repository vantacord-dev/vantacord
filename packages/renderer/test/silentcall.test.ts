// SPDX-License-Identifier: GPL-3.0-or-later
// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sent: unknown[] = [];
const channels: Record<string, { type: number }> = { "100": { type: 3 }, "200": { type: 1 } };
const fluxHandlers = new Map<string, (event: { channelId: string }) => void>();
const RestAPI = { post: (req: unknown) => (sent.push(req), Promise.resolve({ ok: true, status: 204 })) };

vi.mock("@api/Settings", () => ({
    definePluginSettings: (defs: Record<string, { default: unknown }>) => ({
        store: Object.fromEntries(Object.entries(defs).map(([key, def]) => [key, def.default])),
    }),
}));
vi.mock("@webpack/common", () => ({
    ChannelStore: { getChannel: (id: string) => channels[id] },
    ContextMenuApi: {},
    FluxDispatcher: {
        subscribe: (type: string, fn: (event: { channelId: string }) => void) => fluxHandlers.set(type, fn),
        unsubscribe: (type: string) => fluxHandlers.delete(type),
        dispatch: () => {},
    },
    Menu: {},
    RelationshipStore: {},
    RestAPI,
    SelectedChannelStore: {},
    UserStore: {},
    useState: () => [],
}));

const { default: plugin } = await import("../src/vencord/plugins/Silentcall");
const originalPost = RestAPI.post;

const join = (channelId: string) => fluxHandlers.get("VOICE_CHANNEL_SELECT")?.({ channelId });
const ring = (channelId: string, recipients?: string[]) =>
    RestAPI.post({ url: `/channels/${channelId}/call/ring`, body: recipients ? { recipients } : {} });

describe("SilentGroupCall", () => {
    beforeEach(() => {
        sent.length = 0;
        plugin.start?.();
    });
    afterEach(() => plugin.stop?.());

    it("silences the automatic ring when you start a group call, without sending anything", async () => {
        join("100");
        await expect(ring("100")).resolves.toMatchObject({ status: 204 });
        expect(sent).toEqual([]);
    });

    it("lets deliberate rings and out-of-scope calls through", async () => {
        join("100");
        await ring("100", ["friend"]); // "Ring" on a specific member
        await ring("100"); // a later manual ring: the join mark was used up
        join("200");
        await ring("200"); // 1-on-1 DMs ring by default
        await RestAPI.post({ url: "/channels/100/messages", body: {} });
        expect(sent).toHaveLength(4);
    });

    it("puts Discord's RestAPI.post back when stopped", () => {
        expect(RestAPI.post).not.toBe(originalPost);
        plugin.stop?.();
        expect(RestAPI.post).toBe(originalPost);
        plugin.start?.();
    });
});
