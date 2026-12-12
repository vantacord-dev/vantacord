// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useRef, useState } from "react";

import type { BuildState, PageProps } from "../App";
import { Notice, Page } from "../components";

export function BuildPage({
    snapshot,
    build,
    start,
}: PageProps & { build: BuildState; start: (mode: "development" | "production") => Promise<void> }) {
    const [mode, setMode] = useState<"development" | "production">("production");
    const consoleRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        const el = consoleRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [build.output]);

    if (!snapshot.repoRoot)
        return (
            <Page title="Build manager" subtitle="Build Vantacord from source.">
                <Notice tone="info">
                    The build manager needs a Vantacord source checkout. This injector is not running from one, so it
                    uses the runtime that shipped with it.
                </Notice>
            </Page>
        );

    const running = build.running || snapshot.building;
    return (
        <Page
            title="Build manager"
            subtitle="Build Vantacord from your source checkout and deploy the runtime to the data folder."
        >
            <div className="card">
                <p>
                    Source checkout: <span className="mono">{snapshot.repoRoot}</span>
                </p>
                <div className="row">
                    <label htmlFor="build-mode">Mode</label>
                    <select
                        id="build-mode"
                        value={mode}
                        onChange={e => setMode(e.target.value === "development" ? "development" : "production")}
                        disabled={running}
                    >
                        <option value="production">Production (minified)</option>
                        <option value="development">Development</option>
                    </select>
                    <button className="primary" disabled={running} onClick={() => void start(mode)}>
                        {running ? "Building…" : "Build"}
                    </button>
                    <button disabled={!running} onClick={() => void window.vantacord.cancelBuild()}>
                        Cancel
                    </button>
                </div>
                <p className="muted">Discord picks up a new runtime the next time it starts.</p>
            </div>
            {build.result && <Notice tone={build.result.ok ? "ok" : "bad"}>{build.result.message}</Notice>}
            <div className="console" ref={consoleRef} aria-label="Build output" role="log">
                {build.output || <span className="muted">Build output appears here.</span>}
            </div>
        </Page>
    );
}
