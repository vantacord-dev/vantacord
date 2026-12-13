// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";

import type { PluginInspection } from "../../api";
import type { PageProps } from "../App";
import { Empty, Notice, Page } from "../components";

export function Plugins({ snapshot, refresh }: PageProps) {
    const [query, setQuery] = useState("");
    const q = query.trim().toLowerCase();
    const plugins = snapshot.plugins.filter(
        p => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
    );
    const excluded = new Set(snapshot.settings.excludedPlugins);
    const [error, setError] = useState<string | null>(null);
    // Plugin selection is applied by the Build manager, which needs a source checkout.
    const canSelect = snapshot.repoRoot !== null;
    const setIncluded = async (name: string, include: boolean) => {
        setError(null);
        const next = new Set(excluded);
        if (include) next.delete(name);
        else next.add(name);
        try {
            await window.vantacord.setSettings({ ...snapshot.settings, excludedPlugins: [...next].sort() });
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        }
        await refresh();
    };
    const pending = snapshot.plugins.some(p => (p.included ?? true) === excluded.has(p.name));

    return (
        <Page
            title="Plugin catalog"
            subtitle="Every built-in plugin. Choose which go into your build here; turn them on or off inside Discord."
        >
            {error && <Notice tone="bad">{error}</Notice>}
            {canSelect && pending && (
                <Notice tone="info">
                    Your plugin choice differs from the deployed build. Build again to apply it.
                </Notice>
            )}
            <div className="row" style={{ marginBottom: 14 }}>
                <input
                    type="search"
                    placeholder="Search plugins"
                    aria-label="Search plugins"
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                />
                <span className="muted">
                    {plugins.length} of {snapshot.plugins.length}
                </span>
            </div>
            {snapshot.plugins.length === 0 ? (
                <Empty>
                    {snapshot.runtimeDeployed
                        ? "The deployed runtime does not include any plugins."
                        : "No runtime is deployed, so there are no plugins to list. Build and deploy one from the Build manager."}
                </Empty>
            ) : plugins.length === 0 ? (
                <Empty>No plugin matches “{query}”.</Empty>
            ) : (
                <table>
                    <thead>
                        <tr>
                            <th>Plugin</th>
                            <th>Description</th>
                            <th>Authors</th>
                            <th>In build</th>
                        </tr>
                    </thead>
                    <tbody>
                        {plugins.map(p => (
                            <tr key={p.name}>
                                <td>
                                    {p.name} {p.required && <span className="badge neutral">Required</span>}
                                </td>
                                <td>{p.description}</td>
                                <td>{p.authors.join(", ")}</td>
                                <td>
                                    {p.required ? (
                                        <span className="muted">Always</span>
                                    ) : canSelect ? (
                                        <input
                                            type="checkbox"
                                            aria-label={`Include ${p.name} in the build`}
                                            checked={!excluded.has(p.name)}
                                            onChange={e => void setIncluded(p.name, e.target.checked)}
                                        />
                                    ) : (
                                        <span className="muted">{(p.included ?? true) ? "Yes" : "No"}</span>
                                    )}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <UserPlugins snapshot={snapshot} refresh={refresh} />
        </Page>
    );
}

// PluginInstaller: review a plugin's source before it is copied into userplugins.
function UserPlugins({ snapshot, refresh }: PageProps) {
    const [review, setReview] = useState<PluginInspection | null>(null);
    const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
    const [busy, setBusy] = useState(false);

    const act = async (task: () => Promise<{ ok: boolean; message: string } | undefined>) => {
        setBusy(true);
        setResult(null);
        try {
            const r = await task();
            if (r) setResult(r);
            await refresh();
        } catch (e) {
            setResult({ ok: false, message: e instanceof Error ? e.message : String(e) });
        } finally {
            setBusy(false);
        }
    };
    const pick = (kind: "file" | "folder") =>
        act(async () => {
            const r = await window.vantacord.pickPlugin(kind);
            setReview("cancelled" in r ? null : r);
            return undefined;
        });

    return (
        <section style={{ marginTop: 24 }}>
            <h2>User plugins</h2>
            {!snapshot.repoRoot ? (
                <Empty>
                    Installing plugins needs a Vantacord source checkout, which compiles them into the runtime.
                </Empty>
            ) : (
                <>
                    <div className="row" style={{ marginBottom: 14 }}>
                        <button disabled={busy} onClick={() => void pick("folder")}>
                            Install from folder…
                        </button>
                        <button disabled={busy} onClick={() => void pick("file")}>
                            Install from file…
                        </button>
                    </div>
                    {result && <Notice tone={result.ok ? "ok" : "bad"}>{result.message}</Notice>}
                    {review && (
                        <div className="card">
                            <Notice tone="warn">
                                A plugin runs inside Discord with the same access as Vantacord: it can read your
                                messages and act as you. Only install it if you trust whoever wrote it and have read the
                                code below. Vantacord does not check plugins for safety.
                            </Notice>
                            <h3>
                                {review.id}{" "}
                                {review.alreadyInstalled && (
                                    <span className="badge warn">Replaces the installed copy</span>
                                )}
                            </h3>
                            {review.warnings.length > 0 && (
                                <ul>
                                    {review.warnings.map(w => (
                                        <li key={w}>{w}</li>
                                    ))}
                                </ul>
                            )}
                            {review.files.map(f => (
                                <details key={f.path} open={review.files.length === 1}>
                                    <summary>
                                        {f.path} <span className="muted">({f.size} bytes)</span>
                                    </summary>
                                    <pre className="source">{f.source}</pre>
                                </details>
                            ))}
                            <div className="row">
                                <button
                                    className="primary"
                                    disabled={busy}
                                    onClick={() =>
                                        void act(async () => (setReview(null), window.vantacord.installPlugin()))
                                    }
                                >
                                    I trust this plugin: install it
                                </button>
                                <button disabled={busy} onClick={() => setReview(null)}>
                                    Cancel
                                </button>
                            </div>
                        </div>
                    )}
                    {snapshot.userPlugins.length === 0 ? (
                        <Empty>No user plugins installed.</Empty>
                    ) : (
                        <table>
                            <tbody>
                                {snapshot.userPlugins.map(id => (
                                    <tr key={id}>
                                        <td>{id}</td>
                                        <td style={{ textAlign: "right" }}>
                                            <button
                                                disabled={busy}
                                                onClick={() => void act(() => window.vantacord.uninstallPlugin(id))}
                                            >
                                                Remove
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                    <p className="muted">Changes take effect after the next build in the Build manager.</p>
                </>
            )}
        </section>
    );
}
