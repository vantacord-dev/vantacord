// SPDX-License-Identifier: GPL-3.0-or-later

// Vantacord: stand-in for Nightcord's translation helpers, which the plugins copied from Nightcord call. Their keys are
// the English text, so returning the key shows English. Nightcord's tables (fr, es, ru, zh) were not copied.

export const t = (key: string): string => key;
export const tPlugin = t;
export const useTranslation = () => ({ t, lang: "en" });
