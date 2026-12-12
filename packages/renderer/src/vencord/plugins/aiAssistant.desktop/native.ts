// SPDX-License-Identifier: GPL-3.0-or-later

// AIAssistant's main-process helpers, written for Vantacord. The API key is encrypted with the
// system's key store (Electron safeStorage), saved for one provider and server, and used only for
// requests to that server. It never goes back to the page. Every export here can be called by the page.

import { safeStorage } from "electron";
import { mkdir, readFile, rm, writeFile } from "fs/promises";
import { dirname, join } from "path";

import { buildHttpRequest, checkRequest, type Completion, isLocalUrl, isProvider, normalizeBaseUrl, parseCompletion, type Provider } from "./providers";

interface StoredKey {
    provider: Provider;
    baseUrl: string;
    encrypted: string;
}

// The patcher bundle runs from <Vantacord data>/dist.
const keyFile = () => join(__dirname, "..", "state", "aiAssistant-key.json");

async function readStored(): Promise<StoredKey | null> {
    try {
        const v = JSON.parse(await readFile(keyFile(), "utf8"));
        if (isProvider(v?.provider) && typeof v.baseUrl === "string" && typeof v.encrypted === "string") return v;
    } catch {
        // No key saved, or the file is unreadable: treat both as no key.
    }
    return null;
}

export async function keyStatus(_event: unknown): Promise<{ provider: Provider; baseUrl: string } | null> {
    const stored = await readStored();
    return stored && { provider: stored.provider, baseUrl: stored.baseUrl };
}

export async function saveKey(_event: unknown, provider: unknown, baseUrl: unknown, key: unknown) {
    if (!isProvider(provider)) throw new Error("Unknown provider.");
    const base = normalizeBaseUrl(provider, baseUrl);
    if (typeof key !== "string" || !key.trim() || key.length > 1000) throw new Error("Enter an API key.");
    if (!safeStorage.isEncryptionAvailable())
        throw new Error("This system has no secure key store, so the key was not saved.");
    const encrypted = safeStorage.encryptString(key.trim()).toString("base64");
    await mkdir(dirname(keyFile()), { recursive: true });
    await writeFile(keyFile(), JSON.stringify({ provider, baseUrl: base, encrypted } satisfies StoredKey), { mode: 0o600 });
    return { provider, baseUrl: base };
}

export async function removeKey(_event: unknown): Promise<void> {
    await rm(keyFile(), { force: true });
}

export async function complete(_event: unknown, raw: unknown): Promise<Completion> {
    const req = checkRequest(raw);
    const stored = await readStored();
    // A key saved for one server is never sent to another, even if the settings change.
    const key =
        stored && stored.provider === req.provider && stored.baseUrl === req.baseUrl
            ? safeStorage.decryptString(Buffer.from(stored.encrypted, "base64"))
            : undefined;
    if (!key && !isLocalUrl(req.baseUrl))
        throw new Error(`Save an API key for ${req.baseUrl} in the AIAssistant settings first.`);
    const { url, init } = buildHttpRequest(req, key);
    let res: Response;
    try {
        res = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(300_000) });
    } catch (e) {
        throw new Error(`Could not reach ${new URL(url).host}: ${(e as Error).message}`, { cause: e });
    }
    const body = await res.json().catch(() => null);
    return parseCompletion(req.provider, res.status, body);
}
