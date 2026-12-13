// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, readFileSync, renameSync } from "node:fs";

import type { JsonObject, Logger } from "@vantacord/shared";

import { writeFileAtomicSync } from "./files";

function isPlainObject(value: unknown): value is JsonObject {
    return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

/**
 * The renderer's settings, one JSON object in <data>/settings/settings.json. It lives outside the
 * runtime folder, so updating or reinstalling Vantacord never touches it.
 */
export class SettingsStore {
    readonly #file: string;
    readonly #log: Logger;
    #cache: JsonObject | null = null;
    readonly #listeners = new Set<(settings: JsonObject) => void>();

    constructor(file: string, log: Logger) {
        this.#file = file;
        this.#log = log;
    }

    get(): JsonObject {
        if (this.#cache) return this.#cache;
        this.#cache = this.#read();
        return this.#cache;
    }

    set(settings: JsonObject): void {
        writeFileAtomicSync(this.#file, JSON.stringify(settings, null, 4) + "\n");
        this.#cache = settings;
        for (const listener of this.#listeners) {
            try {
                listener(settings);
            } catch (error) {
                this.#log.error("A settings listener failed", error);
            }
        }
    }

    /** Calls `listener` after each save. */
    onChange(listener: (settings: JsonObject) => void): void {
        this.#listeners.add(listener);
    }

    #read(): JsonObject {
        if (!existsSync(this.#file)) return {};
        let parsed: unknown;
        try {
            parsed = JSON.parse(readFileSync(this.#file, "utf8"));
        } catch (error) {
            parsed = error;
        }
        if (isPlainObject(parsed)) return parsed;
        // Keep the unreadable file for the user instead of overwriting it on the next save.
        const aside = `${this.#file}.corrupt-${new Date().toISOString().replace(/[:.]/g, "-")}`;
        try {
            renameSync(this.#file, aside);
            this.#log.error(`Settings file was not a JSON object; moved it to ${aside} and started with defaults`);
        } catch (error) {
            this.#log.error("Settings file was unreadable and could not be moved aside", error);
        }
        return {};
    }
}

/** Reads `core.<key>` as a boolean; anything else is false. */
export function coreFlag(settings: JsonObject, key: string): boolean {
    const core = settings["core"];
    return isPlainObject(core) && core[key] === true;
}
