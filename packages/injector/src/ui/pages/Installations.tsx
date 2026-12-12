// SPDX-License-Identifier: GPL-3.0-or-later

import { useEffect, useState } from "react";

import type { UiOperation } from "../../api";
import type { BackupInfo, InstallationInfo, OperationResult } from "../../types";
import type { PageProps } from "../App";
import { CompatBadge, Empty, Notice, Page, StatusBadge } from "../components";

const ACTIONS: Record<InstallationInfo["status"], UiOperation[]> = {
    clean: ["install", "backup"],
    installed: ["verify", "uninstall", "backup"],
    outdated: ["update", "verify", "uninstall"],
    "repair-required": ["repair", "verify", "uninstall"],
    corrupt: ["repair", "verify"],
    unsupported: ["verify"],
};

const LABELS: Record<UiOperation, string> = {
    install: "Install",
    update: "Update",
    uninstall: "Uninstall",
    repair: "Repair",
    verify: "Verify",
    backup: "Back up now",
};

const CONFIRM: Partial<Record<UiOperation, string>> = {
    uninstall: "Remove Vantacord from this installation and restore Discord's original files?",
};

function InstallationCard({
    installation,
    running,
    refresh,
}: {
    installation: InstallationInfo;
    running: boolean;
    refresh: () => Promise<void>;
}) {
    const [busy, setBusy] = useState<string | null>(null);
    const [step, setStep] = useState<string | null>(null);
    const [result, setResult] = useState<OperationResult | null>(null);
    const [message, setMessage] = useState<string | null>(null);
    const [backups, setBackups] = useState<BackupInfo[] | null>(null);

    useEffect(
        () =>
            window.vantacord.onProgress(event => {
                if (event.installId === installation.id) setStep(event.step);
            }),
        [installation.id],
    );

    const act = async (label: string, task: () => Promise<void>) => {
        setBusy(label);
        setStep(null);
        setMessage(null);
        try {
            await task();
        } catch (e) {
            setMessage(e instanceof Error ? e.message : String(e));
        } finally {
            setBusy(null);
            setStep(null);
            await refresh();
        }
    };

    const runOperation = (operation: UiOperation) => {
        const question = CONFIRM[operation];
        if (question && !window.confirm(question)) return;
        void act(operation, async () => {
            setResult(await window.vantacord.operation(operation, installation.id));
            if (backups) setBackups(await window.vantacord.backups(installation.id));
        });
    };

    const restore = (backup: BackupInfo) => {
        if (
            !window.confirm(
                `Restore backup ${backup.id}? The current archive is moved to the quarantine folder, not deleted.`,
            )
        )
            return;
        void act("restore", async () => {
            setResult(await window.vantacord.restore(installation.id, backup.id));
        });
    };

    const toggleDiscord = (action: "close" | "start") =>
        void act(action, async () => {
            const outcome =
                action === "close" && installation.channel
                    ? await window.vantacord.closeDiscord(installation.channel)
                    : await window.vantacord.startDiscord(installation.id);
            setMessage(outcome.message);
        });

    return (
        <div className="card">
            <div className="row spread">
                <div className="row">
                    <h2 style={{ margin: 0 }}>{installation.name}</h2>
                    <StatusBadge status={installation.status} />
                    <CompatBadge value={installation.compatibility} />
                    {installation.source === "manual" && <span className="badge neutral">Added by hand</span>}
                </div>
                <div className="row">
                    {running ? (
                        <button disabled={!!busy || !installation.channel} onClick={() => toggleDiscord("close")}>
                            Close Discord
                        </button>
                    ) : (
                        <button disabled={!!busy || !installation.channel} onClick={() => toggleDiscord("start")}>
                            Start Discord
                        </button>
                    )}
                </div>
            </div>
            <p>{installation.reason}</p>
            <table>
                <tbody>
                    <tr>
                        <th>Discord version</th>
                        <td className="mono">{installation.discordVersion ?? "unknown"}</td>
                    </tr>
                    <tr>
                        <th>Vantacord version</th>
                        <td className="mono">{installation.vantacordVersion ?? "not installed"}</td>
                    </tr>
                    <tr>
                        <th>Resources folder</th>
                        <td className="mono">{installation.resourcesDir}</td>
                    </tr>
                    <tr>
                        <th>Running</th>
                        <td>{running ? "Yes. Close it before changing the installation." : "No"}</td>
                    </tr>
                </tbody>
            </table>
            <div className="row" style={{ marginTop: 12 }}>
                {ACTIONS[installation.status].map((operation, index) => (
                    <button
                        key={operation}
                        className={
                            index === 0 && operation !== "verify"
                                ? "primary"
                                : operation === "uninstall"
                                  ? "danger"
                                  : ""
                        }
                        disabled={!!busy}
                        onClick={() => runOperation(operation)}
                    >
                        {busy === operation ? "Working…" : LABELS[operation]}
                    </button>
                ))}
                <button
                    disabled={!!busy}
                    onClick={() =>
                        void act("backups", async () =>
                            setBackups(backups ? null : await window.vantacord.backups(installation.id)),
                        )
                    }
                >
                    {backups ? "Hide backups" : "Backups"}
                </button>
            </div>
            {busy && step && <p className="progress">Step: {step}</p>}
            {message && <Notice tone="info">{message}</Notice>}
            {result && (
                <div style={{ marginTop: 12 }}>
                    <Notice tone={result.ok ? "ok" : "bad"}>
                        {result.message}
                        {result.rolledBack === false && " Rollback was incomplete; run Repair."}
                    </Notice>
                    {result.checks && (
                        <ul className="checks">
                            {result.checks.map(check => (
                                <li key={check.name} className={check.ok ? "" : "fail"}>
                                    <strong>{check.name}:</strong> {check.detail}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
            {backups && (
                <div style={{ marginTop: 12 }}>
                    <h2>Backups</h2>
                    {backups.length === 0 ? (
                        <p className="muted">No backups yet. One is made automatically before every install.</p>
                    ) : (
                        <table>
                            <thead>
                                <tr>
                                    <th>Created</th>
                                    <th>Discord</th>
                                    <th>Reason</th>
                                    <th>SHA-256</th>
                                    <th />
                                </tr>
                            </thead>
                            <tbody>
                                {backups.map(b => (
                                    <tr key={b.id}>
                                        <td>{new Date(b.createdAt).toLocaleString()}</td>
                                        <td className="mono">{b.discordVersion ?? "?"}</td>
                                        <td>{b.reason}</td>
                                        <td className="mono">{b.sha256.slice(0, 16)}…</td>
                                        <td>
                                            <button disabled={!!busy} onClick={() => restore(b)}>
                                                Restore
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    )}
                </div>
            )}
        </div>
    );
}

export function Installations({ snapshot, refresh }: PageProps) {
    return (
        <Page title="Installations" subtitle="Install, update, repair or remove Vantacord for each Discord client.">
            {snapshot.installations.length === 0 ? (
                <Empty>
                    No Discord installation found. If Discord is installed somewhere unusual, add its folder on the{" "}
                    <a href="#/settings">Settings</a> page.
                </Empty>
            ) : (
                snapshot.installations.map(installation => (
                    <InstallationCard
                        key={installation.id}
                        installation={installation}
                        running={snapshot.processes.some(p => p.channel === installation.channel)}
                        refresh={refresh}
                    />
                ))
            )}
        </Page>
    );
}
