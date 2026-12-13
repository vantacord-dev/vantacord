// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's settings: the Plugins, QuickCSS and Vantacord tabs, shown in Vantacord's own window
// (openSettings) and, when the Settings plugin's patch applies, inside Discord's settings.

import type { RuntimeInfo } from "@vantacord/shared";
import { IPC_LIMITS, VERSION } from "@vantacord/shared";

import { copyToClipboard } from "../api/utils";
import { getNative } from "../core/native";
import { patchStatuses } from "../core/patcher/source";
import type { PluginStatus } from "../core/plugins";
import { QUICKCSS_SETTING } from "../core/quickcss";
import type { SettingsTab } from "../core/ui";
import { removeLayer, setLayer, setSettingsOpener, useVantacord } from "../core/ui";
import { React } from "../core/ui/react";
import { showToast } from "../core/toast";
import { PluginCard } from "./PluginCard";
import { hasSettings, PluginSettings } from "./PluginSettings";
import { Button, ErrorBoundary, Forms, Select, Switch, TextArea, TextInput, useClosing } from "./ui";

export const DEVTOOLS_SETTING = "enableDevTools";

type Filter = "all" | "enabled" | "disabled" | "failed";

const FILTERS: { label: string; value: Filter }[] = [
    { label: "All plugins", value: "all" },
    { label: "Enabled", value: "enabled" },
    { label: "Disabled", value: "disabled" },
    { label: "Failed", value: "failed" },
];

/** Search by name, description or author; every word must match. */
export function matchesSearch(status: PluginStatus, query: string): boolean {
    const haystack = `${status.name} ${status.description} ${status.authors.join(" ")}`.toLowerCase();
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
    const needReload = statuses.filter(s => s.restartNeeded);
    return (
        <div>
            <Forms.FormTitle tag="h2">Plugins</Forms.FormTitle>
            {needReload.length > 0 && (
                <div className="vc-banner" role="status">
                    <span>Reload Discord to apply changes to {needReload.map(s => s.name).join(", ")}.</span>
                    <Button size="small" onClick={reloadDiscord}>
                        Reload
                    </Button>
                </div>
            )}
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
                {settingsPlugin && (
                    <ErrorBoundary what="Settings options">
                        <PluginSettings plugin={settingsPlugin} />
                    </ErrorBoundary>
                )}
                <Button variant="secondary" onClick={reloadDiscord}>
                    Reload Discord
                </Button>
            </Forms.FormSection>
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
    { id: "quickcss", label: "QuickCSS" },
    { id: "vantacord", label: "Vantacord" },
];

export function SettingsTabContent({ tab, plugin }: { tab: SettingsTab; plugin?: string }) {
    return (
        <ErrorBoundary what="This page">
            {tab === "plugins" ? (
                <PluginsTab {...(plugin ? { initialPlugin: plugin } : {})} />
            ) : tab === "quickcss" ? (
                <QuickCssTab />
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
