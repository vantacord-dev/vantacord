// SPDX-License-Identifier: GPL-3.0-or-later

import { getNative } from "../core/native";

export function sleep(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
}

/** Calls `fn` once calls stop for `delay` ms, with the last arguments. `cancel()` drops a pending call. */
export function debounce<A extends unknown[]>(
    fn: (...args: A) => void,
    delay = 300,
): ((...args: A) => void) & { cancel(): void } {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const debounced = (...args: A) => {
        clearTimeout(timer);
        timer = setTimeout(() => fn(...args), delay);
    };
    return Object.assign(debounced, { cancel: () => clearTimeout(timer) });
}

/** Copies text with the standard clipboard API; on desktop Discord the page is allowed to write it. */
export async function copyToClipboard(text: string): Promise<void> {
    await navigator.clipboard.writeText(text);
}

/**
 * Opens an http(s) or mailto link in the user's browser. On desktop the main process checks the
 * URL; on the web it opens a new tab without access back to Discord.
 */
export async function openExternal(url: string): Promise<void> {
    const native = getNative();
    if (native) return native.openExternal(url);
    const parsed = new URL(url);
    if (!["https:", "http:", "mailto:"].includes(parsed.protocol))
        throw new Error(`Protocol ${parsed.protocol} is not allowed`);
    window.open(parsed.href, "_blank", "noopener,noreferrer");
}
