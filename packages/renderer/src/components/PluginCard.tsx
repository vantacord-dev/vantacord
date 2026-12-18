// SPDX-License-Identifier: GPL-3.0-or-later

import type { PluginStatus } from "../core/plugins";
import { React } from "../core/ui/react";
import { Button, Switch } from "./ui";

export interface PluginCardProps {
    status: PluginStatus;
    hasSettings: boolean;
    onToggle(enabled: boolean): void;
    onOpenSettings(): void;
}

export function PluginCard({ status, hasSettings, onToggle, onOpenSettings }: PluginCardProps) {
    const headingId = React.useId();
    return (
        <article className="vc-card" aria-labelledby={headingId} data-failed={status.error ? true : undefined}>
            <div className="vc-card-head">
                <h3 id={headingId} className="vc-card-name" title={status.name}>
                    {status.name}
                </h3>
                {hasSettings && (
                    <Button
                        variant="ghost"
                        size="small"
                        onClick={onOpenSettings}
                        aria-label={`${status.name} settings`}
                    >
                        Settings
                    </Button>
                )}
                <Switch
                    checked={status.enabled}
                    disabled={status.required}
                    ariaLabel={`${status.enabled ? "Disable" : "Enable"} ${status.name}`}
                    onChange={onToggle}
                />
            </div>
            <p className="vc-card-desc">{status.description}</p>
            <div className="vc-card-meta">
                <span>by {status.authors.join(", ")}</span>
                {status.hosts && <span className="vc-card-hosts">Contacts {status.hosts.join(", ")}</span>}
                {status.required && <span className="vc-tag">Required</span>}
                {status.restartNeeded && (
                    <span className="vc-tag" data-kind="warning">
                        Reload needed
                    </span>
                )}
                {status.enabled && !status.started && !status.error && !status.restartNeeded && (
                    <span className="vc-tag">Starting</span>
                )}
            </div>
            {status.tags || status.commands ? (
                <div className="vc-card-tags">
                    {status.tags?.map(tag => (
                        <span key={tag} className="vc-tag">
                            {tag}
                        </span>
                    ))}
                    {status.commands?.map(command => (
                        <span key={command} className="vc-tag" data-kind="command" title="Slash command">
                            /{command}
                        </span>
                    ))}
                </div>
            ) : null}
            {status.error && (
                <p className="vc-error" role="status">
                    {status.error}
                </p>
            )}
        </article>
    );
}
