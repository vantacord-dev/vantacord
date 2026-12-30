// SPDX-License-Identifier: GPL-3.0-or-later

// Turns a Vencord plugin definition into a Vantacord one, in place (patches refer to the plugin
// object as $self, so it must stay the same object). What Vencord's plugin manager does on start and
// stop (commands, chat bar and popover buttons, message accessories and decorations, member list
// decorators, managed styles, badges, flux `this`) is done here; the rules follow Vencord's
// src/api/PluginManager.ts (GPL-3.0-or-later, Copyright (c) 2022 Vendicated and contributors).

import { addChatBarButton, removeChatBarButton } from "@api/ChatButtons";
import {
    addChannelToolbarButton,
    addHeaderBarButton,
    removeChannelToolbarButton,
    removeHeaderBarButton,
} from "@api/HeaderBar";
import { addUserAreaButton, removeUserAreaButton } from "@api/UserArea";
import { registerCommand, unregisterCommand } from "@api/Commands";
import { addMemberListDecorator, removeMemberListDecorator } from "@api/MemberListDecorators";
import { addMessageAccessory, removeMessageAccessory } from "@api/MessageAccessories";
import { addMessageDecoration, removeMessageDecoration } from "@api/MessageDecorations";
import { addMessagePopoverButton, removeMessagePopoverButton } from "@api/MessagePopover";
import { addProfileBadge, removeProfileBadge } from "@api/Badges";
import { definePluginSettings, definitions } from "@api/Settings";
import { disableStyle, enableStyle } from "@api/Styles";
import type { Patch, PatchReplacement, PluginDef, PluginSettingDef as PluginOptionsItem } from "@utils/types";
import { OptionType } from "@utils/types";
import { onceReady } from "@webpack";

import type { PatchDefinition, PluginDefinition, SettingDefinition, SettingsSchema } from "../api/types";
import { logger } from "../core/logger";
import { canonicalizeMatch } from "../core/patcher/source";
import { activePlugins } from "../core/plugins";
import { activeSettings } from "../core/settings";
import { React } from "../core/ui/react";

const log = logger.child("Vencord");

type VencordPlugin = PluginDef & Record<string, any>;

/** API plugins a Vencord plugin needs for the features it uses (as Vencord's plugin manager decides). */
function neededApis(p: VencordPlugin): string[] {
    const apis: string[] = [];
    if (p.commands?.length) apis.push("CommandsAPI");
    if (p.onBeforeMessageEdit || p.onBeforeMessageSend || p.onMessageClick) apis.push("MessageEventsAPI");
    if (p.chatBarButton) apis.push("ChatInputButtonAPI");
    if (p.headerBarButton) apis.push("HeaderBarAPI");
    if (p.userAreaButton) apis.push("UserAreaAPI");
    if (p.renderMemberListDecorator) apis.push("MemberListDecoratorsAPI");
    if (p.renderMessageAccessory) apis.push("MessageAccessoriesAPI");
    if (p.renderMessageDecoration) apis.push("MessageDecorationsAPI");
    if (p.messagePopoverButton) apis.push("MessagePopoverAPI");
    if (p.userProfileBadge) apis.push("BadgeAPI");
    if (p.contextMenus) apis.push("ContextMenuAPI");
    return apis;
}

/**
 * A Vencord `group` patch: every replacement must apply, or none does, since a half-applied group
 * leaves inconsistent code. Applied as one replacement over the whole module.
 */
export function applyGroup(code: string, replacements: readonly PatchReplacement[]): string {
    let next = code;
    for (const r of replacements) {
        const match = canonicalizeMatch(r.match);
        if (match instanceof RegExp) match.lastIndex = 0;
        const out = next.replace(match, r.replace as never);
        if (out === next) return code;
        next = out;
    }
    return next;
}

const WHOLE_MODULE = /^[\s\S]*$/;

/** Vencord patches may hold several replacements and a patch-wide predicate; Vantacord's hold one each. */
function flattenPatches(p: VencordPlugin): PatchDefinition[] {
    const out: PatchDefinition[] = [];
    for (const patch of (p.patches ?? []) as Patch[]) {
        const replacements: PatchReplacement[] = Array.isArray(patch.replacement)
            ? patch.replacement
            : [patch.replacement];
        if (patch.group && replacements.length > 1) {
            const predicates = [patch.predicate, ...replacements.map(r => r.predicate)].filter(
                Boolean,
            ) as (() => boolean)[];
            out.push({
                find: patch.find,
                replacement: {
                    match: WHOLE_MODULE,
                    replace: ((code: string) => applyGroup(code, replacements)) as never,
                    ...(predicates.length ? { predicate: () => predicates.every(f => f()) } : {}),
                    ...(patch.all ? { all: true } : {}),
                    ...(patch.noWarn || replacements.some(r => r.noWarn) ? { noWarn: true } : {}),
                },
            });
            continue;
        }
        for (const r of replacements) {
            const predicates = [patch.predicate, r.predicate].filter(Boolean) as (() => boolean)[];
            out.push({
                find: patch.find,
                replacement: {
                    match: r.match,
                    replace: r.replace as never,
                    ...(predicates.length ? { predicate: () => predicates.every(f => f()) } : {}),
                    ...(patch.all ? { all: true } : {}),
                    ...(patch.noWarn || r.noWarn ? { noWarn: true } : {}),
                },
            });
        }
    }
    return out;
}

/** The step between slider markers, for Vantacord's [min, max, step] range. */
function sliderRange(markers: number[] | undefined, stick: boolean | undefined): [number, number, number] | undefined {
    if (!markers?.length) return undefined;
    const sorted = [...markers].sort((a, b) => a - b);
    const min = sorted[0] as number;
    const max = sorted[sorted.length - 1] as number;
    if (max <= min) return undefined;
    const gaps = sorted
        .slice(1)
        .map((m, i) => m - (sorted[i] as number))
        .filter(g => g > 0);
    const step = stick ? Math.min(...gaps) : (max - min) / 100;
    return [min, max, step];
}

/** Vencord's option definitions as a schema Vantacord's settings page can show. CUSTOM and hidden options hold data, not controls, and are left out. */
function toSchema(name: string, def: Record<string, PluginOptionsItem>): SettingsSchema {
    const schema: SettingsSchema = {};
    for (const [key, raw] of Object.entries(def)) {
        const option = raw as PluginOptionsItem & Record<string, any>;
        if (option.hidden || option.type === OptionType.CUSTOM || option.type === OptionType.BIGINT) continue;
        const out: Record<string, unknown> = { type: option.type, description: option.description ?? "" };
        if (option.placeholder) out["placeholder"] = option.placeholder;
        if ("default" in option && option.default !== undefined) out["default"] = option.default;
        if (option.type === OptionType.SELECT)
            // Vencord allows a getter built from Discord's modules, which exist only after start-up: read
            // it when needed, with a placeholder until it can be built.
            Object.defineProperty(out, "options", {
                enumerable: true,
                get: () => {
                    try {
                        return option.options;
                    } catch {
                        return [{ label: "Loading…", value: "", default: true }];
                    }
                },
            });
        if (option.type === OptionType.SLIDER) {
            const range = sliderRange(option.markers, option.stickToMarkers);
            if (!range) continue;
            out["range"] = range;
        }
        if (option.type === OptionType.COMPONENT) {
            const Component = option.component;
            // Vencord gives component options a way to store a value directly.
            out["component"] = () =>
                React.createElement(Component, {
                    setValue: (value: unknown) => {
                        activeSettings().pluginData(name)[key] = value as never;
                        activeSettings().markPluginChanged(name);
                    },
                    option,
                    // Vencord's plugin settings are a modal; Vantacord's are a page with its own back button.
                    closePluginSettings: () => {},
                });
        }
        schema[key] = out as unknown as SettingDefinition;
    }
    return schema;
}

/** Calls each option's onChange when its value changes, whoever changed it (the plugin or the settings page). */
function watchOnChange(name: string, def: Record<string, PluginOptionsItem>): () => void {
    const watched = Object.entries(def).filter(([, o]) => typeof (o as { onChange?: unknown }).onChange === "function");
    if (!watched.length) return () => {};
    const store = activeSettings();
    const read = () => watched.map(([key]) => JSON.stringify(store.pluginData(name)[key] ?? null));
    let last = read();
    return store.subscribe(`plugins.${name}`, () => {
        const now = read();
        watched.forEach(([key, option], i) => {
            if (now[i] === last[i]) return;
            try {
                (option as { onChange(v: unknown): void }).onChange(store.pluginData(name)[key]);
            } catch (error) {
                log.error(`onChange of ${name}.${key} threw`, error);
            }
        });
        last = now;
    });
}

/**
 * Hosts outside Discord that ported plugins contact (Vencord plugins do not declare them), found by
 * reading their code. Translate's DeepL and Kagi requests go through its main-process helpers. The hosts that
 * plugins contact from the page itself are in @vantacord/shared's PLUGIN_PAGE_SOURCES, for Discord's policy.
 */
const PLUGIN_HOSTS: Record<string, string[]> = {
    Translate: ["translate-pa.googleapis.com", "api-free.deepl.com", "api.deepl.com", "translate.kagi.com"],
    SpotifyControls: ["api.spotify.com"],
    // AIAssistant: the default servers of its two providers; the server is configurable in its settings.
    AIAssistant: ["api.anthropic.com", "api.openai.com"],
    // Decor and ReviewDB: their public servers by default; both are configurable in their settings.
    Decor: ["decor.fieryflames.dev", "ugc.decor.fieryflames.dev"],
    ReviewDB: ["manti.vendicated.dev"],
    MoreCommands: ["api.thecatapi.com", "api.thedogapi.com", "www.reddit.com", "nekos.best"],
    petpet: ["raw.githubusercontent.com"],
    // ClearURLs: its rule list; ReactErrorDecoder: React's error codes for Discord's React version.
    ClearURLs: ["raw.githubusercontent.com"],
    ReactErrorDecoder: ["raw.githubusercontent.com"],
    // DeArrow: the video ID of each YouTube embed goes to DeArrow's servers. USRBG: one list of all banners.
    Dearrow: ["sponsor.ajay.app", "dearrow-thumb.ajay.app"],
    USRBG: ["usrbg.is-hardly.online"],
    // Only with the user's own API key set (none is built in); otherwise Discord's own GIF search. Both requests go
    // through main-process helpers, since Discord's CSP blocks the page from these hosts.
    GifProviderSwitcher: ["api.tenor.com", "api.giphy.com"],
    // Theme and grammar files (data; the highlighter's code is bundled), through its main-process helper.
    ShikiCodeblocks: ["cdn.jsdelivr.net", "raw.githubusercontent.com"],
    // Uploads through its main-process helper, which allows only these hosts, or HTTPS to a custom uploader you set.
    BigFileUpload: ["gofile.io", "catbox.moe", "litterbox.catbox.moe"],
    // Its lock-screen animations, shown only while locked or in its settings.
    PasscodeLock: ["i.imgur.com"],
    // Both through fixed-host main-process helpers.
    ScamLinkDetector: ["raw.githubusercontent.com"],
    WordBomb: ["raw.githubusercontent.com", "fr.wikipedia.org", "api.groq.com"],
    VoiceServerInfo: ["free.freeipapi.com"],
    Animalese: ["raw.githubusercontent.com"],
    CursorBuddy: ["raw.githubusercontent.com"],
    FavoriteAnything: ["placeholder.nin0.dev"],
    FontLoader: ["fonts.google.com", "fonts.googleapis.com", "fonts.gstatic.com"],
    FriendshipRanks: ["equicord.org"],
    // Fonts, and the GIF you pick, through its main-process helper.
    GifMaker: [
        "fonts.google.com",
        "fonts.googleapis.com",
        "fonts.gstatic.com",
        "media.tenor.com",
        "media.giphy.com",
        "static.klipy.com",
    ],
    // The GitHub account linked on each profile you open.
    GitHubRepos: ["api.github.com", "avatars.githubusercontent.com", "cdn.jsdelivr.net"],
    // Every message in the channels where it is on.
    MessageTranslate: ["translate.googleapis.com"],
    MusicRichPresence: ["ws.audioscrobbler.com", "api.listenbrainz.org", "musicbrainz.org", "coverartarchive.org"],
    Quoter: ["fonts.googleapis.com", "fonts.gstatic.com"],
    SekaiStickers: ["raw.githubusercontent.com", "st.ayaka.one"],
    ShowBadgesInChat: ["equicord.org", "badge.equicord.org"],
    // The song link you look up, through its main-process helper.
    SongLink: ["api.song.link"],
    StickerBlocker: ["equicord.org"],
    TidalEmbeds: ["embed.tidal.com"],
    // One list of every shared time zone; your own only after you sign in there and set it.
    Timezones: ["timezone.creations.works"],
    TranslatePlus: ["translate.googleapis.com", "raw.githubusercontent.com", "aiapi.serversmp.xyz"],
    // The messages you ask about, to the server in its settings, with your own API key.
    TriviaAI: ["openrouter.ai"],
    UserPFP: ["userpfp.github.io", "raw.githubusercontent.com"],
    WaitForSlot: ["raw.githubusercontent.com"],
};

let connected = false;
void onceReady.then(() => (connected = true));

export function fromVencord(plugin: PluginDef): PluginDefinition {
    const p = plugin as VencordPlugin;
    const name = p.name;
    if (PLUGIN_HOSTS[name]) (p as { hosts?: string[] }).hosts ??= PLUGIN_HOSTS[name];
    p.authors = (p.authors ?? []).map((a: unknown) =>
        typeof a === "string" ? a : (a as { name: string }).name,
    ) as never;
    p.dependencies = [...new Set([...(p.dependencies ?? []), ...neededApis(p)])];
    p.required ??= false;
    p.description ||= name;

    // Old-style plugins list options directly; Vencord turns those into settings the same way.
    if (!p.settings && p.options) p.settings = definePluginSettings(p.options);
    const defined = p.settings as ReturnType<typeof definePluginSettings> | undefined;
    if (defined) {
        defined.pluginName = name;
        definitions.set(name, defined.def);
        // Vantacord's settings page reads the schema's own keys; the plugin keeps reaching its values
        // through settings.store and the rest, kept as non-enumerable members of the same object.
        const schema = toSchema(name, defined.def);
        for (const member of ["store", "plain", "use", "def", "pluginName", "withPrivateSettings"])
            Object.defineProperty(schema, member, { get: () => (defined as any)[member], enumerable: false });
        p.settings = schema as never;
    }

    p.patches = flattenPatches(p) as never;

    if (p.flux) {
        // Vencord calls flux handlers with the plugin as `this`.
        for (const [event, handler] of Object.entries(p.flux as Record<string, (...a: unknown[]) => unknown>))
            p.flux[event] = (...args: unknown[]) => {
                const result = handler.apply(p, args);
                if (result instanceof Promise) result.catch(e => log.error(`${name}: ${event} handler failed`, e));
            };
    }

    const start = p.start as (() => void) | undefined;
    const stop = p.stop as (() => void) | undefined;
    let unwatch = () => {};
    // Vencord starts plugins with the default startAt (WebpackReady) once Discord has connected
    // (CONNECTION_OPEN), so their start() may expect the current user. Waiting for that here would hold up
    // every plugin after it, and all of them on the login screen, so it happens in the background; a stop
    // before then cancels it, and an error marks the plugin failed in the plugin list. Once Discord
    // has connected, plugins start right away as usual.
    const waitsForConnection = (p.startAt ?? "WebpackReady") === "WebpackReady";
    let ticket = 0;
    p.start = async function (this: VencordPlugin) {
        if (!waitsForConnection || connected) return startNow();
        const mine = ++ticket;
        void onceReady
            .then(() => (mine === ticket ? startNow() : undefined))
            .catch(error => activePlugins()?.reportFailure(name, error) ?? log.error(`${name}: start() threw`, error));
    };
    // Async, so a failing async start() fails the plugin instead of becoming an unhandled rejection;
    // its features are only registered once start() has finished.
    async function startNow() {
        await start?.call(p);
        for (const command of p.commands ?? []) registerCommand(command, name);
        if (p.managedStyle) enableStyle(p.managedStyle);
        if (p.userProfileBadge) addProfileBadge(p.userProfileBadge);
        if (p.chatBarButton) addChatBarButton(name, p.chatBarButton.render, p.chatBarButton.icon);
        // Equicord's headerBarButton; some plugins give only an icon and add their buttons themselves.
        if (p.headerBarButton?.render)
            (p.headerBarButton.location === "channeltoolbar" ? addChannelToolbarButton : addHeaderBarButton)(
                name,
                p.headerBarButton.render,
                p.headerBarButton.priority,
            );
        if (p.userAreaButton) addUserAreaButton(name, p.userAreaButton.render, p.userAreaButton.priority);
        if (p.renderMemberListDecorator) addMemberListDecorator(name, p.renderMemberListDecorator);
        if (p.renderMessageDecoration) addMessageDecoration(name, p.renderMessageDecoration);
        if (p.renderMessageAccessory) addMessageAccessory(name, p.renderMessageAccessory);
        if (p.messagePopoverButton)
            addMessagePopoverButton(name, p.messagePopoverButton.render, p.messagePopoverButton.icon);
        if (defined) unwatch = watchOnChange(name, defined.def);
        p.started = true;
    }
    p.stop = function (this: VencordPlugin) {
        ticket++;
        try {
            if (p.started || !waitsForConnection) stop?.call(p);
        } finally {
            unwatch();
            for (const command of p.commands ?? []) unregisterCommand(command.name);
            if (p.managedStyle) disableStyle(p.managedStyle);
            if (p.userProfileBadge) removeProfileBadge(p.userProfileBadge);
            if (p.chatBarButton) removeChatBarButton(name);
            if (p.headerBarButton?.render)
                (p.headerBarButton.location === "channeltoolbar" ? removeChannelToolbarButton : removeHeaderBarButton)(
                    name,
                );
            if (p.userAreaButton) removeUserAreaButton(name);
            if (p.renderMemberListDecorator) removeMemberListDecorator(name);
            if (p.renderMessageDecoration) removeMessageDecoration(name);
            if (p.renderMessageAccessory) removeMessageAccessory(name);
            if (p.messagePopoverButton) removeMessagePopoverButton(name);
            p.started = false;
        }
    };
    return p as unknown as PluginDefinition;
}
