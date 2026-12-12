// SPDX-License-Identifier: GPL-3.0-or-later

import { useState } from "react";

import type { PageProps } from "../App";
import { Empty, Page } from "../components";

export function Plugins({ snapshot }: PageProps) {
    const [query, setQuery] = useState("");
    const q = query.trim().toLowerCase();
    const plugins = snapshot.plugins.filter(
        p => !q || p.name.toLowerCase().includes(q) || p.description.toLowerCase().includes(q),
    );

    return (
        <Page
            title="Plugin catalog"
            subtitle="Plugins included in the deployed Vantacord runtime. Turn them on or off inside Discord."
        >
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
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </Page>
    );
}
