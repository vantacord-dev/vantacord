// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord's stand-in for Vencord's @utils/updater, which updates Vencord from Vencord's servers.
// Vantacord is updated by its injector (signed builds, off by default), never from the page.

export async function maybePromptToUpdate(_confirmMessage: string, _checkForDev = false): Promise<void> {}
