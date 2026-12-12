// SPDX-License-Identifier: GPL-3.0-or-later
// Discord's stores and utilities that plugins use, found at run time. The store names and filters
// follow Vencord (https://github.com/Vendicated/Vencord, src/webpack/common @7d6d15f),
// Copyright (c) 2023 Vendicated and contributors, GPL-3.0-or-later.
// FRAGILE: every lookup depends on how Discord names or shapes the module. Reading one before
// Discord has loaded it throws a clear error (see lazyWebpack).

import { showToast } from "../core/toast";
import { filters, find, findByProps, findStore, lazyWebpack } from "../core/webpack";
import { copyToClipboard } from "./utils";

export interface DiscordUser {
    id: string;
    username: string;
    bot?: boolean;
}

export interface DiscordChannel {
    id: string;
    guild_id?: string | null;
    isPrivate(): boolean;
}

export interface DiscordMessage {
    id: string;
    channel_id: string;
    author: DiscordUser;
    content: string;
    flags: number;
    embeds: unknown[];
    messageSnapshots?: { message: { embeds: unknown[] } }[];
    nonce?: string | null;
}

const store = <T extends object>(name: string): T => lazyWebpack(() => findStore<T>(name), name);

export const UserStore = store<{ getCurrentUser(): DiscordUser; getUser(id: string): DiscordUser | undefined }>(
    "UserStore",
);
export const ChannelStore = store<{ getChannel(id: string): DiscordChannel | undefined }>("ChannelStore");
export const SelectedChannelStore = store<{ getChannelId(): string | undefined }>("SelectedChannelStore");
export const GuildMemberStore = store<{ getMember(guildId: string, userId: string): { roles: string[] } | null }>(
    "GuildMemberStore",
);
export const PermissionStore = store<{ getChannelPermissions(channel: { id: string }): bigint }>("PermissionStore");
export const MessageStore = store<{ getMessage(channelId: string, messageId: string): DiscordMessage | undefined }>(
    "MessageStore",
);
export const AuthenticationStore = store<{ getId(): string }>("AuthenticationStore");

export interface RestRequest {
    url: string;
    body?: unknown;
    query?: Record<string, unknown>;
}
type RestCall = (request: RestRequest) => Promise<{ body: unknown; status: number }>;
export interface RestApi {
    get: RestCall;
    post: RestCall;
    put: RestCall;
    patch: RestCall;
    del: RestCall;
}
/** Discord's HTTP client: requests go to Discord's own API with the session it already has. */
export const RestAPI: RestApi = lazyWebpack(() => find<RestApi>(filters.byProps("del", "put", "patch")), "RestAPI");

type EndpointMap = Record<string, string | ((...ids: string[]) => string)> & {
    MESSAGE(channelId: string, messageId: string): string;
};
export const Constants = {
    Endpoints: lazyWebpack(() => find<EndpointMap>(filters.byProps("USER", "ME", "MESSAGE")), "Endpoints"),
};

export const PermissionsBits: Record<string, bigint> = lazyWebpack(
    () =>
        find<Record<string, bigint>>(
            value => typeof (value as { ADMINISTRATOR?: unknown } | null)?.ADMINISTRATOR === "bigint",
        ),
    "PermissionsBits",
);

export const SnowflakeUtils = lazyWebpack(
    () =>
        findByProps<{ extractTimestamp(id: string): number; fromTimestamp(ms: number): string }>(
            "fromTimestamp",
            "extractTimestamp",
        ),
    "SnowflakeUtils",
);

/** A CSS module of Discord's: class names by key, for modules that have all of `names`. */
export function findCssClassesLazy<K extends string>(...names: K[]): Record<K, string> {
    return lazyWebpack(() => findByProps<Record<K, string>>(...names), `CSS classes ${names.join(", ")}`);
}

export const IS_MAC = typeof navigator !== "undefined" && /^Mac/.test(navigator.platform);

export async function copyWithToast(text: string, message = "Copied to clipboard."): Promise<void> {
    try {
        await copyToClipboard(text);
        showToast(message, { type: "success" });
    } catch {
        showToast("Could not copy to the clipboard.", { type: "failure" });
    }
}
