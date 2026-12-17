// SPDX-License-Identifier: GPL-3.0-or-later

import { useCallback, useEffect, useState } from "react";

import type { LogEntry } from "@vantacord/shared";

import type { BuildEvent, Snapshot } from "../api";
import { Notice } from "./components";
import { About } from "./pages/About";
import { BuildPage } from "./pages/Build";
import { Dashboard } from "./pages/Dashboard";
import { Installations } from "./pages/Installations";
import { Logs } from "./pages/Logs";
import { Plugins } from "./pages/Plugins";
import { SettingsPage } from "./pages/Settings";

const PAGES = [
    ["dashboard", "Dashboard"],
    ["installations", "Installations"],
    ["plugins", "Plugin catalog"],
    ["build", "Build manager"],
    ["settings", "Settings"],
    ["logs", "Logs"],
    ["about", "About"],
] as const;

type PageId = (typeof PAGES)[number][0];

function currentPage(): PageId {
    const id = location.hash.replace(/^#\/?/, "");
    return PAGES.find(([page]) => page === id)?.[0] ?? "dashboard";
}

export interface BuildState {
    output: string;
    running: boolean;
    result: Extract<BuildEvent, { type: "done" }> | null;
}

export interface PageProps {
    snapshot: Snapshot;
    refresh: () => Promise<void>;
}

// Opened in the default browser by the main process (only https links are allowed out).
const GITHUB_URL = "https://github.com/vantacord/vantacord";
// shortcut: empty until the project has a Discord invite; the button stays disabled until then.
const DISCORD_URL = "";

const MAX_LOGS = 2000;
const MAX_BUILD_OUTPUT = 200_000;

export function App() {
    const [page, setPage] = useState<PageId>(currentPage);
    const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [build, setBuild] = useState<BuildState>({ output: "", running: false, result: null });

    const refresh = useCallback(async () => {
        try {
            setSnapshot(await window.vantacord.snapshot());
            setError(null);
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
    }, []);

    useEffect(() => {
        const onHash = () => setPage(currentPage());
        window.addEventListener("hashchange", onHash);
        void refresh();
        void window.vantacord.logs().then(setLogs);
        const stopLog = window.vantacord.onLog(entry => setLogs(prev => [...prev, entry].slice(-MAX_LOGS)));
        const stopBuild = window.vantacord.onBuild(event =>
            setBuild(prev =>
                event.type === "output"
                    ? { ...prev, running: true, output: (prev.output + event.text).slice(-MAX_BUILD_OUTPUT) }
                    : { ...prev, running: false, result: event },
            ),
        );
        // Discord can be started or closed outside the injector; keep the process list current.
        const timer = setInterval(() => void refresh(), 10_000);
        return () => {
            window.removeEventListener("hashchange", onHash);
            stopLog();
            stopBuild();
            clearInterval(timer);
        };
    }, [refresh]);

    const startBuild = async (mode: "development" | "production") => {
        setBuild({ output: "", running: true, result: null });
        const result = await window.vantacord
            .build(mode)
            .catch((e: unknown) => ({ ok: false, message: e instanceof Error ? e.message : String(e) }));
        setBuild(prev =>
            prev.result
                ? prev
                : {
                      ...prev,
                      running: false,
                      result: { type: "done", ok: result.ok, code: null, deployed: false, message: result.message },
                  },
        );
        await refresh();
    };

    let content;
    if (!snapshot)
        content = error ? (
            <Notice tone="bad">Could not load the injector state: {error}</Notice>
        ) : (
            <p className="muted">Loading…</p>
        );
    else {
        const props: PageProps = { snapshot, refresh };
        switch (page) {
            case "dashboard":
                content = <Dashboard {...props} />;
                break;
            case "installations":
                content = <Installations {...props} />;
                break;
            case "plugins":
                content = <Plugins {...props} />;
                break;
            case "build":
                content = <BuildPage {...props} build={build} start={startBuild} />;
                break;
            case "settings":
                content = <SettingsPage {...props} />;
                break;
            case "logs":
                content = <Logs entries={logs} clear={() => setLogs([])} />;
                break;
            case "about":
                content = <About {...props} />;
                break;
        }
    }

    return (
        <div className="shell">
            <nav className="sidebar" aria-label="Sections">
                <div className="brand">
                    <img src="./icon.png" alt="" />
                    <span>Vantacord</span>
                </div>
                {PAGES.map(([id, label]) => (
                    <a
                        key={id}
                        href={`#/${id}`}
                        className={`nav-link${page === id ? " active" : ""}`}
                        aria-current={page === id ? "page" : undefined}
                    >
                        {label}
                    </a>
                ))}
                <div className="footer">
                    <div className="links">
                        <a className="link-button" href={GITHUB_URL} target="_blank" rel="noreferrer">
                            GitHub
                        </a>
                        {DISCORD_URL ? (
                            <a className="link-button" href={DISCORD_URL} target="_blank" rel="noreferrer">
                                Discord
                            </a>
                        ) : (
                            <button className="link-button" disabled title="Invite link coming soon">
                                Discord
                            </button>
                        )}
                    </div>
                    Injector {snapshot?.version ?? ""}
                </div>
            </nav>
            <main>
                {error && snapshot && <Notice tone="bad">Refresh failed: {error}</Notice>}
                {content}
            </main>
        </div>
    );
}
