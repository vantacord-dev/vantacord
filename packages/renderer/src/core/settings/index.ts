// SPDX-License-Identifier: GPL-3.0-or-later

// Settings: one JSON document, persisted by a backend (the desktop bridge, or memory when there is
// none). Plugin values are read through their schema: a stored value that does not fit the schema
// is ignored in favor of the default, so a renamed or retyped option never breaks a plugin.
//
// Stored shape (version 1):
//   { "version": 1, "core": { ... }, "plugins": { "<Name>": { "enabled": bool, "<key>": value } } }

import type { JsonObject, JsonValue } from "@vantacord/shared";

import type { SettingDefinition, SettingsOf, SettingsSchema, SettingValue } from "../../api/types";
import { OptionType } from "../../api/types";
import { logger } from "../logger";

const log = logger.child("Settings");

export const SETTINGS_VERSION = 1;
export const SAVE_DELAY_MS = 300;

export interface SettingsBackend {
    load(): JsonObject;
    save(settings: JsonObject): Promise<void>;
    /** Optional: calls `listener` with the whole settings when another window saved them. */
    onExternalChange?(listener: (settings: JsonObject) => void): void;
}

export function memoryBackend(initial: JsonObject = {}): SettingsBackend & { saved: JsonObject[] } {
    let current = initial;
    const saved: JsonObject[] = [];
    return {
        saved,
        load: () => current,
        save: async settings => {
            current = settings;
            saved.push(settings);
        },
    };
}

/** Makes `target` equal `source` while keeping `target`'s nested objects, which plugins may hold on to. */
function syncInPlace(target: JsonObject, source: JsonObject): void {
    for (const key of Object.keys(target)) if (!(key in source)) Reflect.deleteProperty(target, key);
    for (const [key, value] of Object.entries(source)) {
        const current = target[key];
        if (isObject(current) && isObject(value)) syncInPlace(current, value);
        else target[key] = value;
    }
}

function isObject(value: unknown): value is JsonObject {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Migrations by the version they produce. Each receives the previous document and returns the next. */
const MIGRATIONS: Record<number, (old: JsonObject) => JsonObject> = {
    // Version 0 is anything written before versioning (or nothing at all).
    1: old => ({
        ...old,
        core: isObject(old["core"]) ? old["core"] : {},
        plugins: isObject(old["plugins"]) ? old["plugins"] : {},
    }),
};

export function migrate(raw: JsonObject): JsonObject {
    let doc = raw;
    let version = typeof doc["version"] === "number" ? doc["version"] : 0;
    if (version > SETTINGS_VERSION) {
        log.warn(`Settings were written by a newer Vantacord (version ${version}); reading what is understood`);
        return doc;
    }
    while (version < SETTINGS_VERSION) {
        version++;
        const step = MIGRATIONS[version];
        if (step) doc = step(doc);
        doc = { ...doc, version };
    }
    return doc;
}

// ---- schema-driven values ---------------------------------------------------------------

/** The default for an option: its `default`, else a neutral value of its type. */
export function defaultValue(def: SettingDefinition): SettingValue | undefined {
    if (def.default !== undefined) return def.default;
    switch (def.type) {
        case OptionType.STRING:
            return "";
        case OptionType.NUMBER:
            return 0;
        case OptionType.BIGINT:
            return 0n;
        case OptionType.BOOLEAN:
            return false;
        case OptionType.SELECT:
            return (def.options?.find(o => o.default) ?? def.options?.[0])?.value;
        case OptionType.SLIDER:
            return def.range?.[0] ?? 0;
        default:
            return undefined;
    }
}

/** Reads a stored JSON value as the option's type; undefined when it does not fit. */
export function decode(def: SettingDefinition, stored: JsonValue | undefined): SettingValue | undefined {
    if (stored === undefined) return undefined;
    switch (def.type) {
        case OptionType.STRING:
            return typeof stored === "string" ? stored : undefined;
        case OptionType.NUMBER:
            return typeof stored === "number" && Number.isFinite(stored) ? stored : undefined;
        case OptionType.BIGINT:
            // JSON has no bigint: stored as a decimal string.
            return typeof stored === "string" && /^-?\d+$/.test(stored) ? BigInt(stored) : undefined;
        case OptionType.BOOLEAN:
            return typeof stored === "boolean" ? stored : undefined;
        case OptionType.SELECT:
            return def.options?.some(o => o.value === stored) ? (stored as string | number) : undefined;
        case OptionType.SLIDER: {
            const [min, max] = def.range ?? [-Infinity, Infinity];
            return typeof stored === "number" && stored >= min && stored <= max ? stored : undefined;
        }
        case OptionType.CUSTOM:
            if (typeof stored !== "string") return undefined;
            try {
                return def.toValue ? def.toValue(stored) : stored;
            } catch {
                return undefined;
            }
        default:
            return undefined; // COMPONENT options keep no value
    }
}

/** Turns a value into stored JSON; throws a TypeError when it does not fit the option. */
export function encode(def: SettingDefinition, value: unknown): JsonValue {
    const fail = (expected: string) => new TypeError(`Expected ${expected}, got ${typeof value}`);
    switch (def.type) {
        case OptionType.STRING:
            if (typeof value !== "string") throw fail("a string");
            return value;
        case OptionType.NUMBER:
            if (typeof value !== "number" || !Number.isFinite(value)) throw fail("a finite number");
            return value;
        case OptionType.BIGINT:
            if (typeof value !== "bigint") throw fail("a bigint");
            return value.toString();
        case OptionType.BOOLEAN:
            if (typeof value !== "boolean") throw fail("a boolean");
            return value;
        case OptionType.SELECT:
            if (!def.options?.some(o => o.value === value))
                throw new TypeError(`${String(value)} is not one of the options`);
            return value as string | number;
        case OptionType.SLIDER: {
            const [min, max] = def.range ?? [-Infinity, Infinity];
            if (typeof value !== "number" || value < min || value > max)
                throw new TypeError(`Expected a number from ${min} to ${max}`);
            return value;
        }
        case OptionType.CUSTOM: {
            const raw = def.fromValue ? def.fromValue(value as never) : value;
            if (typeof raw !== "string") throw fail("a string from fromValue");
            return raw;
        }
        default:
            throw new TypeError("This option type stores no value");
    }
}

/** Checks a schema's own consistency; returns the problems found. */
export function validateSchema(schema: SettingsSchema): string[] {
    const problems: string[] = [];
    for (const [key, def] of Object.entries(schema)) {
        const where = `setting "${key}"`;
        if (!def || typeof def !== "object") {
            problems.push(`${where} is not an object`);
            continue;
        }
        if (!Object.values(OptionType).includes(def.type)) problems.push(`${where} has an unknown type`);
        if (typeof def.description !== "string") problems.push(`${where} needs a description`);
        if (def.type === OptionType.SELECT && !def.options?.length) problems.push(`${where} needs options`);
        if (def.type === OptionType.SLIDER && !def.range) problems.push(`${where} needs a range`);
        if (def.type === OptionType.COMPONENT && !def.component) problems.push(`${where} needs a component`);
        if (def.default !== undefined && def.type !== OptionType.COMPONENT) {
            try {
                encode(def, def.default);
            } catch (error) {
                problems.push(`${where} has an invalid default: ${(error as Error).message}`);
            }
        }
    }
    return problems;
}

// ---- the store ---------------------------------------------------------------------------

type Listener = () => void;

export class SettingsStore {
    #doc: JsonObject;
    readonly #backend: SettingsBackend;
    readonly #listeners = new Map<string, Set<Listener>>();
    #timer: ReturnType<typeof setTimeout> | undefined;
    #version = 0;
    /** Paths ("core", "plugins.<Name>") changed here and not yet saved. */
    readonly #unsaved = new Set<string>();

    constructor(backend: SettingsBackend) {
        this.#backend = backend;
        let raw: JsonObject = {};
        try {
            raw = backend.load();
        } catch (error) {
            log.error("Could not load settings; using defaults", error);
        }
        this.#doc = migrate(isObject(raw) ? raw : {});
        backend.onExternalChange?.(settings => this.applyExternal(settings));
    }

    /**
     * Takes in settings another Discord window saved, so this window's next save does not put back its old
     * copy. Sections changed here and not saved yet keep this window's values.
     */
    applyExternal(raw: JsonObject): void {
        const next = migrate(isObject(raw) ? (JSON.parse(JSON.stringify(raw)) as JsonObject) : {});
        const changed: string[] = [];
        const sync = (path: string, target: JsonObject, source: JsonObject) => {
            if (this.#unsaved.has(path) || JSON.stringify(target) === JSON.stringify(source)) return;
            syncInPlace(target, source);
            changed.push(path);
        };
        sync("core", this.#section("core"), isObject(next["core"]) ? next["core"] : {});
        const plugins = this.#section("plugins");
        const incoming = isObject(next["plugins"]) ? next["plugins"] : {};
        for (const name of new Set([...Object.keys(plugins), ...Object.keys(incoming)])) {
            const source = incoming[name];
            sync(`plugins.${name}`, this.#plugin(name), isObject(source) ? source : {});
        }
        for (const [key, value] of Object.entries(next))
            if (key !== "core" && key !== "plugins") this.#doc[key] = value;
        if (!changed.length) return;
        this.#version++;
        for (const path of changed) this.#notify(path);
    }

    /** Bumped on every change; lets React hooks detect updates cheaply. */
    get version(): number {
        return this.#version;
    }

    get core(): JsonObject {
        return this.#section("core");
    }

    #section(name: "core" | "plugins"): JsonObject {
        const section = this.#doc[name];
        if (isObject(section)) return section;
        const created: JsonObject = {};
        this.#doc[name] = created;
        return created;
    }

    #plugin(name: string): JsonObject {
        const plugins = this.#section("plugins");
        const entry = plugins[name];
        if (isObject(entry)) return entry;
        const created: JsonObject = {};
        plugins[name] = created;
        return created;
    }

    /**
     * A plugin's stored object itself, for Vencord-compatible plugins, which keep free-form data.
     * Whoever changes it must call markPluginChanged so the change is saved and announced.
     */
    pluginData(name: string): JsonObject {
        return this.#plugin(name);
    }

    markPluginChanged(name: string): void {
        this.#changed(`plugins.${name}`);
    }

    getCore<T extends JsonValue>(key: string, fallback: T): T {
        const value = this.core[key];
        return (value === undefined || typeof value !== typeof fallback ? fallback : value) as T;
    }

    setCore(key: string, value: JsonValue): void {
        this.core[key] = value;
        this.#changed("core");
    }

    /** Whether the user turned a plugin on; undefined when they never chose. */
    getPluginEnabled(name: string): boolean | undefined {
        const value = (this.#section("plugins")[name] as JsonObject | undefined)?.["enabled"];
        return typeof value === "boolean" ? value : undefined;
    }

    setPluginEnabled(name: string, enabled: boolean): void {
        this.#plugin(name)["enabled"] = enabled;
        this.#changed(`plugins.${name}`);
    }

    /** A live, typed view of a plugin's settings. Writing validates and saves (debounced). */
    pluginSettings<const S extends SettingsSchema>(name: string, schema: S): SettingsOf<S> {
        return new Proxy({} as SettingsOf<S>, {
            get: (_t, key) => {
                if (typeof key !== "string") return undefined;
                const def = schema[key];
                if (!def) return undefined;
                const decoded = decode(def, (this.#section("plugins")[name] as JsonObject | undefined)?.[key]);
                return decoded !== undefined ? decoded : defaultValue(def);
            },
            set: (_t, key, value: unknown) => {
                if (typeof key !== "string" || !schema[key])
                    throw new TypeError(`${name} has no setting "${String(key)}"`);
                this.#plugin(name)[key] = encode(schema[key], value);
                this.#changed(`plugins.${name}`);
                return true;
            },
            has: (_t, key) => typeof key === "string" && key in schema,
            ownKeys: () => Object.keys(schema),
            getOwnPropertyDescriptor: (_t, key) =>
                typeof key === "string" && key in schema ? { enumerable: true, configurable: true } : undefined,
        });
    }

    /** Calls `listener` after any change under `path` ("core", or "plugins.<Name>"), or after every change for "*". */
    subscribe(path: string, listener: Listener): () => void {
        let set = this.#listeners.get(path);
        if (!set) this.#listeners.set(path, (set = new Set()));
        set.add(listener);
        return () => void set.delete(listener);
    }

    #notify(path: string): void {
        for (const listener of [...(this.#listeners.get(path) ?? []), ...(this.#listeners.get("*") ?? [])]) {
            try {
                listener();
            } catch (error) {
                log.error("Settings listener failed", error);
            }
        }
    }

    #changed(path: string): void {
        this.#version++;
        this.#unsaved.add(path);
        this.#notify(path);
        clearTimeout(this.#timer);
        this.#timer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
    }

    /** Writes pending changes now. */
    async flush(): Promise<void> {
        clearTimeout(this.#timer);
        this.#timer = undefined;
        this.#unsaved.clear();
        try {
            await this.#backend.save(JSON.parse(JSON.stringify(this.#doc)) as JsonObject);
        } catch (error) {
            log.error("Saving settings failed", error);
        }
    }

    /** A copy of the whole document (for diagnostics and export). */
    snapshot(): JsonObject {
        return JSON.parse(JSON.stringify(this.#doc)) as JsonObject;
    }
}

let active: SettingsStore | undefined;

/** The store the runtime loaded. Throws before start-up, so misuse is loud. */
export function activeSettings(): SettingsStore {
    if (!active) throw new Error("Vantacord settings are not loaded yet");
    return active;
}

export function setActiveSettings(store: SettingsStore | undefined): void {
    active = store;
}
