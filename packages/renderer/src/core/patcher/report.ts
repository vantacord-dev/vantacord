// SPDX-License-Identifier: GPL-3.0-or-later

// One-off patch report for development: loads every chunk Discord's code refers to (through Discord's
// own chunk loader, as if each feature had been opened), then checks every registered source patch
// against every module's source without running any of it. The idea follows Vencord's patch
// reporter (loadLazyChunks), written for Vantacord's patcher.
// Started by the core setting `patchReportOnStart`, which it clears, or by the Health tab; never runs on its own.

import { logger } from "../logger";
import { factorySource, type WebpackRequire } from "../webpack";
import type { PatchDefinition } from "../../api/types";
import type { DryRunResult } from "./source";
import { dryRunPatches } from "./source";

const log = logger.child("PatchReport");

const CHUNK_REFERENCE = /[\w$]+\.e\("?(\d+)"?\)/g;
const BATCH = 25;
const MAX_ROUNDS = 10;

/** Chunk ids referenced as `x.e(id)` in the given sources. */
export function chunkReferences(sources: Iterable<string>): Set<string> {
    const ids = new Set<string>();
    for (const source of sources) for (const match of source.matchAll(CHUNK_REFERENCE)) ids.add(match[1] as string);
    return ids;
}

function moduleSources(wreq: WebpackRequire): Map<string, string> {
    const sources = new Map<string, string>();
    for (const id of Object.keys(wreq.m)) {
        const factory = wreq.m[id];
        if (typeof factory !== "function") continue;
        try {
            sources.set(id, factorySource(factory));
        } catch {
            // A factory whose source cannot be read is left out.
        }
    }
    return sources;
}

/** Loads every referenced chunk, round after round, until no new chunk ids turn up. */
async function loadAllChunks(wreq: WebpackRequire & { e: (id: string) => Promise<unknown> }): Promise<number> {
    const tried = new Set<string>();
    for (let round = 0; round < MAX_ROUNDS; round++) {
        const fresh = [...chunkReferences(moduleSources(wreq).values())].filter(id => !tried.has(id));
        if (fresh.length === 0) break;
        for (let i = 0; i < fresh.length; i += BATCH) {
            const batch = fresh.slice(i, i + BATCH);
            for (const id of batch) tried.add(id);
            // Ids that are not chunks (another object's `.e(…)`) fail to load and are ignored.
            await Promise.allSettled(batch.map(id => wreq.e(id)));
        }
    }
    return tried.size;
}

/** `plugins`: every plugin to check, running or not; without it, the patches of running plugins. */
export async function runPatchReport(
    wreq: WebpackRequire,
    plugins?: Iterable<{ name: string; patches?: readonly PatchDefinition[] }>,
): Promise<DryRunResult[]> {
    const loader = (wreq as { e?: unknown }).e;
    if (typeof loader !== "function") throw new Error("Discord's chunk loader was not found");
    const started = Date.now();
    const chunks = await loadAllChunks(wreq as WebpackRequire & { e: (id: string) => Promise<unknown> });
    const sources = moduleSources(wreq);
    const results = dryRunPatches(sources, plugins);
    const counts = { applies: 0, noModule: 0, noEffect: 0, breaks: 0 };
    for (const result of results) counts[result.outcome]++;
    log.info(
        `Patch report: ${results.length} patches over ${sources.size} modules (${chunks} chunks tried, ${Date.now() - started} ms)`,
        counts,
    );
    for (const result of results) {
        if (result.outcome === "applies" && !result.broken) continue;
        const detail = result.broken ? `applies in ${result.detail}, breaks ${result.broken}` : (result.detail ?? "");
        log.warn(`${result.outcome}: ${result.plugin} (find: ${result.find}) ${result.match} ${detail}`);
    }
    return results;
}
