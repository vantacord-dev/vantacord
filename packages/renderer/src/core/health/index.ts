// SPDX-License-Identifier: GPL-3.0-or-later

// Plugin health: which turned-on plugins are broken, usually after a Discord update changed the code their
// patches look for. From what is known now (plugins that failed to start, patches that broke a module) and,
// after a full check (core/patcher/report.ts), patches whose code is gone from Discord altogether.

import type { DryRunResult, PatchStatus } from "../patcher/source";
import type { PluginStatus } from "../plugins";

export interface BrokenPlugin {
    name: string;
    required: boolean;
    reasons: string[];
}

const CHECK_REASONS: Partial<Record<DryRunResult["outcome"], string>> = {
    noModule: "a patch's code is no longer in Discord",
    noEffect: "a patch no longer changes anything",
    breaks: "a patch would break Discord's code",
};

/** Turned-on plugins with something wrong, sorted by name. `checked` is the result of a full patch check. */
export function brokenPlugins(
    statuses: readonly PluginStatus[],
    patches: readonly PatchStatus[],
    checked: readonly DryRunResult[] = [],
): BrokenPlugin[] {
    const on = new Map(statuses.filter(s => s.enabled || s.error).map(s => [s.name, s]));
    const found = new Map<string, Set<string>>();
    const add = (name: string, reason: string) => {
        if (!on.has(name)) return;
        let reasons = found.get(name);
        if (!reasons) found.set(name, (reasons = new Set()));
        reasons.add(reason);
    };
    for (const s of on.values()) if (s.error) add(s.name, s.error);
    // A patch meant for many modules that applied somewhere only failed where it did not fit.
    for (const p of patches) if (p.error && !p.applied.length) add(p.plugin, "a patch broke a Discord module");
    for (const r of checked) {
        const reason = !r.noWarn && CHECK_REASONS[r.outcome];
        if (reason) add(r.plugin, reason);
    }
    return [...found]
        .map(([name, reasons]) => ({ name, required: on.get(name)?.required === true, reasons: [...reasons] }))
        .sort((a, b) => a.name.localeCompare(b.name));
}
