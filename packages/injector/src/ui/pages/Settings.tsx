// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";

import { LOG_LEVELS } from "@vantacord/shared";

import type { InjectorSettings } from "../../types";
import type { PageProps } from "../App";
import { Notice, Page } from "../components";

export function SettingsPage({ snapshot, refresh }: PageProps) {
    const [message, setMessage] = useState<{ tone: "ok" | "bad" | "info"; text: string } | null>(null);
    const settings = snapshot.settings;

    const save = async (next: InjectorSettings) => {
        try {
            await window.vantacord.setSettings(next);
            setMessage({ tone: "ok", text: "Saved." });
        } catch (e) {
            setMessage({ tone: "bad", text: e instanceof Error ? e.message : String(e) });
        }
        await refresh();
    };

    const addPath = async () => {
        const result = await window.vantacord.addPath();
        setMessage({ tone: result.ok ? "ok" : "info", text: result.message });
        await refresh();
    };

    const removePath = async (path: string) => {
        await window.vantacord.removePath(path);
        await refresh();
    };

    return (
        <Page title="Settings" subtitle="Injector behavior. Plugin settings live inside Discord.">
            {message && <Notice tone={message.tone}>{message.text}</Notice>}
            <div className="card">
                <h2>Discord process</h2>
                <label className="toggle">
                    <input
                        type="checkbox"
                        checked={settings.closeDiscordAutomatically}
                        onChange={e => void save({ ...settings, closeDiscordAutomatically: e.target.checked })}
                    />
                    <span>
                        Close Discord automatically before changing it
                        <br />
                        <span className="muted">When off, operations stop and ask you to close Discord first.</span>
                    </span>
                </label>
                <label className="toggle">
                    <input
                        type="checkbox"
                        checked={settings.restartDiscordAfter}
                        onChange={e => void save({ ...settings, restartDiscordAfter: e.target.checked })}
                    />
                    <span>
                        Start Discord again afterwards
                        <br />
                        <span className="muted">Only when the injector closed it.</span>
                    </span>
                </label>
            </div>

            <div className="card">
                <h2>Installation folders added by hand</h2>
                {settings.manualPaths.length === 0 ? (
                    <p className="muted">
                        None. Add a folder when Discord is installed somewhere the injector does not look.
                    </p>
                ) : (
                    <table>
                        <tbody>
                            {settings.manualPaths.map(path => (
                                <tr key={path}>
                                    <td className="mono">{path}</td>
                                    <td style={{ width: 1 }}>
                                        <button className="danger" onClick={() => void removePath(path)}>
                                            Remove
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
                <div className="row" style={{ marginTop: 10 }}>
                    <button onClick={() => void addPath()}>Add folder…</button>
                </div>
            </div>

            <div className="card">
                <h2>Logging</h2>
                <div className="row">
                    <label htmlFor="log-level">Log level</label>
                    <select
                        id="log-level"
                        value={settings.logLevel}
                        onChange={e => {
                            const level = LOG_LEVELS.find(l => l === e.target.value);
                            if (level) void save({ ...settings, logLevel: level });
                        }}
                    >
                        {LOG_LEVELS.map(level => (
                            <option key={level} value={level}>
                                {level}
                            </option>
                        ))}
                    </select>
                    <button onClick={() => void window.vantacord.openFolder("logs")}>Open logs folder</button>
                </div>
            </div>
        </Page>
    );
}
