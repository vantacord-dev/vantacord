// SPDX-License-Identifier: GPL-3.0-or-later

// The plugin author's types. They follow the specification's public API (section 8); additions are
// marked. Setting values and patch helpers are inferred from each plugin's own definitions.

import type { ComponentType, ReactElement } from "react";

import type { MessageClickListener, MessageEditListener, MessageSendListener } from "../core/messageEvents";

export enum OptionType {
    STRING,
    NUMBER,
    BIGINT,
    BOOLEAN,
    SELECT,
    SLIDER,
    COMPONENT,
    CUSTOM,
}

export type SettingValue = string | number | bigint | boolean;

export interface SelectOption<T extends string | number = string> {
    label: string;
    value: T;
    default?: boolean;
}

export interface SettingDefinition<T extends SettingValue = SettingValue> {
    type: OptionType;
    description: string;
    placeholder?: string;
    default?: T;
    /** SELECT only. Values must match T. */
    options?: readonly SelectOption<Extract<T, string | number>>[];
    /** [min, max, step] — SLIDER only. */
    range?: readonly [number, number, number];
    /** Component factory — COMPONENT only. */
    component?: ComponentType;
    // Method syntax on purpose: a CUSTOM option's own value type must fit the SettingValue schema.
    /** Raw string -> typed value. CUSTOM only. */
    toValue?(raw: string): T;
    /** Typed value -> raw string. CUSTOM only. */
    fromValue?(value: T): string;
}

export type SettingsSchema = Record<string, SettingDefinition<SettingValue>>;

/** Resolves a schema to the runtime shape of its values. */
export type SettingsOf<S extends SettingsSchema> = {
    -readonly [K in keyof S]: ValueOf<S[K]>;
};

/**
 * A setting's value type, from its option type rather than its default: `default: true` must still
 * allow `false`. SELECT values are the union of its option values; CUSTOM is what toValue returns.
 */
export type ValueOf<D> = D extends { type: OptionType.BOOLEAN }
    ? boolean
    : D extends { type: OptionType.STRING }
      ? string
      : D extends { type: OptionType.NUMBER | OptionType.SLIDER }
        ? number
        : D extends { type: OptionType.BIGINT }
          ? bigint
          : D extends { type: OptionType.SELECT; options?: readonly (infer O)[] }
            ? O extends { value: infer V }
                ? V
                : never
            : D extends { type: OptionType.CUSTOM; toValue?(raw: string): infer T }
              ? T
              : undefined;

export type PatchFn<TThis = unknown, TArgs extends unknown[] = unknown[]> = (this: TThis, ...args: TArgs) => unknown;

/** A String.replace callback: the whole match, then each capture group. */
export type ReplaceFn = (match: string, ...groups: string[]) => string;

export interface PatchReplacement<TThis = unknown, TArgs extends unknown[] = unknown[]> {
    /** Text or pattern in the module's source. In a RegExp, `\i` matches any identifier. */
    match: string | RegExp;
    /**
     * The replacement, as for String.prototype.replace (`$&`, `$1`, ...). `$self` is replaced with
     * a reference to the plugin object, so patched Discord code can call the plugin's methods.
     */
    replace: string | ReplaceFn | PatchFn<TThis, TArgs>;
    /**
     * With a global `match`: what to put at a place where `replace` would break the module (it is
     * then retried place by place), instead of leaving that place unpatched.
     */
    fallback?: string | ReplaceFn;
    /** Evaluated once at start-up; when it returns false the replacement is skipped. */
    predicate?: () => boolean;
    /** Apply in every module that contains `find`, not only the first. */
    all?: boolean;
    /** Expected to miss sometimes: no warning when it changes nothing or its module is not found. */
    noWarn?: boolean;
}

export interface PatchDefinition<TThis = unknown, TArgs extends unknown[] = unknown[]> {
    /**
     * Text that identifies the target module: a string that occurs in the source of that webpack
     * module (see ASSUMPTIONS.md for why this is a source search, not a property path), or a regular
     * expression that matches it.
     */
    find: string | RegExp;
    replacement: PatchReplacement<TThis, TArgs>;
}

/** Called with a context menu's children (mutable) and the arguments Discord rendered it with. */
export type ContextMenuPatchCallback = (children: (ReactElement | null)[], ...args: unknown[]) => void;

export interface PluginDefinition<S extends SettingsSchema = SettingsSchema> {
    name: string;
    description: string;
    authors: string[];
    dependencies: string[];
    required: boolean;
    settings?: S;
    /** Hosts outside Discord that the plugin contacts, shown on its card. Required for any plugin that does. */
    hosts?: string[];
    /** Words for what it is about, shown on its card and matched by search. */
    tags?: string[];
    /** Slash commands it adds, shown on its card (Vencord's command objects; only the name is read here). */
    commands?: { name: string }[];
    patches?: PatchDefinition[];
    flux?: Record<string, (...args: unknown[]) => void>;
    /** Addition: context-menu patches by navId, added on start and removed on stop. */
    contextMenus?: Record<string, ContextMenuPatchCallback>;
    /** Addition: whether a new user has this plugin on. Default false; required plugins are always on. */
    enabledByDefault?: boolean;
    /** Addition: runs before a message is sent; may change it, or return `{ cancel: true }`. Needs MessageEventsAPI. */
    onBeforeMessageSend?: MessageSendListener;
    /** Addition: runs before an edited message is saved; like onBeforeMessageSend. Needs MessageEventsAPI. */
    onBeforeMessageEdit?: MessageEditListener;
    /** Addition: runs when a message is clicked. Needs MessageEventsAPI. */
    onMessageClick?: MessageClickListener;
    start(): void | Promise<void>;
    stop(): void | Promise<void>;
}
