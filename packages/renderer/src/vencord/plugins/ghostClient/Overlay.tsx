// SPDX-License-Identifier: GPL-3.0-or-later

// GhostClient's switcher overlay and instance list, written for Vantacord.

import { showToast } from "@webpack/common";

import { removeLayer, setLayer } from "../../../core/ui";
import { CHANNEL_NAMES, type Command, type InstanceView } from "./state";
import { Native, useSync } from "./sync";

const LAYER = "ghost-client";
let open = false;

export function toggleOverlay(): void {
    open = !open;
    if (open) setLayer(LAYER, <Overlay />);
    else removeLayer(LAYER);
}

export function closeOverlay(): void {
    open = false;
    removeLayer(LAYER);
}

const run = (p: Promise<unknown>) => p.catch(e => showToast({ text: String(e?.message ?? e), variant: "critical" }));

function describe(i: InstanceView, micOwner: string | undefined): string {
    if (!i.linked) return "Installed, without Vantacord: start and sign in to it yourself";
    if (!i.running) return "Not running: start it from the Vantacord app";
    const s = i.status;
    if (!s) return "Running";
    const parts = [s.connection === "connected" ? "Connected" : s.connection === "connecting" ? "Connecting…" : "Offline"];
    if (s.inVoice) parts.push(s.deafened ? "in voice, deafened" : s.muted ? "in voice, muted" : "in voice");
    if (micOwner === i.channel) parts.push("has the microphone");
    return parts.join(" · ");
}

function Row({ i, self, micOwner, compact }: { i: InstanceView; self: string; micOwner?: string; compact?: boolean }) {
    const isSelf = i.channel === self;
    const send = (c: Command) => run(Native.send(i.channel, c));
    const s = i.status;
    return (
        <li className="vc-ghost-row">
            <div>
                <strong>
                    {CHANNEL_NAMES[i.channel]}
                    {s?.label ? ` (${s.label})` : ""}
                    {isSelf ? " · this window" : ""}
                </strong>
                {s?.user && <div>{s.user}</div>}
                <div className="vc-ghost-note">{describe(i, micOwner)}</div>
            </div>
            <div className="vc-ghost-actions">
                {i.running && !isSelf && !compact && <button onClick={() => send("focus")}>Switch to</button>}
                {i.running && s?.inVoice && !compact && (
                    <>
                        <button onClick={() => send(s.muted ? "unmute" : "mute")}>{s.muted ? "Unmute" : "Mute"}</button>
                        <button onClick={() => send(s.deafened ? "undeafen" : "deafen")}>{s.deafened ? "Undeafen" : "Deafen"}</button>
                    </>
                )}
                {i.running && !compact && <button onClick={() => send("restart")}>Restart</button>}
                {compact && i.linked && !i.running && <button onClick={() => run(Native.forget(i.channel))}>Forget</button>}
            </div>
        </li>
    );
}

export function InstanceList({ compact }: { compact?: boolean }) {
    const { result, error } = useSync();
    if (error) return <p className="vc-ghost-error">{error}</p>;
    if (!result) return <p className="vc-ghost-note">Looking for instances…</p>;
    return (
        <ul className="vc-ghost-list">
            {result.instances.map(i => (
                <Row key={i.channel} i={i} self={result.self} micOwner={result.mic?.channel} compact={compact} />
            ))}
        </ul>
    );
}

function Overlay() {
    return (
        <aside className="vc-ghost-panel" aria-label="GhostClient instances">
            <header className="vc-ghost-row">
                <strong>Instances</strong>
                <button className="vc-ghost-close" aria-label="Close" onClick={closeOverlay}>
                    ×
                </button>
            </header>
            <InstanceList />
            <p className="vc-ghost-note">
                Each instance is a separate official Discord app that you sign in to yourself. GhostClient never reads or
                moves accounts between them.
            </p>
        </aside>
    );
}
