// SPDX-License-Identifier: GPL-3.0-or-later

// Safe mode: one start with only required plugins running, for when a plugin breaks Discord. Asked for by
// the "Reload in safe mode" button, or by holding Shift while Discord starts (which reloads into it). The
// request is a core setting read once at start and cleared, so the next start is normal again.

import type { SettingsStore } from "../settings";

export const SAFE_MODE_SETTING = "safeModeNextStart";

/** Whether this start was asked to be safe mode; clears the request. */
export function takeSafeModeRequest(settings: SettingsStore): boolean {
    if (!settings.getCore(SAFE_MODE_SETTING, false)) return false;
    settings.setCore(SAFE_MODE_SETTING, false);
    return true;
}

export async function reloadInSafeMode(settings: SettingsStore, reload = () => location.reload()): Promise<void> {
    settings.setCore(SAFE_MODE_SETTING, true);
    await settings.flush();
    reload();
}

/**
 * Until `until` settles: a held Shift key (the keyboard's auto-repeat, so a single press while typing does
 * not count) reloads Discord in safe mode. Only works while Discord's window has focus.
 */
export function watchSafeModeKey(
    settings: SettingsStore,
    until: Promise<unknown>,
    target: Pick<EventTarget, "addEventListener" | "removeEventListener"> = window,
    reload?: () => void,
): void {
    const onKey = (event: Event) => {
        const key = event as KeyboardEvent;
        if (key.key !== "Shift" || !key.repeat) return;
        stop();
        void reloadInSafeMode(settings, reload);
    };
    const stop = () => target.removeEventListener("keydown", onKey, true);
    target.addEventListener("keydown", onKey, true);
    void until.finally(stop);
}
