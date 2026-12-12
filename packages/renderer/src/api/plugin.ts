// SPDX-License-Identifier: GPL-3.0-or-later

import type { PluginDefinition, SettingsOf, SettingsSchema } from "./types";
import { activeSettings } from "../core/settings";
import { Common } from "../core/webpack/common";

/**
 * Plugin authoring entry point. Preserves the schema for inference. Extra members (helpers that
 * patched Discord code calls through `$self`) are allowed and keep their types.
 */
export function definePlugin<S extends SettingsSchema, E extends object = object>(
    definition: PluginDefinition<S> & E & ThisType<PluginDefinition<S> & E>,
): PluginDefinition<S> & E {
    return definition;
}

/** Declares a settings schema; keeps its exact type so values are inferred. */
export function definePluginSettings<const S extends SettingsSchema>(schema: S): S {
    return schema;
}

/** A SLIDER range, checked: [min, max, step]. */
export function makeRange(min: number, max: number, step = 1): [number, number, number] {
    if (!Number.isFinite(min) || !Number.isFinite(max) || !(min < max))
        throw new RangeError("makeRange needs min < max");
    if (!(step > 0) || step > max - min) throw new RangeError("makeRange needs 0 < step <= max - min");
    return [min, max, step];
}

/** A plugin's settings as a live object: read the current values, assign to change and save them. */
export function getSettings<S extends SettingsSchema>(definition: PluginDefinition<S>): SettingsOf<S> {
    return activeSettings().pluginSettings(definition.name, definition.settings ?? ({} as S));
}

/**
 * Reads the plugin's own settings, typed from its schema. A React hook: the component re-renders
 * when any of the plugin's settings change.
 */
export function useSettings<S extends SettingsSchema>(definition: PluginDefinition<S>): SettingsOf<S> {
    const React = Common.React;
    if (!React) throw new Error("useSettings needs Discord's React, which has not loaded");
    const store = activeSettings();
    React.useSyncExternalStore(
        listener => store.subscribe(`plugins.${definition.name}`, listener),
        () => store.version,
    );
    return getSettings(definition);
}
