// SPDX-License-Identifier: GPL-3.0-or-later

// Plugin manager: validates plugin definitions, works out which plugins run (the user's choice,
// required plugins and their dependencies), applies their source patches before Discord loads,
// and starts and stops them. A plugin that throws is stopped and marked failed; nothing it does
// can stop another plugin or Discord.

import type { Logger } from "@vantacord/shared";

import type { PluginDefinition, SettingsSchema } from "../../api/types";
import { addContextMenuPatch } from "../contextmenu";
import { addMessageClickListener, addMessagePreEditListener, addMessagePreSendListener } from "../messageEvents";
import { logger } from "../logger";
import { PatchHelper } from "../patcher";
import { addSourcePatches } from "../patcher/source";
import type { SettingsStore } from "../settings";
import { validateSchema } from "../settings";
import { Common } from "../webpack/common";
import { PLUGIN_TAGS } from "./tags";

const log = logger.child("Plugins");

export const PLUGIN_NAME = /^[A-Za-z][A-Za-z0-9]{0,63}$/;

export function pluginLogger(name: string): Logger {
    return logger.child(`Plugin.${name}`);
}

/** Problems with a definition; empty when it is valid. */
export function validatePlugin(def: unknown): string[] {
    if (!def || typeof def !== "object") return ["is not an object"];
    const p = def as Partial<PluginDefinition> & Record<string, unknown>;
    const problems: string[] = [];
    if (typeof p.name !== "string" || !PLUGIN_NAME.test(p.name))
        problems.push("name must be letters and digits, starting with a letter");
    if (typeof p.description !== "string" || !p.description.trim()) problems.push("needs a description");
    if (!Array.isArray(p.authors) || !p.authors.length || !p.authors.every(a => typeof a === "string" && a.trim()))
        problems.push("needs at least one author");
    if (!Array.isArray(p.dependencies) || !p.dependencies.every(d => typeof d === "string"))
        problems.push("dependencies must be a list of names");
    if (typeof p.required !== "boolean") problems.push("required must be true or false");
    if (p.hosts !== undefined && !(Array.isArray(p.hosts) && p.hosts.every(h => typeof h === "string" && h.trim())))
        problems.push("hosts must be a list of host names");
    if (typeof p.start !== "function" || typeof p.stop !== "function") problems.push("needs start() and stop()");
    if (p.enabledByDefault !== undefined && typeof p.enabledByDefault !== "boolean")
        problems.push("enabledByDefault must be a boolean");
    if (p.settings !== undefined) {
        if (!p.settings || typeof p.settings !== "object") problems.push("settings must be an object");
        else problems.push(...validateSchema(p.settings as SettingsSchema));
    }
    if (p.patches !== undefined) {
        if (!Array.isArray(p.patches)) problems.push("patches must be a list");
        else
            p.patches.forEach((patch, i) => {
                const r = patch?.replacement;
                if (!(patch?.find instanceof RegExp) && (typeof patch?.find !== "string" || !patch.find))
                    problems.push(`patch ${i} needs find`);
                if (!r || !(typeof r.match === "string" || r.match instanceof RegExp))
                    problems.push(`patch ${i} needs match`);
                if (!r || !(typeof r.replace === "string" || typeof r.replace === "function"))
                    problems.push(`patch ${i} needs replace`);
            });
    }
    for (const field of ["flux", "contextMenus"] as const) {
        const value = p[field];
        if (value === undefined) continue;
        if (!value || typeof value !== "object" || !Object.values(value).every(v => typeof v === "function"))
            problems.push(`${field} must map names to functions`);
    }
    const hooks = (["onBeforeMessageSend", "onBeforeMessageEdit", "onMessageClick"] as const).filter(
        h => p[h] !== undefined,
    );
    for (const hook of hooks) if (typeof p[hook] !== "function") problems.push(`${hook} must be a function`);
    if (hooks.length && Array.isArray(p.dependencies) && !p.dependencies.includes("MessageEventsAPI"))
        problems.push(`${hooks.join(", ")} need the MessageEventsAPI dependency`);
    return problems;
}

export interface PluginStatus {
    name: string;
    description: string;
    authors: string[];
    /** Hosts outside Discord it contacts; left out when there are none. */
    hosts?: string[];
    /** Its tags, or the ones Vantacord gives it; left out when there are none. */
    tags?: string[];
    /** Names of the slash commands it adds; left out when there are none. */
    commands?: string[];
    required: boolean;
    /** Whether it is set to run (by the user, by default, as required, or as a dependency). */
    enabled: boolean;
    started: boolean;
    /** Enabled or disabled since start-up while it has source patches: takes effect after a restart. */
    restartNeeded: boolean;
    error?: string;
}

interface Entry {
    def: PluginDefinition;
    started: boolean;
    restartNeeded: boolean;
    error?: string;
    cleanup: (() => void)[];
}

export class PluginManager {
    readonly #settings: SettingsStore;
    readonly #entries = new Map<string, Entry>();
    /** Plugin objects by name; patched Discord code reaches them through `$self`. */
    readonly plugins: Record<string, PluginDefinition> = Object.create(null) as Record<string, PluginDefinition>;
    #patchesApplied = false;
    readonly #listeners = new Set<() => void>();
    #version = 0;

    /** Safe mode: only required plugins run this session; choices are kept, not changed. */
    readonly safeMode: boolean;

    constructor(settings: SettingsStore, { safeMode = false } = {}) {
        this.#settings = settings;
        this.safeMode = safeMode;
    }

    /** Bumped whenever a plugin starts, stops, fails or is turned on or off; lets the UI re-render. */
    get version(): number {
        return this.#version;
    }

    /** Calls `listener` after any plugin state change. Returns a function that unsubscribes. */
    subscribe(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => void this.#listeners.delete(listener);
    }

    #emit(): void {
        this.#version++;
        for (const listener of this.#listeners) {
            try {
                listener();
            } catch (error) {
                log.error("Plugin state listener failed", error);
            }
        }
    }

    /** Whether a plugin has settings to show. */
    definition(name: string): PluginDefinition | undefined {
        return this.#entries.get(name)?.def;
    }

    /** Adds a plugin. Invalid or duplicate definitions are logged and refused. */
    register(def: PluginDefinition): boolean {
        const problems = validatePlugin(def);
        if (problems.length) {
            log.error(`Plugin ${String((def as { name?: unknown })?.name ?? "?")} is invalid: ${problems.join("; ")}`);
            return false;
        }
        if (this.#entries.has(def.name)) {
            log.error(`Plugin ${def.name} is defined twice; keeping the first`);
            return false;
        }
        this.#entries.set(def.name, { def, started: false, restartNeeded: false, cleanup: [] });
        this.plugins[def.name] = def;
        return true;
    }

    /** The user's choice, or the default when they never chose. */
    #chosen(name: string): boolean {
        const { def } = this.#entries.get(name) as Entry;
        return this.#settings.getPluginEnabled(name) ?? def.enabledByDefault === true;
    }

    #wanted(name: string): boolean {
        if ((this.#entries.get(name) as Entry).def.required) return true;
        return !this.safeMode && this.#chosen(name);
    }

    /**
     * The plugins to run, in start order (dependencies first). Plugins with a missing dependency or
     * a dependency cycle are left out and get an error.
     */
    resolve(): string[] {
        const order: string[] = [];
        const state = new Map<string, "visiting" | "done" | "failed">();
        const visit = (name: string, chain: string[]): boolean => {
            const seen = state.get(name);
            if (seen === "done") return true;
            if (seen === "failed") return false;
            const entry = this.#entries.get(name);
            const requester = chain[chain.length - 1];
            if (!entry) {
                if (requester) this.#fail(requester, `needs ${name}, which is not installed`);
                return false;
            }
            if (seen === "visiting") {
                this.#fail(name, `dependency cycle: ${[...chain, name].join(" -> ")}`);
                return false;
            }
            state.set(name, "visiting");
            for (const dependency of entry.def.dependencies) {
                if (!visit(dependency, [...chain, name])) {
                    entry.error ??= `dependency ${dependency} cannot run`;
                    state.set(name, "failed");
                    return false;
                }
            }
            state.set(name, "done");
            order.push(name);
            return true;
        };
        for (const name of this.#entries.keys()) if (this.#wanted(name)) visit(name, []);
        return order;
    }

    /** Marks a started plugin as failed: for work it does after start() returned (Vencord ports waiting to start). */
    reportFailure(name: string, error: unknown): void {
        this.#fail(name, `start failed: ${String(error instanceof Error ? error.message : error)}`);
        pluginLogger(name).error("start() threw", error);
    }

    #fail(name: string, error: string): void {
        const entry = this.#entries.get(name);
        if (entry) entry.error = error;
        log.error(`Plugin ${name}: ${error}`);
        this.#emit();
    }

    /** Registers the source patches of every plugin that will run. Call once, before Discord's modules load. */
    applyPatches(): void {
        if (this.#patchesApplied) return;
        this.#patchesApplied = true;
        for (const name of this.resolve()) {
            const { def } = this.#entries.get(name) as Entry;
            if (def.patches?.length) addSourcePatches(name, def.patches);
        }
    }

    /** Starts every plugin that should run, dependencies first. */
    async startAll(): Promise<void> {
        for (const name of this.resolve()) await this.start(name);
        const failed = [...this.#entries.values()].filter(e => e.error).map(e => e.def.name);
        log.info(
            `Started ${[...this.#entries.values()].filter(e => e.started).length} plugins${failed.length ? `; failed: ${failed.join(", ")}` : ""}`,
        );
    }

    async start(name: string): Promise<boolean> {
        const entry = this.#entries.get(name);
        if (!entry) return false;
        if (entry.started) return true;
        const { def } = entry;
        for (const dependency of def.dependencies) {
            if (!this.#entries.get(dependency)?.started && !(await this.start(dependency))) {
                this.#fail(name, `dependency ${dependency} did not start`);
                return false;
            }
        }
        entry.error = undefined;
        try {
            this.#attach(entry);
            await def.start();
            entry.started = true;
            this.#emit();
            return true;
        } catch (error) {
            this.#detach(entry);
            this.#fail(name, `start failed: ${String(error instanceof Error ? error.message : error)}`);
            pluginLogger(name).error("start() threw", error);
            return false;
        }
    }

    async stop(name: string): Promise<boolean> {
        const entry = this.#entries.get(name);
        if (!entry?.started) return true;
        // Stop whatever depends on it first.
        for (const other of this.#entries.values())
            if (other.started && other.def.dependencies.includes(name)) await this.stop(other.def.name);
        let ok = true;
        try {
            await entry.def.stop();
        } catch (error) {
            ok = false;
            entry.error = `stop failed: ${String(error instanceof Error ? error.message : error)}`;
            pluginLogger(name).error("stop() threw", error);
        }
        // Clean up regardless, so a broken stop() leaves no hooks behind.
        this.#detach(entry);
        entry.started = false;
        this.#emit();
        return ok;
    }

    /** Stops and starts a plugin again (its source patches stay as applied at start-up). */
    async reload(name: string): Promise<boolean> {
        await this.stop(name);
        return this.start(name);
    }

    /** Hooks a plugin declares in its definition: Flux handlers and context-menu patches. */
    #attach(entry: Entry): void {
        const { def } = entry;
        const flux = Common.FluxDispatcher;
        for (const [event, handler] of Object.entries(def.flux ?? {})) {
            if (!flux) throw new Error("Flux dispatcher not available");
            const safe = (action: unknown) => {
                try {
                    handler(action);
                } catch (error) {
                    pluginLogger(def.name).error(`Flux handler ${event} threw`, error);
                }
            };
            flux.subscribe(event, safe);
            entry.cleanup.push(() => flux.unsubscribe(event, safe));
        }
        for (const [navId, patch] of Object.entries(def.contextMenus ?? {}))
            entry.cleanup.push(addContextMenuPatch(navId, patch));
        if (def.onBeforeMessageSend) entry.cleanup.push(addMessagePreSendListener(def.onBeforeMessageSend.bind(def)));
        if (def.onBeforeMessageEdit) entry.cleanup.push(addMessagePreEditListener(def.onBeforeMessageEdit.bind(def)));
        if (def.onMessageClick) entry.cleanup.push(addMessageClickListener(def.onMessageClick.bind(def)));
        entry.cleanup.push(() => PatchHelper.for(def.name).unpatchAll());
    }

    #detach(entry: Entry): void {
        for (const undo of entry.cleanup.splice(0).reverse()) {
            try {
                undo();
            } catch (error) {
                log.error(`Cleanup for ${entry.def.name} failed`, error);
            }
        }
    }

    /**
     * Turns a plugin on or off and saves the choice. Plugins with source patches only change after
     * a restart (their patches apply when Discord loads); the result says so.
     */
    async setEnabled(name: string, enabled: boolean): Promise<{ ok: boolean; restartNeeded: boolean; error?: string }> {
        const entry = this.#entries.get(name);
        if (!entry) return { ok: false, restartNeeded: false, error: `${name} is not installed` };
        if (!enabled && entry.def.required) return { ok: false, restartNeeded: false, error: `${name} is required` };
        if (!enabled) {
            const dependents = [...this.#entries.values()]
                .filter(e => e.started && e.def.dependencies.includes(name))
                .map(e => e.def.name);
            if (dependents.length)
                return {
                    ok: false,
                    restartNeeded: false,
                    error: `${dependents.join(", ")} depend${dependents.length === 1 ? "s" : ""} on it`,
                };
        }
        this.#settings.setPluginEnabled(name, enabled);
        if (this.safeMode) {
            // Saved for the next normal start; nothing runs in safe mode.
            if (!enabled) await this.stop(name);
            entry.restartNeeded = enabled;
            this.#emit();
            return { ok: true, restartNeeded: enabled };
        }
        const hasPatches = !!entry.def.patches?.length;
        if (hasPatches && this.#patchesApplied) {
            entry.restartNeeded = !entry.restartNeeded;
            this.#emit();
            if (!enabled) await this.stop(name);
            // Turned back on before a reload: its patches are still in place, so it can simply start again.
            else if (!entry.restartNeeded) {
                const ok = await this.start(name);
                return { ok, restartNeeded: false, ...(entry.error ? { error: entry.error } : {}) };
            }
            return { ok: true, restartNeeded: entry.restartNeeded };
        }
        const ok = enabled ? await this.start(name) : await this.stop(name);
        return { ok, restartNeeded: false, ...(entry.error ? { error: entry.error } : {}) };
    }

    /** The on/off choice for each optional plugin: the user's, or its default when they never chose. */
    choices(): Record<string, boolean> {
        const out: Record<string, boolean> = {};
        for (const [name, entry] of this.#entries) if (!entry.def.required) out[name] = this.#chosen(name);
        return out;
    }

    /** Whether turning the plugin on or off waits for a reload (it changes Discord's code). */
    needsReloadToSwitch(name: string): boolean {
        return !!this.#entries.get(name)?.def.patches?.length;
    }

    status(): PluginStatus[] {
        const running = new Set(this.resolve());
        return [...this.#entries.values()].map(e => ({
            name: e.def.name,
            description: e.def.description,
            authors: [...e.def.authors],
            ...(e.def.hosts?.length ? { hosts: [...e.def.hosts] } : {}),
            ...tagsOf(e.def),
            required: e.def.required,
            enabled: running.has(e.def.name),
            started: e.started,
            restartNeeded: e.restartNeeded,
            ...(e.error ? { error: e.error } : {}),
        }));
    }
}

function tagsOf(def: PluginDefinition): Pick<PluginStatus, "tags" | "commands"> {
    const tags = def.tags?.length
        ? def.tags
        : (PLUGIN_TAGS[def.name] ?? (def.name.endsWith("API") ? ["Library"] : undefined));
    const commands = def.commands?.map(c => c.name).filter(Boolean);
    return { ...(tags?.length ? { tags: [...tags] } : {}), ...(commands?.length ? { commands } : {}) };
}

let active: PluginManager | undefined;

export function activePlugins(): PluginManager | undefined {
    return active;
}

export function setActivePlugins(manager: PluginManager | undefined): void {
    active = manager;
}
