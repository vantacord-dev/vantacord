// SPDX-License-Identifier: GPL-3.0-or-later

// AIAssistant's side panel. Written for Vantacord. It sends nothing until a button is pressed, and
// each button says what it sends and where.

import { copyToClipboard } from "@utils/clipboard";
import { insertTextIntoChatInputBox } from "@utils/discord";
import { ChannelStore, MessageStore, SelectedChannelStore, useState, useStateFromStores } from "@webpack/common";

import { removeLayer, setLayer } from "../../../core/ui";
import { formatTranscript, SYSTEM_PROMPT, tasks, type TranscriptMessage } from "./prompts";
import { DEFAULT_BASE_URL, type Provider } from "./providers";
import { Native, settings } from "./settings";

const LAYER = "ai-assistant";
const MAX_HISTORY = 20;

interface Answer {
    title: string;
    text: string;
    truncated: boolean;
    draft: boolean;
    at: Date;
}

// Messages the user picked from the message menu, by ID. Cleared when the plugin stops.
export const selection = new Map<string, TranscriptMessage & { channelId: string }>();
const history: Answer[] = [];
let open = false;

export function toTranscriptMessage(message: any): TranscriptMessage {
    return {
        author: message.author?.globalName || message.author?.username || "unknown",
        timestamp: new Date(message.timestamp),
        content: message.content ?? "",
        attachments: (message.attachments ?? []).map((a: any) => String(a.filename ?? "file")),
    };
}

function channelLabel(channel: any): string {
    if (!channel) return "this chat";
    return channel.name ? `#${channel.name}` : "this direct message";
}

function serverHost(): string {
    const base = settings.store.baseUrl.trim() || DEFAULT_BASE_URL[settings.store.provider as Provider];
    try {
        return new URL(base).host;
    } catch {
        return base;
    }
}

function recentMessages(channelId: string | undefined, count: number): TranscriptMessage[] {
    if (!channelId) return [];
    const store: any = MessageStore.getMessages(channelId);
    const all: any[] = store?.toArray?.() ?? store?._array ?? [];
    return all
        .filter(m => m?.content || m?.attachments?.length)
        .slice(-count)
        .map(toTranscriptMessage);
}

export function rerender(): void {
    if (open) setLayer(LAYER, <Panel />);
}

export function togglePanel(): void {
    open = !open;
    if (open) rerender();
    else removeLayer(LAYER);
}

export function closePanel(): void {
    open = false;
    removeLayer(LAYER);
}

export function clearSessionState(): void {
    selection.clear();
    history.length = 0;
}

function Panel() {
    const channelId = useStateFromStores([SelectedChannelStore], () => SelectedChannelStore.getChannelId());
    const channel: any = useStateFromStores([ChannelStore], () => (channelId ? ChannelStore.getChannel(channelId) : undefined));
    const { messageCount, keepHistory } = settings.use(["messageCount", "keepHistory", "provider", "baseUrl"]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [answer, setAnswer] = useState<Answer | null>(null);
    const [intent, setIntent] = useState("");

    const count = Math.max(1, Math.min(200, Math.floor(messageCount) || 50));
    const recent = recentMessages(channelId, count);
    const where = channelLabel(channel);
    const host = serverHost();
    const isThread = Boolean(channel?.isThread?.());
    const picked = [...selection.values()].sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

    async function ask(title: string, prompt: string, draft = false) {
        setBusy(true);
        setError("");
        try {
            const result = await Native.complete({
                provider: settings.store.provider,
                baseUrl: settings.store.baseUrl,
                model: settings.store.model,
                system: SYSTEM_PROMPT,
                messages: [{ role: "user", content: prompt }],
            });
            const a: Answer = { title, text: result.text, truncated: result.truncated, draft, at: new Date() };
            setAnswer(a);
            if (settings.store.keepHistory) {
                history.unshift(a);
                history.length = Math.min(history.length, MAX_HISTORY);
            }
        } catch (e: any) {
            setError(String(e?.message ?? e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
        } finally {
            setBusy(false);
        }
    }

    return (
        <aside className="vc-ai-panel" aria-label="AI Assistant">
            <header className="vc-ai-row">
                <strong>AI Assistant</strong>
                <button className="vc-ai-close" aria-label="Close" onClick={closePanel}>
                    ×
                </button>
            </header>
            <p className="vc-ai-note">Nothing is sent until you press a button. Requests go to {host}.</p>

            <button
                disabled={busy || !recent.length}
                onClick={() => ask(`Summary of ${where}`, tasks.summarize(where, formatTranscript(recent)))}
            >
                Summarize the last {recent.length} messages in {where}
            </button>
            {isThread && (
                <button
                    disabled={busy || !recent.length}
                    onClick={() => ask(`Explanation of ${where}`, tasks.explainThread(where, formatTranscript(recent)))}
                >
                    Explain this thread ({recent.length} messages)
                </button>
            )}
            <div className="vc-ai-row">
                <button
                    disabled={busy || !picked.length}
                    onClick={() => ask("Summary of selected messages", tasks.selected(where, formatTranscript(picked)))}
                >
                    Summarize {picked.length} selected messages
                </button>
                {picked.length > 0 && (
                    <button onClick={() => (selection.clear(), rerender())} disabled={busy}>
                        Clear
                    </button>
                )}
            </div>
            {!picked.length && <p className="vc-ai-note">To select messages, right-click them and choose "Select for AI Assistant".</p>}

            <textarea
                placeholder="What do you want to say? (for a draft reply)"
                value={intent}
                onChange={e => setIntent(e.currentTarget.value)}
                rows={3}
            />
            <button
                disabled={busy || !intent.trim() || !channelId}
                onClick={() => ask(`Draft for ${where}`, tasks.draft(where, formatTranscript(recent.slice(-20)), intent.trim()), true)}
            >
                Draft a reply (sends the last {Math.min(20, recent.length)} messages)
            </button>

            {busy && <p className="vc-ai-note">Waiting for the answer…</p>}
            {error && <p className="vc-ai-error">{error}</p>}
            {answer && (
                <section className="vc-ai-answer">
                    <h3>{answer.title}</h3>
                    <div className="vc-ai-text">{answer.text}</div>
                    {answer.truncated && <p className="vc-ai-note">The answer was cut off at the length limit.</p>}
                    <div className="vc-ai-row">
                        <button onClick={() => copyToClipboard(answer.text)}>Copy</button>
                        {answer.draft && <button onClick={() => insertTextIntoChatInputBox(answer.text)}>Put in message box</button>}
                    </div>
                </section>
            )}

            {keepHistory && history.length > 0 && (
                <section className="vc-ai-history">
                    <div className="vc-ai-row">
                        <h3>Earlier answers</h3>
                        <button onClick={() => ((history.length = 0), setAnswer(null), rerender())}>Clear history</button>
                    </div>
                    {history.map(h => (
                        <button key={h.at.getTime()} className="vc-ai-history-item" onClick={() => setAnswer(h)}>
                            {h.at.toLocaleTimeString()} · {h.title}
                        </button>
                    ))}
                </section>
            )}
        </aside>
    );
}
