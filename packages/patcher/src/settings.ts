// SPDX-License-Identifier: GPL-3.0-or-later

import {
    copyFileSync,
    existsSync,
    mkdirSync,
    readdirSync,
    readFileSync,
    renameSync,
    statSync,
    unlinkSync,
} from "node:fs";
import { join } from "node:path";

import type { JsonObject, Logger, SettingsBackup } from "@vantacord/shared";

import { writeFileAtomicSync } from "./files";

function isPlainObject(value: unknown): value is JsonObject {
    return !!value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;
}

/** Backups kept, and how often a save makes one (the file as it was before that save). */
export const BACKUP_KEEP = 10;
export const BACKUP_EVERY_MS = 60 * 60 * 1000;
const BACKUP_NAME = /^settings-(\d{13})\.json$/;

/**
 * The renderer's settings, one JSON object in <data>/settings/settings.json. It lives outside the
 * runtime folder, so updating or reinstalling Vantacord never touches it.
 */
export class SettingsStore {
    readonly #file: string;
    readonly #log: Logger;
    #cache: JsonObject | null = null;
    readonly #listeners = new Set<(settings: JsonObject) => void>();

    readonly #backupsDir: string | undefined;
    readonly #now: () => number;

    constructor(file: string, log: Logger, backupsDir?: string, now = Date.now) {
        this.#file = file;
        this.#log = log;
        this.#backupsDir = backupsDir;
        this.#now = now;
    }

    get(): JsonObject {
        if (this.#cache) return this.#cache;
        this.#cache = this.#read();
        return this.#cache;
    }

    set(settings: JsonObject): void {
        this.#backUp(false);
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

    /** Saved copies, newest first. */
    backups(): SettingsBackup[] {
        if (!this.#backupsDir || !existsSync(this.#backupsDir)) return [];
        const out: SettingsBackup[] = [];
        for (const name of readdirSync(this.#backupsDir)) {
            const time = BACKUP_NAME.exec(name)?.[1];
            if (!time) continue;
            try {
                out.push({ name, time: Number(time), bytes: statSync(join(this.#backupsDir, name)).size });
            } catch {
                // Removed meanwhile.
            }
        }
        return out.sort((a, b) => b.time - a.time);
    }

    /** Puts a backup back (backing up the current settings first) and returns it. */
    restore(name: string): JsonObject {
        if (!this.#backupsDir || !BACKUP_NAME.test(name)) throw new Error("Not a settings backup");
        const parsed: unknown = JSON.parse(readFileSync(join(this.#backupsDir, name), "utf8"));
        if (!isPlainObject(parsed)) throw new Error("That backup is not a settings object");
        this.#backUp(true);
        this.set(parsed);
        return parsed;
    }

    #backUp(force: boolean): void {
        const dir = this.#backupsDir;
        if (!dir || !existsSync(this.#file)) return;
        try {
            const now = this.#now();
            const newest = this.backups()[0];
            if (!force && newest && now - newest.time < BACKUP_EVERY_MS) return;
            mkdirSync(dir, { recursive: true });
            copyFileSync(this.#file, join(dir, `settings-${String(Math.max(now, (newest?.time ?? 0) + 1))}.json`));
            for (const old of this.backups().slice(BACKUP_KEEP)) unlinkSync(join(dir, old.name));
        } catch (error) {
            // A failed backup must not stop the save.
            this.#log.warn("Could not back up the settings", error);
        }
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
