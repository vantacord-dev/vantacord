// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";

import type { PageProps } from "../App";
import { Notice, Page, StatusBadge } from "../components";

export function Dashboard({ snapshot, refresh }: PageProps) {
    const { installations, processes } = snapshot;
    const installed = installations.filter(i => i.status === "installed" || i.status === "outdated").length;
    const attention = installations.filter(
        i => i.status === "repair-required" || i.status === "corrupt" || i.status === "outdated",
    );

    return (
        <Page title="Dashboard" subtitle="Overview of your Discord installations and Vantacord.">
            <div className="grid">
                <div className="card stat">
                    <div className="value">{installations.length}</div>
                    <div className="label">Discord installations found</div>
                </div>
                <div className="card stat">
                    <div className="value">{installed}</div>
                    <div className="label">With Vantacord installed</div>
                </div>
                <div className="card stat">
                    <div className="value">{processes.length ? new Set(processes.map(p => p.channel)).size : 0}</div>
                    <div className="label">Discord clients running</div>
                </div>
                <div className="card stat">
                    <div className="value">{snapshot.runtimeDeployed ? "Ready" : "None"}</div>
                    <div className="label">Runtime in data folder</div>
                </div>
            </div>

            <UpdateCard />

            {!snapshot.runtimeDeployed && (
                <Notice tone="warn">
                    No Vantacord runtime is deployed yet. Installing puts the loader in place, and Discord keeps
                    starting unmodified until a runtime is built and deployed from the Build manager.
                </Notice>
            )}

            {attention.map(i => (
                <Notice key={i.id} tone={i.status === "outdated" ? "info" : "warn"}>
                    <strong>{i.name}:</strong> {i.reason} <a href="#/installations">Open installations</a>
                </Notice>
            ))}

            <div className="card">
                <div className="row spread">
                    <h2>Installations</h2>
                    <button onClick={() => void refresh()}>Refresh</button>
                </div>
                {installations.length === 0 ? (
                    <p className="muted">
                        No Discord installation was found automatically. Add one by hand on the{" "}
                        <a href="#/settings">Settings</a> page.
                    </p>
                ) : (
                    <table>
                        <thead>
                            <tr>
                                <th>Client</th>
                                <th>Discord</th>
                                <th>Status</th>
                                <th>Running</th>
                            </tr>
                        </thead>
                        <tbody>
                            {installations.map(i => (
                                <tr key={i.id}>
                                    <td>{i.name}</td>
                                    <td className="mono">{i.discordVersion ?? "unknown"}</td>
                                    <td>
                                        <StatusBadge status={i.status} />
                                    </td>
                                    <td>{processes.some(p => p.channel === i.channel) ? "Yes" : "No"}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>

            <div className="card">
                <h2>Data folder</h2>
                <p className="mono">{snapshot.dataDir}</p>
                <div className="row">
                    <button onClick={() => void window.vantacord.openFolder("data")}>Open data folder</button>
                    <button onClick={() => void window.vantacord.openFolder("backups")}>Open backups</button>
                </div>
            </div>
        </Page>
    );
}

/** Checks GitHub for a newer signed release when clicked, and installs it on a second click. */
function UpdateCard() {
    const [busy, setBusy] = useState<"check" | "install" | null>(null);
    const [result, setResult] = useState<{ ok: boolean; message: string; newer?: boolean } | null>(null);
    const run = async (what: "check" | "install") => {
        setBusy(what);
        try {
            setResult(await (what === "check" ? window.vantacord.checkUpdate() : window.vantacord.installUpdate()));
        } finally {
            setBusy(null);
        }
    };
    return (
        <div className="card">
            <div className="row spread">
                <h2>Updates</h2>
                <div className="row">
                    <button disabled={!!busy} onClick={() => void run("check")}>
                        {busy === "check" ? "Checking…" : "Check for updates"}
                    </button>
                    {result?.ok && result.newer && (
                        <button disabled={!!busy} onClick={() => void run("install")}>
                            {busy === "install" ? "Updating…" : "Update now"}
                        </button>
                    )}
                </div>
            </div>
            <p className="muted">
                Asks GitHub for the latest release only when you click. Its signature and every file's SHA-256 are
                checked before anything is installed, and your settings are kept.
            </p>
            {result && <Notice tone={result.ok ? (result.newer ? "info" : "ok") : "bad"}>{result.message}</Notice>}
        </div>
    );
}
