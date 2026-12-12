// SPDX-License-Identifier: GPL-3.0-or-later

import { LICENSE } from "@vantacord/shared";

import type { PageProps } from "../App";
import { Page } from "../components";

export function About({ snapshot }: PageProps) {
    return (
        <Page title="About" subtitle="Vantacord is an open-source Discord desktop client modification.">
            <div className="card">
                <table>
                    <tbody>
                        <tr>
                            <th>Version</th>
                            <td className="mono">{snapshot.version}</td>
                        </tr>
                        <tr>
                            <th>Platform</th>
                            <td className="mono">{snapshot.platform}</td>
                        </tr>
                        <tr>
                            <th>License</th>
                            <td>{LICENSE}. You may use, study, change and share it under the terms of the GNU GPL.</td>
                        </tr>
                    </tbody>
                </table>
            </div>
            <div className="card">
                <h2>What the injector does to Discord</h2>
                <ul>
                    <li>
                        Backs up Discord&apos;s original app archive, with a SHA-256 hash, before changing anything.
                    </li>
                    <li>Renames that archive to _app.asar and puts a small loader in its place.</li>
                    <li>
                        The loader starts Vantacord from your data folder, and starts Discord unmodified if Vantacord is
                        missing or fails.
                    </li>
                    <li>Uninstall puts the original archive back. Every step is undone if a later one fails.</li>
                </ul>
            </div>
            <div className="card">
                <h2>What it never does</h2>
                <ul>
                    <li>Read, copy or send your Discord token, passwords, cookies or other apps&apos; data.</li>
                    <li>Send telemetry or contact any server. The injector works offline.</li>
                    <li>Delete files it did not create. Damaged files are moved to a quarantine folder instead.</li>
                </ul>
            </div>
            <div className="card">
                <h2>Disclaimer</h2>
                <p>
                    Client modifications are against Discord&apos;s Terms of Service. Vantacord is not affiliated with
                    or endorsed by Discord Inc. Use it at your own risk.
                </p>
                <p className="muted">
                    Design informed by studying the open-source Vencord and Equicord projects (GPL-3.0). See
                    ASSUMPTIONS.md for attribution details.
                </p>
            </div>
        </Page>
    );
}
