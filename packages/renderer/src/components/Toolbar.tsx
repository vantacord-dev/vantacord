// SPDX-License-Identifier: GPL-3.0-or-later

// The floating toolbar: opens Vantacord's settings and a quick-toggle panel for plugins.

import type { PluginDefinition, SettingValue } from "../api/types";
import { OptionType } from "../api/types";
import { activeSettings } from "../core/settings";
import { openSettings, useVantacord } from "../core/ui";
import { React } from "../core/ui/react";
import { showToast } from "../core/toast";
import { labelFor } from "./PluginSettings";
import { matchesSearch } from "./SettingsSection";
import { Button, EXIT_MS, prefersReducedMotion, Switch, TextInput } from "./ui";

export type ToolbarCorner = "bottom-right" | "bottom-left" | "top-right" | "top-left";

export function GearIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
            <path d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.4-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" />
        </svg>
    );
}

export function TogglesIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
            <path d="M7 7h10a3 3 0 0 1 0 6H7a3 3 0 0 1 0-6zm10 1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM7 15h10a3 3 0 0 1 0 6H7a3 3 0 0 1 0-6zm0 1.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />
        </svg>
    );
}

export function GripIcon() {
    return (
        <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
            <path d="M9 5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM9 10.5a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zM9 16a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3zm6 0a1.5 1.5 0 1 1 0 3 1.5 1.5 0 0 1 0-3z" />
        </svg>
    );
}

/** How far the user dragged the dock away from its corner, in pixels (toward the middle of the window). */
export interface DockOffset {
    x: number;
    y: number;
}
const OFFSET_KEY = "toolbarOffset";
const KEY_STEP = 16;

export function readOffset(value: unknown): DockOffset {
    const v = value as Partial<DockOffset> | null;
    const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.max(0, n) : 0);
    return { x: num(v?.x), y: num(v?.y) };
}

/** The dock's position style: the corner's own margins plus the offset, kept inside the window. */
export function dockStyle(corner: ToolbarCorner, offset: DockOffset, width: number, height: number) {
    const [vertical, horizontal] = corner.split("-") as ["top" | "bottom", "left" | "right"];
    const x = Math.min(offset.x, Math.max(0, width - 120));
    const y = Math.min(offset.y, Math.max(0, height - 100));
    return { [horizontal]: 16 + x, [vertical]: (vertical === "top" ? 40 : 16) + y };
}

/** Switches for every plugin the user can turn on or off, with search. */
/** A plugin's on/off settings, which the quick panel can show as switches. */
function switchKeys(plugin: PluginDefinition | undefined): string[] {
    return Object.entries(plugin?.settings ?? {})
        .filter(([, def]) => def.type === OptionType.BOOLEAN)
        .map(([key]) => key);
}

function QuickOptions({ plugin, keys }: { plugin: PluginDefinition; keys: string[] }) {
    const { settings } = useVantacord();
    const values = settings.pluginSettings(plugin.name, plugin.settings ?? {}) as Record<
        string,
        SettingValue | undefined
    >;
    return (
        <ul className="vc-list vc-quick-options" aria-label={`${plugin.name} options`}>
            {keys.map(key => (
                <li key={key}>
                    <Switch
                        label={labelFor(key)}
                        checked={values[key] === true}
                        onChange={value => {
                            values[key] = value;
                        }}
                    />
                </li>
            ))}
        </ul>
    );
}

export function QuickToggles({ id, closing }: { id: string; closing?: boolean }) {
    const { manager } = useVantacord();
    const [query, setQuery] = React.useState("");
    const [open, setOpen] = React.useState<string | null>(null);
    if (!manager) return null;
    const plugins = manager
        .status()
        .filter(s => !s.required && matchesSearch(s, query))
        .sort((a, b) => a.name.localeCompare(b.name));
    return (
        <div
            id={id}
            className="vc-popover"
            role="dialog"
            aria-label="Quick plugin toggles"
            data-closing={closing || undefined}
        >
            <TextInput
                type="search"
                aria-label="Search plugins"
                placeholder="Search"
                value={query}
                onChange={setQuery}
                className="vc-mb8"
            />
            {plugins.length === 0 ? (
                <p className="vc-text-muted">No plugins match.</p>
            ) : (
                <ul className="vc-list">
                    {plugins.map(s => {
                        const plugin = manager.definition(s.name);
                        const keys = switchKeys(plugin);
                        return (
                            <li key={s.name}>
                                <div className="vc-quick-row">
                                    <Switch
                                        label={s.restartNeeded ? `${s.name} (reload needed)` : s.name}
                                        checked={s.enabled}
                                        onChange={enabled =>
                                            void manager.setEnabled(s.name, enabled).then(result => {
                                                if (result.error)
                                                    showToast(`${s.name}: ${result.error}`, { type: "failure" });
                                                else if (result.restartNeeded)
                                                    showToast(`Reload Discord to apply ${s.name}.`);
                                            })
                                        }
                                    />
                                    {keys.length > 0 && (
                                        <Button
                                            variant="ghost"
                                            size="small"
                                            aria-expanded={open === s.name}
                                            aria-label={`${s.name} options`}
                                            onClick={() => setOpen(open === s.name ? null : s.name)}
                                        >
                                            {open === s.name ? "Hide" : "Options"}
                                        </Button>
                                    )}
                                </div>
                                {open === s.name && plugin && <QuickOptions plugin={plugin} keys={keys} />}
                            </li>
                        );
                    })}
                </ul>
            )}
        </div>
    );
}

export function Toolbar({ corner }: { corner: ToolbarCorner }) {
    const [open, setOpenState] = React.useState(false);
    const [closing, setClosing] = React.useState(false);
    const panelId = React.useId();
    const rootRef = React.useRef<HTMLDivElement>(null);
    const [offset, setOffset] = React.useState(() => readOffset(activeSettings().getCore(OFFSET_KEY, {})));
    const drag = React.useRef<{ px: number; py: number; start: DockOffset } | null>(null);
    const [right, bottom] = [corner.endsWith("right"), corner.startsWith("bottom")];
    const save = (next: DockOffset) => {
        setOffset(next);
        activeSettings().setCore(OFFSET_KEY, { ...next });
    };
    // Pointer moves change the offset in the direction away from the dock's corner.
    const moved = (start: DockOffset, dx: number, dy: number): DockOffset =>
        readOffset({ x: start.x + (right ? -dx : dx), y: start.y + (bottom ? -dy : dy) });
    // Closing plays the popover's exit animation first (instant with reduced motion).
    const setOpen = React.useCallback((next: boolean | ((open: boolean) => boolean)) => {
        setOpenState(current => {
            const want = typeof next === "function" ? next(current) : next;
            if (want || !current || prefersReducedMotion()) {
                setClosing(false);
                return want;
            }
            setClosing(true);
            return current;
        });
    }, []);
    React.useEffect(() => {
        if (!closing) return;
        const timer = setTimeout(() => {
            setClosing(false);
            setOpenState(false);
        }, EXIT_MS);
        return () => clearTimeout(timer);
    }, [closing]);

    React.useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
        const onDown = (e: MouseEvent) => !rootRef.current?.contains(e.target as Node) && setOpen(false);
        document.addEventListener("keydown", onKey);
        document.addEventListener("mousedown", onDown);
        return () => {
            document.removeEventListener("keydown", onKey);
            document.removeEventListener("mousedown", onDown);
        };
    }, [open, setOpen]);

    return (
        <div
            ref={rootRef}
            className="vc-dock"
            data-corner={corner}
            style={dockStyle(corner, offset, window.innerWidth, window.innerHeight)}
        >
            {open && <QuickToggles id={panelId} closing={closing} />}
            <div className="vc-dock-buttons" role="toolbar" aria-label="Vantacord">
                <button
                    type="button"
                    className="vc-icon-button vc-dock-grip"
                    aria-label="Move toolbar"
                    title="Drag to move (arrow keys work too). Double-click to put it back."
                    onPointerDown={e => {
                        e.currentTarget.setPointerCapture(e.pointerId);
                        drag.current = { px: e.clientX, py: e.clientY, start: offset };
                    }}
                    onPointerMove={e => {
                        const d = drag.current;
                        if (d) setOffset(moved(d.start, e.clientX - d.px, e.clientY - d.py));
                    }}
                    onPointerUp={e => {
                        const d = drag.current;
                        drag.current = null;
                        if (d) save(moved(d.start, e.clientX - d.px, e.clientY - d.py));
                    }}
                    onPointerCancel={() => (drag.current = null)}
                    onDoubleClick={() => save({ x: 0, y: 0 })}
                    onKeyDown={e => {
                        const step: Record<string, [number, number]> = {
                            ArrowLeft: [-KEY_STEP, 0],
                            ArrowRight: [KEY_STEP, 0],
                            ArrowUp: [0, -KEY_STEP],
                            ArrowDown: [0, KEY_STEP],
                        };
                        const d = step[e.key];
                        if (!d) return;
                        e.preventDefault();
                        save(moved(offset, d[0], d[1]));
                    }}
                >
                    <GripIcon />
                </button>
                <button
                    type="button"
                    className="vc-icon-button"
                    aria-label="Quick plugin toggles"
                    aria-expanded={open && !closing}
                    aria-controls={open ? panelId : undefined}
                    title="Quick plugin toggles"
                    onClick={() => setOpen(!(open && !closing))}
                >
                    <TogglesIcon />
                </button>
                <button
                    type="button"
                    className="vc-icon-button"
                    aria-label="Vantacord settings"
                    title="Vantacord settings"
                    onClick={() => {
                        setOpen(false);
                        openSettings();
                    }}
                >
                    <GearIcon />
                </button>
            </div>
        </div>
    );
}
