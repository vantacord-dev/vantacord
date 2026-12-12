// SPDX-License-Identifier: GPL-3.0-or-later

// AIAssistant's settings. Written for Vantacord.

import { definePluginSettings } from "@api/Settings";
import { OptionType, type PluginNative } from "@utils/types";
import { React, useEffect, useState } from "@webpack/common";

import type * as NativeHelpers from "./native";
import { DEFAULT_ANTHROPIC_MODEL, DEFAULT_BASE_URL, type Provider } from "./providers";

export const Native = VencordNative.pluginHelpers.AIAssistant as PluginNative<typeof NativeHelpers>;

function KeySettings() {
    const { provider, baseUrl } = settings.use(["provider", "baseUrl"]);
    const [status, setStatus] = useState<{ provider: Provider; baseUrl: string } | null | undefined>();
    const [key, setKey] = useState("");
    const [error, setError] = useState("");
    useEffect(() => void Native.keyStatus().then(setStatus, e => setError(String(e?.message ?? e))), []);

    const run = (action: Promise<unknown>) =>
        action.then(
            () => (setKey(""), setError(""), Native.keyStatus().then(setStatus)),
            e => setError(String(e?.message ?? e)),
        );

    return (
        <div className="vc-ai-key">
            <div>
                {status === undefined
                    ? "Checking for a saved key…"
                    : status
                      ? `A key is saved for ${status.baseUrl}. It is encrypted with your system's key store and is only sent to that server.`
                      : "No key is saved."}
            </div>
            <input
                type="password"
                autoComplete="off"
                placeholder={`API key for ${baseUrl.trim() || DEFAULT_BASE_URL[provider as Provider]}`}
                value={key}
                onChange={e => setKey(e.currentTarget.value)}
            />
            <div className="vc-ai-row">
                <button disabled={!key.trim()} onClick={() => run(Native.saveKey(provider, baseUrl, key))}>
                    Save key
                </button>
                {status && <button onClick={() => run(Native.removeKey())}>Remove key</button>}
            </div>
            {error && <div className="vc-ai-error">{error}</div>}
        </div>
    );
}

export const settings = definePluginSettings({
    provider: {
        type: OptionType.SELECT,
        description: "Which kind of service answers",
        options: [
            { label: "Anthropic (Claude)", value: "anthropic", default: true },
            { label: "OpenAI-compatible (OpenAI, local servers and others)", value: "openai" },
        ],
    },
    baseUrl: {
        type: OptionType.STRING,
        description: `Server address. Leave empty for ${DEFAULT_BASE_URL.anthropic} or ${DEFAULT_BASE_URL.openai}. A saved key only works for the server it was saved for.`,
        default: "",
    },
    model: {
        type: OptionType.STRING,
        description: `Model name. Leave empty to use ${DEFAULT_ANTHROPIC_MODEL} with Anthropic; required for OpenAI-compatible servers.`,
        default: "",
    },
    messageCount: {
        type: OptionType.NUMBER,
        description: "How many of the channel's most recent loaded messages a summary sends (at most 200)",
        default: 50,
    },
    keepHistory: {
        type: OptionType.BOOLEAN,
        description: "Keep this session's answers in the panel (they are never saved to disk)",
        default: true,
    },
    apiKey: {
        type: OptionType.COMPONENT,
        description: "API key",
        component: () => React.createElement(KeySettings),
    },
});
