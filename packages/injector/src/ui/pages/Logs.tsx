// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";

import type { LogEntry, LogLevel } from "@vantacord/shared";
import { LOG_LEVELS } from "@vantacord/shared";

import { Empty, Page } from "../components";

const RANK: Record<LogLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };

function dataText(data: unknown[]): string {
    return data.length ? " " + data.map(d => (typeof d === "string" ? d : JSON.stringify(d))).join(" ") : "";
}

export function Logs({ entries, clear }: { entries: LogEntry[]; clear: () => void }) {
    const [level, setLevel] = useState<LogLevel>("debug");
    const [query, setQuery] = useState("");
    const q = query.trim().toLowerCase();
    const shown = entries.filter(
        e =>
            RANK[e.level] >= RANK[level] &&
            (!q || `${e.scope} ${e.message}${dataText(e.data)}`.toLowerCase().includes(q)),
    );

    return (
        <Page
            title="Logs"
            subtitle="What the injector did this session. Tokens and API keys are redacted before they are logged."
        >
            <div className="row" style={{ marginBottom: 12 }}>
                <label htmlFor="log-filter">Minimum level</label>
                <select
                    id="log-filter"
                    value={level}
                    onChange={e => setLevel(LOG_LEVELS.find(l => l === e.target.value) ?? "debug")}
                >
                    {LOG_LEVELS.map(l => (
                        <option key={l} value={l}>
                            {l}
                        </option>
                    ))}
                </select>
                <input
                    type="search"
                    placeholder="Filter"
                    aria-label="Filter logs"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                />
                <button onClick={clear}>Clear view</button>
                <button onClick={() => void window.vantacord.openFolder("logs")}>Open log files</button>
            </div>
            <div className="console" role="log" aria-label="Log entries">
                {shown.length === 0 ? (
                    <Empty>No log entries{entries.length ? " match the filter" : " yet"}.</Empty>
                ) : (
                    shown.map((e, index) => (
                        <div key={`${e.time}-${index}`} className={`log-line ${e.level}`}>
                            <span className="muted">{new Date(e.time).toLocaleTimeString()} </span>
                            <span className="level">{e.level.toUpperCase()}</span>
                            <span className="muted">[{e.scope}] </span>
                            {e.message}
                            {dataText(e.data)}
                        </div>
                    ))
                )}
            </div>
        </Page>
    );
}
