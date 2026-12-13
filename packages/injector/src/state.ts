// SPDX-License-Identifier: GPL-3.0-or-later

import { isLogLevel } from "@vantacord/shared";

import { readJsonFile, writeJsonAtomic } from "./fsutil";
import type { InjectorPaths } from "./paths";
import type { InjectorSettings, InstallRecord } from "./types";
import { DEFAULT_SETTINGS, MAX_EXCLUDED_PLUGINS, PLUGIN_NAME_PATTERN } from "./types";

interface StateFile {
    format: 1;
    installs: Record<string, InstallRecord>;
}

/** Install records, keyed by installation id. Written atomically after every successful operation. */
export class InstallState {
    readonly #file: string;
    #installs: Record<string, InstallRecord> = {};

    private constructor(file: string) {
        this.#file = file;
    }

    static async load(paths: InjectorPaths): Promise<InstallState> {
        const state = new InstallState(paths.stateFile);
        const raw = await readJsonFile<StateFile>(paths.stateFile);
        if (raw?.format === 1 && raw.installs && typeof raw.installs === "object") state.#installs = raw.installs;
        return state;
    }

    get(installId: string): InstallRecord | undefined {
        return this.#installs[installId];
    }

    all(): InstallRecord[] {
        return Object.values(this.#installs);
    }

    async set(record: InstallRecord): Promise<void> {
        this.#installs = { ...this.#installs, [record.installId]: record };
        await this.#save();
    }

    async remove(installId: string): Promise<void> {
        const { [installId]: _removed, ...rest } = this.#installs;
        this.#installs = rest;
        await this.#save();
    }

    async #save(): Promise<void> {
        const data: StateFile = { format: 1, installs: this.#installs };
        await writeJsonAtomic(this.#file, data);
    }
}

/** Coerces untrusted stored or IPC-supplied settings into a valid object, falling back to defaults per field. */
export function sanitizeSettings(input: unknown): InjectorSettings {
    const raw = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
    const strings = (value: unknown) =>
        Array.isArray(value)
            ? [...new Set(value.filter((v): v is string => typeof v === "string" && v.length > 0))]
            : [];
    return {
        closeDiscordAutomatically:
            typeof raw["closeDiscordAutomatically"] === "boolean"
                ? raw["closeDiscordAutomatically"]
                : DEFAULT_SETTINGS.closeDiscordAutomatically,
        restartDiscordAfter:
            typeof raw["restartDiscordAfter"] === "boolean"
                ? raw["restartDiscordAfter"]
                : DEFAULT_SETTINGS.restartDiscordAfter,
        logLevel: isLogLevel(raw["logLevel"]) ? raw["logLevel"] : DEFAULT_SETTINGS.logLevel,
        manualPaths: strings(raw["manualPaths"]),
        excludedPlugins: strings(raw["excludedPlugins"])
            .filter(n => PLUGIN_NAME_PATTERN.test(n))
            .slice(0, MAX_EXCLUDED_PLUGINS),
    };
}

export async function loadSettings(paths: InjectorPaths): Promise<InjectorSettings> {
    return sanitizeSettings(await readJsonFile(paths.settingsFile));
}

export async function saveSettings(paths: InjectorPaths, settings: InjectorSettings): Promise<InjectorSettings> {
    const clean = sanitizeSettings(settings);
    await writeJsonAtomic(paths.settingsFile, clean);
    return clean;
}
