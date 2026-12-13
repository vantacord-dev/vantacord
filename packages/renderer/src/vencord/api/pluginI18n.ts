// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord: stand-in for Nightcord's translation helpers, which the plugins copied from Nightcord call. Their keys are
// the English text, so returning the key shows English. Nightcord's tables (fr, es, ru, zh) were not copied.

/** Returns the English key, filling `{name}` placeholders from `params`. */
export const t = (key: string, params?: Record<string, unknown>): string =>
    params ? key.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m)) : key;
export const tPlugin = t;
export const useTranslation = () => ({ t, lang: "en" });
