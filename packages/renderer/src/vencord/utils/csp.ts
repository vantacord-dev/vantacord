// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: written for Vantacord in place of Equicord's src/utils/csp.ts, which asks before allowing a host.
// Here PLUGIN_PAGE_SOURCES (@vantacord/shared) allows an enabled plugin's hosts and the https server in its settings
// at the next page load, so there is never anything to ask.

export function useCspPermission(_url: string | undefined, _directives: string[], _callerName: string) {
    return [true, () => {}] as const;
}
