// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's settings: the Plugins, Profiles, QuickCSS and Vantacord tabs, shown in Vantacord's own window
// (openSettings) and, when the Settings plugin's patch applies, inside Discord's settings.

import type { RuntimeInfo, SettingsBackup } from "@vantacord/shared";
import { IPC_LIMITS, VERSION } from "@vantacord/shared";

import { copyToClipboard } from "../api/utils";
import type { ImportPlan, ImportPreview } from "../core/migrate";
import { applyImport, MAX_IMPORT_BYTES, parseImport, previewImport } from "../core/migrate";
import { getNative } from "../core/native";
import { brokenPlugins } from "../core/health";
import { runPatchReport } from "../core/patcher/report";
import type { DryRunResult } from "../core/patcher/source";
import { patchStatuses } from "../core/patcher/source";
import type { PluginManager, PluginStatus } from "../core/plugins";
import type { SwitchResult } from "../core/profiles";
import {
    ACTIVE_PROFILE_SETTING,
    applyChoices,
    deleteProfile,
    isProfileCurrent,
    listProfiles,
    PROFILE_RETURN_SETTING,
    saveProfile,
    setProfileServers,
    switchProfile,
} from "../core/profiles";
import { QUICKCSS_SETTING } from "../core/quickcss";
import { reloadInSafeMode } from "../core/safeMode";
import type { SettingsStore } from "../core/settings";
import { makeShareCode, parseShareCode } from "../core/share";
import type { SettingsTab } from "../core/ui";
import { removeLayer, setLayer, setSettingsOpener, useVantacord } from "../core/ui";
import { React } from "../core/ui/react";
import { showToast } from "../core/toast";
import { findStore, getWebpackRequire } from "../core/webpack";
import { PluginCard } from "./PluginCard";
import { hasSettings, PluginSettings } from "./PluginSettings";
import { Button, ErrorBoundary, Forms, Select, Switch, TextArea, TextInput, useClosing } from "./ui";

export const DEVTOOLS_SETTING = "enableDevTools";
export const UPDATE_CHECK_SETTING = "checkForUpdates";
/** Same key as in the patcher's autoUpdate.ts. */
export const AUTO_UPDATE_SETTING = "autoUpdate";

type Filter = "all" | "enabled" | "disabled" | "failed";

const FILTERS: { label: string; value: Filter }[] = [
    { label: "All plugins", value: "all" },
    { label: "Enabled", value: "enabled" },
    { label: "Disabled", value: "disabled" },
    { label: "Failed", value: "failed" },
];

/** Search by name, description or author; every word must match. */
export function matchesSearch(status: PluginStatus, query: string): boolean {
    const haystack = [
        status.name,
        status.description,
        ...status.authors,
        ...(status.tags ?? []),
        ...(status.commands ?? []),
    ]
        .join(" ")
        .toLowerCase();
    return query
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean)
        .every(word => haystack.includes(word));
}

function matchesFilter(status: PluginStatus, filter: Filter): boolean {
    if (filter === "enabled") return status.enabled;
    if (filter === "disabled") return !status.enabled;
    if (filter === "failed") return !!status.error;
    return true;
}

function reloadDiscord(): void {
    location.reload();
}

export function PluginsTab({ initialPlugin }: { initialPlugin?: string }) {
    const { manager } = useVantacord();
    const [query, setQuery] = React.useState("");
    const [filter, setFilter] = React.useState<Filter>("all");
    const [selected, setSelected] = React.useState<string | undefined>(initialPlugin);
    if (!manager) return <Forms.FormText>The plugin manager is not running.</Forms.FormText>;

    const statuses = manager.status().sort((a, b) => a.name.localeCompare(b.name));
    const selectedDef = selected ? manager.definition(selected) : undefined;
    if (selectedDef) {
        return (
            <div>
                <Button variant="secondary" size="small" className="vc-mb16" onClick={() => setSelected(undefined)}>
                    ← All plugins
                </Button>
                <Forms.FormTitle tag="h2">{selectedDef.name}</Forms.FormTitle>
                <Forms.FormText muted className="vc-mb16">
                    {selectedDef.description}
                </Forms.FormText>
                <ErrorBoundary what={`${selectedDef.name}'s settings`}>
                    <PluginSettings plugin={selectedDef} />
                </ErrorBoundary>
            </div>
        );
    }

    const shown = statuses.filter(s => matchesFilter(s, filter) && matchesSearch(s, query));
    return (
        <div>
            <Forms.FormTitle tag="h2">Plugins</Forms.FormTitle>
            <ReloadBanner statuses={statuses} />
            <div className="vc-toolbar-row" role="search">
                <TextInput
                    type="search"
                    aria-label="Search plugins"
                    placeholder="Search by name, description or author"
                    value={query}
                    onChange={setQuery}
                />
                <Select<Filter> ariaLabel="Show" value={filter} options={FILTERS} onChange={setFilter} />
            </div>
            <p className="vc-sr-only" role="status">
                {shown.length} of {statuses.length} plugins shown
            </p>
            {shown.length === 0 ? (
                <Forms.FormText muted>No plugins match.</Forms.FormText>
            ) : (
                <div className="vc-grid">
                    {shown.map(status => {
                        const def = manager.definition(status.name);
                        return (
                            <PluginCard
                                key={status.name}
                                status={status}
                                hasSettings={!!def && hasSettings(def)}
                                onOpenSettings={() => setSelected(status.name)}
                                onToggle={enabled =>
                                    void manager.setEnabled(status.name, enabled).then(result => {
                                        if (result.error)
                                            showToast(`${status.name}: ${result.error}`, { type: "failure" });
                                        else if (result.restartNeeded)
                                            showToast(
                                                `Reload Discord to ${enabled ? "enable" : "disable"} ${status.name}.`,
                                            );
                                    })
                                }
                            />
                        );
                    })}
                </div>
            )}
        </div>
    );
}

const list = (names: string[], max = 6) =>
    names.length > max ? `${names.slice(0, max).join(", ")} and ${names.length - max} more` : names.join(", ");

/** One toast that says what a profile switch or an import did. */
function reportSwitch(result: SwitchResult, done: string): void {
    if (result.failed.length)
        showToast(
            `${done}, but ${list(
                result.failed.map(f => `${f.name} (${f.error})`),
                3,
            )} did not switch.`,
            {
                type: "failure",
            },
        );
    else if (result.restartNeeded.length)
        showToast(`${done}. Reload Discord to finish switching ${list(result.restartNeeded)}.`);
    else showToast(`${done}.`, { type: "success" });
}

function ReloadBanner({ statuses }: { statuses: PluginStatus[] }) {
    const needReload = statuses.filter(s => s.restartNeeded);
    if (!needReload.length) return null;
    return (
        <div className="vc-banner" role="status">
            <span>Reload Discord to apply changes to {list(needReload.map(s => s.name))}.</span>
            <Button size="small" onClick={reloadDiscord}>
                Reload
            </Button>
        </div>
    );
}

interface GuildStores {
    selected?: { getGuildId?(): string | null | undefined };
    guilds?: { getGuild?(id: string): { name?: string } | undefined };
}

function guildStores(): GuildStores {
    try {
        return {
            selected: findStore("SelectedGuildStore") ?? undefined,
            guilds: findStore("GuildStore") ?? undefined,
        } as GuildStores;
    } catch {
        return {};
    }
}

export function ProfilesTab() {
    const { settings, manager } = useVantacord();
    const [name, setName] = React.useState("");
    const [error, setError] = React.useState<string>();
    const [busy, setBusy] = React.useState(false);
    if (!manager) return <Forms.FormText>The plugin manager is not running.</Forms.FormText>;

    const profiles = listProfiles(settings);
    const active = settings.getCore(ACTIVE_PROFILE_SETTING, "");
    const ret = settings.core[PROFILE_RETURN_SETTING];
    const byRule =
        ret && typeof ret === "object" && !Array.isArray(ret) ? (ret["profile"] as string | undefined) : undefined;
    const stores = guildStores();
    const here = stores.selected?.getGuildId?.() ?? null;
    const guildName = (id: string) => stores.guilds?.getGuild?.(id)?.name ?? `Server ${id}`;

    const save = () => {
        try {
            saveProfile(settings, manager, name);
            setName("");
            setError(undefined);
            showToast(`Saved the profile ${name.trim()}.`, { type: "success" });
        } catch (e) {
            setError((e as Error).message);
        }
    };
    const switchTo = async (profile: string) => {
        setBusy(true);
        try {
            reportSwitch(await switchProfile(settings, manager, profile), `Switched to ${profile}`);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div>
            <Forms.FormTitle tag="h2">Profiles</Forms.FormTitle>
            <Forms.FormText muted className="vc-mb16">
                A profile remembers which plugins are on. Switch between them in one click, or tie one to servers: in
                those servers its plugins turn on and off by themselves. Plugins that change Discord&apos;s code only
                switch after a reload, so servers switch only the others.
            </Forms.FormText>
            <ReloadBanner statuses={manager.status()} />
            <Forms.FormField label="Save the plugins that are on now" {...(error ? { error } : {})}>
                {({ id, describedBy }) => (
                    <div className="vc-toolbar-row">
                        <TextInput
                            id={id}
                            aria-describedby={describedBy}
                            placeholder="Profile name, like Gaming"
                            maxLength={40}
                            value={name}
                            onChange={setName}
                            onKeyDown={e => e.key === "Enter" && name.trim() && save()}
                        />
                        <Button disabled={!name.trim()} onClick={save}>
                            Save profile
                        </Button>
                        <Button variant="secondary" onClick={() => void copyShareCode(manager, settings)}>
                            Copy share code
                        </Button>
                    </div>
                )}
            </Forms.FormField>
            {profiles.length === 0 ? (
                <Forms.FormText muted>No profiles yet.</Forms.FormText>
            ) : (
                profiles.map(profile => {
                    const on = Object.values(profile.plugins).filter(Boolean).length;
                    const current = isProfileCurrent(manager, profile);
                    return (
                        <Forms.FormSection key={profile.name} title={profile.name}>
                            <Forms.FormText muted>
                                {on} plugins on
                                {byRule === profile.name
                                    ? " · in effect for this server"
                                    : active === profile.name
                                      ? current
                                          ? " · active"
                                          : " · active, changed since"
                                      : ""}
                            </Forms.FormText>
                            <div className="vc-toolbar-row vc-mt8">
                                <Button
                                    size="small"
                                    disabled={busy || (active === profile.name && current)}
                                    onClick={() => void switchTo(profile.name)}
                                >
                                    Switch to it
                                </Button>
                                <Button
                                    size="small"
                                    variant="secondary"
                                    onClick={() => {
                                        saveProfile(settings, manager, profile.name);
                                        showToast(`${profile.name} now has the plugins that are on.`, {
                                            type: "success",
                                        });
                                    }}
                                >
                                    Save current plugins to it
                                </Button>
                                <Button
                                    size="small"
                                    variant="secondary"
                                    onClick={() => void copyShareCode(manager, settings, profile.plugins)}
                                >
                                    Copy share code
                                </Button>
                                <Button
                                    size="small"
                                    variant="secondary"
                                    onClick={() => {
                                        deleteProfile(settings, profile.name);
                                        showToast(`Deleted ${profile.name}.`);
                                    }}
                                >
                                    Delete
                                </Button>
                            </div>
                            <Forms.FormText className="vc-mt8">
                                Servers: {profile.servers.length ? "" : <span className="vc-text-muted">none</span>}
                            </Forms.FormText>
                            <div className="vc-toolbar-row">
                                {profile.servers.map(id => (
                                    <Button
                                        key={id}
                                        size="small"
                                        variant="ghost"
                                        aria-label={`Remove ${guildName(id)}`}
                                        onClick={() =>
                                            setProfileServers(
                                                settings,
                                                profile.name,
                                                profile.servers.filter(s => s !== id),
                                            )
                                        }
                                    >
                                        {guildName(id)} ✕
                                    </Button>
                                ))}
                                <Button
                                    size="small"
                                    variant="secondary"
                                    disabled={!here || profile.servers.includes(here)}
                                    title={here ? undefined : "Open a server first"}
                                    onClick={() =>
                                        here && setProfileServers(settings, profile.name, [...profile.servers, here])
                                    }
                                >
                                    {here ? `Add ${guildName(here)}` : "Add the server you're in"}
                                </Button>
                            </div>
                        </Forms.FormSection>
                    );
                })
            )}
        </div>
    );
}

/** Broken plugins, safe mode and the full patch check. */
export function HealthTab() {
    const { settings, manager } = useVantacord();
    const [checked, setChecked] = React.useState<DryRunResult[]>();
    const [busy, setBusy] = React.useState<"check" | "off">();
    if (!manager) return <Forms.FormText>The plugin manager is not running.</Forms.FormText>;

    const broken = brokenPlugins(manager.status(), patchStatuses(), checked);
    const fixable = broken.filter(b => !b.required);
    const check = async () => {
        const wreq = getWebpackRequire();
        if (!wreq) return void showToast("Discord's code has not loaded yet.", { type: "failure" });
        setBusy("check");
        try {
            const on = new Set(
                manager
                    .status()
                    .filter(s => s.enabled)
                    .map(s => s.name),
            );
            setChecked(
                await runPatchReport(
                    wreq,
                    Object.values(manager.plugins).filter(p => on.has(p.name)),
                ),
            );
        } catch (e) {
            showToast(`The check failed: ${(e as Error).message}`, { type: "failure" });
        } finally {
            setBusy(undefined);
        }
    };
    const turnOff = async () => {
        setBusy("off");
        try {
            const result = await applyChoices(manager, Object.fromEntries(fixable.map(b => [b.name, false])));
            reportSwitch(result, `Turned off ${list(fixable.map(b => b.name))}`);
        } finally {
            setBusy(undefined);
        }
    };

    return (
        <div>
            <Forms.FormTitle tag="h2">Health</Forms.FormTitle>
            {manager.safeMode && (
                <div className="vc-banner" role="status">
                    <span>Safe mode: only the plugins Vantacord needs are running. Your choices are kept.</span>
                    <Button size="small" onClick={reloadDiscord}>
                        Leave safe mode
                    </Button>
                </div>
            )}
            <Forms.FormSection title="Broken plugins">
                <Forms.FormText muted>
                    When Discord updates, plugins that change Discord&apos;s code can stop working. The full check loads
                    every part of Discord and tests each patch without running it; it takes up to a minute.
                </Forms.FormText>
                {broken.length === 0 ? (
                    <Forms.FormText className="vc-mt8">
                        {checked ? "Every patch checked: nothing is broken." : "Nothing broken found so far."}
                    </Forms.FormText>
                ) : (
                    <ul className="vc-list">
                        {broken.map(b => (
                            <li key={b.name}>
                                <strong>{b.name}</strong>
                                {b.required && " (needed by Vantacord, cannot be turned off)"}: {b.reasons.join("; ")}
                            </li>
                        ))}
                    </ul>
                )}
                <div className="vc-toolbar-row vc-mt8">
                    <Button disabled={!!busy || !fixable.length} onClick={() => void turnOff()}>
                        Turn off broken plugins
                    </Button>
                    <Button variant="secondary" disabled={!!busy} onClick={() => void check()}>
                        {busy === "check" ? "Checking…" : "Check every patch"}
                    </Button>
                </div>
            </Forms.FormSection>
            {!manager.safeMode && (
                <Forms.FormSection title="Safe mode">
                    <Forms.FormText muted>
                        Starts Discord once with only the plugins Vantacord needs, so you can turn off the one causing
                        trouble. You can also hold Shift while Discord starts (its window must have focus).
                    </Forms.FormText>
                    <Button variant="secondary" className="vc-mt8" onClick={() => void reloadInSafeMode(settings)}>
                        Reload in safe mode
                    </Button>
                </Forms.FormSection>
            )}
        </div>
    );
}

/** The automatic copies of the settings file (desktop), each one click from being put back. */
function BackupsSection() {
    const { settings } = useVantacord();
    const native = getNative();
    const [backups, setBackups] = React.useState<SettingsBackup[]>();
    const [busy, setBusy] = React.useState(false);
    React.useEffect(() => {
        void native?.settings.backups?.().then(setBackups, () => setBackups([]));
    }, [native]);
    if (!native?.settings.restore) return null;

    const restore = async (backup: SettingsBackup) => {
        setBusy(true);
        try {
            await settings.flush();
            await native.settings.restore?.(backup.name);
            reloadDiscord();
        } catch (e) {
            showToast(`Could not restore: ${(e as Error).message}`, { type: "failure" });
            setBusy(false);
        }
    };
    return (
        <Forms.FormSection title="Settings backups">
            <Forms.FormText muted>
                Vantacord keeps the last 10 versions of your settings, at most one an hour. Restoring one keeps a copy
                of what you have now and reloads Discord.
            </Forms.FormText>
            {!backups ? null : backups.length === 0 ? (
                <Forms.FormText className="vc-mt8">
                    No backups yet: one is made the next time settings change.
                </Forms.FormText>
            ) : (
                <ul className="vc-list">
                    {backups.map(b => (
                        <li key={b.name} className="vc-toolbar-row">
                            <span>
                                {new Date(b.time).toLocaleString()} ({(b.bytes / 1024).toFixed(1)} KB)
                            </span>
                            <Button size="small" variant="secondary" disabled={busy} onClick={() => void restore(b)}>
                                Restore
                            </Button>
                        </li>
                    ))}
                </ul>
            )}
        </Forms.FormSection>
    );
}

/** Copies a share code for `plugins` (default: the plugins on now). */
async function copyShareCode(manager: PluginManager, settings: SettingsStore, plugins?: Record<string, boolean>) {
    try {
        await copyToClipboard(await makeShareCode(manager, settings, plugins));
        showToast("Share code copied. Text settings are left out.", { type: "success" });
    } catch (e) {
        showToast(`Could not make a share code: ${(e as Error).message}`, { type: "failure" });
    }
}

/** Carries plugins, their settings and CSS over from Vencord, Equicord or BetterDiscord, or from a share code. */
function ImportSection() {
    const { settings, manager } = useVantacord();
    const native = getNative();
    const input = React.useRef<HTMLInputElement>(null);
    const [picked, setPicked] = React.useState<{ file: string; plan: ImportPlan; preview: ImportPreview }>();
    const [error, setError] = React.useState<string>();
    const [busy, setBusy] = React.useState(false);
    const [code, setCode] = React.useState("");
    if (!manager) return null;

    const readCode = async () => {
        try {
            const plan = await parseShareCode(code);
            setPicked({ file: "the code", plan, preview: previewImport(manager, plan) });
            setError(undefined);
        } catch (e) {
            setPicked(undefined);
            setError((e as Error).message);
        }
    };
    const pick = async (file: File | undefined) => {
        if (input.current) input.current.value = "";
        if (!file) return;
        try {
            if (file.size > MAX_IMPORT_BYTES) throw new Error("That file is too large to be a settings export.");
            const plan = parseImport(file.name, await file.text());
            setPicked({ file: file.name, plan, preview: previewImport(manager, plan) });
            setError(undefined);
        } catch (e) {
            setPicked(undefined);
            setError((e as Error).message);
        }
    };
    const run = async () => {
        if (!picked) return;
        setBusy(true);
        try {
            const report = await applyImport(manager, settings, picked.plan, native?.quickCss);
            const extras = [
                report.settingsImported && `${report.settingsImported} settings`,
                report.cssAdded && "CSS added to QuickCSS",
            ].filter(Boolean);
            reportSwitch(
                report,
                `Imported from ${picked.plan.source}${extras.length ? ` (${extras.join(", ")})` : ""}`,
            );
            setPicked(undefined);
            setCode("");
        } catch (e) {
            setError((e as Error).message);
        } finally {
            setBusy(false);
        }
    };

    const p = picked?.preview;
    const settingCount = p ? Object.values(p.settings).reduce((a, b) => a + b, 0) : 0;
    const nothing = p && !p.turnOn.length && !p.turnOff.length && !settingCount && !p.cssBytes;
    return (
        <Forms.FormSection title="Import settings">
            <Forms.FormText muted>
                Vencord or Equicord: open their settings, Backup &amp; Restore, Export Settings, and pick that file.
                BetterDiscord: pick plugins.json from its data folder, or your custom.css or a theme. Only the file you
                pick is read, and you see what changes before anything does. A share code from a friend carries plugins
                and their switches, numbers and choices, never text settings.
            </Forms.FormText>
            <input
                ref={input}
                type="file"
                accept=".json,.css,application/json,text/css"
                hidden
                onChange={e => void pick(e.target.files?.[0])}
            />
            <div className="vc-toolbar-row vc-mt8">
                <Button variant="secondary" onClick={() => input.current?.click()}>
                    Pick a file…
                </Button>
                <TextInput
                    aria-label="Share code"
                    placeholder="Or paste a share code"
                    value={code}
                    onChange={setCode}
                    onKeyDown={e => e.key === "Enter" && code.trim() && void readCode()}
                />
                <Button variant="secondary" disabled={!code.trim()} onClick={() => void readCode()}>
                    Preview code
                </Button>
                {error && (
                    <span className="vc-error" role="alert">
                        {error}
                    </span>
                )}
            </div>
            {picked && p && (
                <div className="vc-mt8" role="status">
                    <Forms.FormText>
                        From {picked.file} ({picked.plan.source}):
                    </Forms.FormText>
                    {nothing ? (
                        <Forms.FormText muted>Nothing to change: Vantacord already matches it.</Forms.FormText>
                    ) : (
                        <ul className="vc-list">
                            {p.turnOn.length > 0 && <li>Turn on: {list(p.turnOn, 12)}</li>}
                            {p.turnOff.length > 0 && <li>Turn off: {list(p.turnOff, 12)}</li>}
                            {settingCount > 0 && (
                                <li>
                                    {settingCount} settings for {list(Object.keys(p.settings).sort(), 8)}
                                </li>
                            )}
                            {p.cssBytes > 0 && (
                                <li>
                                    {(p.cssBytes / 1024).toFixed(1)} KB of CSS, added after your QuickCSS
                                    {!native && " (needs the desktop runtime; skipped here)"}
                                    {p.cssImports.length > 0 &&
                                        `. It loads files from ${p.cssImports.join(", ")}, which Discord may block`}
                                </li>
                            )}
                        </ul>
                    )}
                    {p.missing.length > 0 && (
                        <Forms.FormText muted>Not in Vantacord, so left out: {list(p.missing, 12)}</Forms.FormText>
                    )}
                    <div className="vc-toolbar-row vc-mt8">
                        <Button disabled={busy || nothing} onClick={() => void run()}>
                            Import
                        </Button>
                        <Button variant="secondary" disabled={busy} onClick={() => setPicked(undefined)}>
                            Cancel
                        </Button>
                    </div>
                </div>
            )}
        </Forms.FormSection>
    );
}

export function QuickCssTab() {
    const { settings } = useVantacord();
    const native = getNative();
    const [css, setCss] = React.useState<string | null>(null);
    const [saved, setSaved] = React.useState("");
    const [error, setError] = React.useState<string>();

    React.useEffect(() => {
        if (!native) return;
        let active = true;
        native.quickCss.get().then(
            value => active && (setCss(value), setSaved(value)),
            (e: unknown) => active && setError(`Could not read QuickCSS: ${String(e)}`),
        );
        return () => void (active = false);
    }, [native]);

    if (!native) return <Forms.FormText>QuickCSS needs the Vantacord desktop runtime.</Forms.FormText>;

    const enabled = settings.getCore(QUICKCSS_SETTING, true);
    const dirty = css !== null && css !== saved;
    const save = async () => {
        if (css === null) return;
        if (new TextEncoder().encode(css).length > IPC_LIMITS.quickCssBytes) {
            setError("QuickCSS is larger than 1 MiB.");
            return;
        }
        try {
            await native.quickCss.set(css);
            setSaved(css);
            setError(undefined);
        } catch (e) {
            setError(`Saving failed: ${String(e)}`);
        }
    };

    return (
        <div>
            <Forms.FormTitle tag="h2">QuickCSS</Forms.FormTitle>
            <Switch
                label="Use QuickCSS"
                note="Applies the CSS below to Discord. Saved changes apply at once."
                checked={enabled}
                onChange={value => settings.setCore(QUICKCSS_SETTING, value)}
            />
            <Forms.FormField label="CSS" help="Ctrl+S (⌘S) saves." {...(error ? { error } : {})}>
                {({ id, describedBy }) => (
                    <TextArea
                        id={id}
                        aria-describedby={describedBy}
                        value={css ?? ""}
                        disabled={css === null}
                        placeholder={css === null ? "Loading…" : "/* Your CSS */"}
                        onChange={setCss}
                        onKeyDown={e => {
                            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                                e.preventDefault();
                                void save();
                            }
                        }}
                    />
                )}
            </Forms.FormField>
            <div className="vc-toolbar-row">
                <Button disabled={!dirty} onClick={() => void save()}>
                    Save
                </Button>
                <Button variant="secondary" disabled={!dirty} onClick={() => setCss(saved)}>
                    Discard changes
                </Button>
                <span className="vc-text-muted" role="status">
                    {dirty ? "Unsaved changes" : css === null ? "" : "Saved"}
                </span>
            </div>
        </div>
    );
}

/** A plain-text summary for bug reports. Contains versions and plugin state only. */
export function debugInfo(info: RuntimeInfo | undefined, statuses: PluginStatus[]): string {
    const lines = [`Vantacord ${VERSION}`];
    if (info)
        lines.push(
            `Discord ${info.discord.channel} ${info.discord.version}`,
            info.host === "web"
                ? `Browser: ${info.platform}`
                : `Electron ${info.electron}, Chrome ${info.chrome}, ${info.platform}`,
            `Compatibility: ${info.compatibility.level}${info.safeMode ? " (safe mode)" : ""}`,
        );
    lines.push(
        `Plugins running: ${
            statuses
                .filter(s => s.started)
                .map(s => s.name)
                .join(", ") || "none"
        }`,
    );
    const failed = statuses.filter(s => s.error);
    if (failed.length) lines.push(`Failed: ${failed.map(s => `${s.name} (${s.error})`).join("; ")}`);
    const unapplied = patchStatuses().filter(p => !p.applied.length);
    if (unapplied.length)
        lines.push(`Patches with no module: ${unapplied.map(p => `${p.plugin}: ${p.find}`).join("; ")}`);
    return lines.join("\n");
}

export function VantacordTab() {
    const { settings, manager } = useVantacord();
    const native = getNative();
    const info = React.useMemo(() => {
        try {
            return native?.runtime.getInfo();
        } catch {
            return undefined;
        }
    }, [native]);
    const statuses = manager?.status() ?? [];
    const settingsPlugin = manager?.definition("Settings");
    const text = debugInfo(info, statuses);

    return (
        <div>
            <Forms.FormTitle tag="h2">Vantacord</Forms.FormTitle>
            <Forms.FormSection title="General">
                {native && info?.host !== "web" && (
                    <Switch
                        label="Allow Discord's DevTools"
                        note="Lets Ctrl+Shift+I open Discord's developer tools. Takes effect after restarting Discord."
                        checked={settings.getCore(DEVTOOLS_SETTING, false)}
                        onChange={value => settings.setCore(DEVTOOLS_SETTING, value)}
                    />
                )}
                {native?.latestRelease && (
                    <Switch
                        label="Tell me when a new version is out"
                        note="Asks GitHub for the latest release each time Discord starts. Off by default. It never installs anything."
                        checked={settings.getCore(UPDATE_CHECK_SETTING, false)}
                        onChange={value => settings.setCore(UPDATE_CHECK_SETTING, value)}
                    />
                )}
                {native?.onUpdateNotice && (
                    <Switch
                        label="Install new versions automatically"
                        note="Asks GitHub every few hours, checks the download against Vantacord's signing key, and uses it the next time Discord starts. If the new version does not start, the old one comes back. Off by default. The injector app still updates with its own button."
                        checked={settings.getCore(AUTO_UPDATE_SETTING, false)}
                        onChange={value => settings.setCore(AUTO_UPDATE_SETTING, value)}
                    />
                )}
                {settingsPlugin && (
                    <ErrorBoundary what="Settings options">
                        <PluginSettings plugin={settingsPlugin} />
                    </ErrorBoundary>
                )}
                <Button variant="secondary" onClick={reloadDiscord}>
                    Reload Discord
                </Button>
            </Forms.FormSection>
            <ImportSection />
            <BackupsSection />
            <Forms.FormSection title="About">
                <pre className="vc-pre" aria-label="Version and diagnostics">
                    {text}
                </pre>
                <Button
                    variant="secondary"
                    size="small"
                    className="vc-mt8"
                    onClick={() =>
                        copyToClipboard(text).then(
                            () => showToast("Copied.", { type: "success" }),
                            () => showToast("Could not copy.", { type: "failure" }),
                        )
                    }
                >
                    Copy diagnostics
                </Button>
            </Forms.FormSection>
        </div>
    );
}

const TABS: { id: SettingsTab; label: string }[] = [
    { id: "plugins", label: "Plugins" },
    { id: "profiles", label: "Profiles" },
    { id: "quickcss", label: "QuickCSS" },
    { id: "health", label: "Health" },
    { id: "vantacord", label: "Vantacord" },
];

export function SettingsTabContent({ tab, plugin }: { tab: SettingsTab; plugin?: string }) {
    return (
        <ErrorBoundary what="This page">
            {tab === "plugins" ? (
                <PluginsTab {...(plugin ? { initialPlugin: plugin } : {})} />
            ) : tab === "profiles" ? (
                <ProfilesTab />
            ) : tab === "quickcss" ? (
                <QuickCssTab />
            ) : tab === "health" ? (
                <HealthTab />
            ) : (
                <VantacordTab />
            )}
        </ErrorBoundary>
    );
}

export const SETTINGS_LAYER = "settings";

/** Vantacord's own settings window: a modal dialog over Discord. */
export function SettingsWindow({
    initialTab,
    plugin,
    onClose,
}: {
    initialTab: SettingsTab;
    plugin?: string;
    onClose(): void;
}) {
    const [tab, setTab] = React.useState(initialTab);
    const [closing, close] = useClosing(onClose);
    const dialogRef = React.useRef<HTMLDivElement>(null);
    const titleId = React.useId();

    React.useEffect(() => {
        const previous = document.activeElement as HTMLElement | null;
        dialogRef.current?.querySelector<HTMLElement>("[aria-selected=true]")?.focus();
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.stopPropagation();
                close();
            }
        };
        document.addEventListener("keydown", onKey, true);
        return () => {
            document.removeEventListener("keydown", onKey, true);
            previous?.focus?.();
        };
    }, [close]);

    return (
        <div
            className="vc-backdrop"
            data-closing={closing || undefined}
            onMouseDown={e => e.target === e.currentTarget && close()}
        >
            <div ref={dialogRef} className="vc-modal" role="dialog" aria-modal="true" aria-labelledby={titleId}>
                <nav className="vc-nav" aria-label="Vantacord settings">
                    <h2 id={titleId} className="vc-title vc-nav-title">
                        Vantacord
                    </h2>
                    <div role="tablist" aria-orientation="vertical">
                        {TABS.map(t => (
                            <button
                                key={t.id}
                                type="button"
                                role="tab"
                                className="vc-nav-item"
                                aria-selected={tab === t.id}
                                style={{ width: "100%" }}
                                onClick={() => setTab(t.id)}
                            >
                                {t.label}
                            </button>
                        ))}
                    </div>
                </nav>
                <div className="vc-content" role="tabpanel">
                    <Button
                        variant="ghost"
                        size="small"
                        className="vc-close"
                        onClick={close}
                        aria-label="Close settings"
                    >
                        ✕
                    </Button>
                    <div key={tab} className="vc-tab-panel">
                        <SettingsTabContent tab={tab} {...(plugin && tab === initialTab ? { plugin } : {})} />
                    </div>
                </div>
            </div>
        </div>
    );
}

setSettingsOpener((tab, plugin) => {
    const close = () => removeLayer(SETTINGS_LAYER);
    setLayer(SETTINGS_LAYER, <SettingsWindow initialTab={tab} {...(plugin ? { plugin } : {})} onClose={close} />);
});
