// SPDX-License-Identifier: GPL-3.0-or-later

// QuickCSS: the user's own CSS from settings/quickCss.css, applied live. A constructed stylesheet
// is used rather than a <style> element, so it needs no change to Discord's Content-Security-Policy.

import type { SettingsStore } from "../settings";

export interface QuickCssSource {
    get(): Promise<string>;
    onChange(listener: (css: string) => void): () => void;
}

export interface QuickCssController {
    /** The CSS currently applied ("" while disabled). */
    readonly css: string;
    setEnabled(enabled: boolean): void;
    stop(): void;
}

export const QUICKCSS_SETTING = "useQuickCss";

export async function startQuickCss(source: QuickCssSource, settings: SettingsStore): Promise<QuickCssController> {
    const sheet = new CSSStyleSheet();
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
    let latest = await source.get();
    let enabled = settings.getCore(QUICKCSS_SETTING, true);
    let applied = "";

    const apply = () => {
        applied = enabled ? latest : "";
        // replaceSync drops rules it cannot parse instead of throwing, so bad CSS cannot break the page.
        sheet.replaceSync(applied);
    };
    apply();

    const unsubscribe = source.onChange(css => {
        latest = css;
        apply();
    });
    const unsubscribeSettings = settings.subscribe("core", () => {
        const next = settings.getCore(QUICKCSS_SETTING, true);
        if (next === enabled) return;
        enabled = next;
        apply();
    });

    return {
        get css() {
            return applied;
        },
        setEnabled(value: boolean) {
            settings.setCore(QUICKCSS_SETTING, value);
        },
        stop() {
            unsubscribe();
            unsubscribeSettings();
            document.adoptedStyleSheets = document.adoptedStyleSheets.filter(s => s !== sheet);
        },
    };
}
