// SPDX-License-Identifier: GPL-3.0-or-later

// pnpm check-patches [--dir <folder>]: checks every plugin's patches against Discord's current web app without
// starting Discord. Downloads Discord's public JavaScript (no login, no cookies) into a cache folder, parses out
// every webpack module and runs the same dry run as the in-Discord patch report (core/patcher/report.ts).
// Discord's code is only parsed (acorn), never run. Exits with 1 if any patch finds nothing, does nothing or
// breaks the code it patches. --dir reuses a folder of already downloaded assets instead.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { dryRunPatches, factoryExpression } from "../packages/renderer/src/core/patcher/source";
import type { PatchDefinition } from "../packages/renderer/src/api/types";
import { loadPlugins } from "./build";
import { isMain, log, ROOT } from "./utils";

const ORIGIN = "https://discord.com";

type AcornNode = { type: string; start: number; end: number; [key: string]: unknown };
// shortcut: acorn comes in through eslint (espree) rather than as a direct dependency; add it if eslint drops it.
const requireFromRoot = createRequire(join(ROOT, "package.json"));
const acorn = requireFromRoot(requireFromRoot.resolve("acorn", { paths: [requireFromRoot.resolve("eslint")] })) as {
    parse(code: string, options: { ecmaVersion: "latest"; sourceType: "script" }): unknown;
};
const parse = (code: string): AcornNode =>
    acorn.parse(code, { ecmaVersion: "latest", sourceType: "script" }) as AcornNode;

async function get(url: string): Promise<string | null> {
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const res = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
            if (res.ok) return await res.text();
            if (res.status === 404) return null;
        } catch {
            // Retried below.
        }
        await new Promise(r => setTimeout(r, 1000 * attempt));
    }
    return null;
}

/** Downloads the web app's entry scripts and every lazy chunk they list; returns the assets folder. */
async function download(): Promise<string> {
    const html = await get(`${ORIGIN}/app`);
    if (!html) throw new Error(`Could not load ${ORIGIN}/app`);
    const build = /"BUILD_NUMBER":"(\d+)"/.exec(html)?.[1] ?? "unknown";
    const dir = join(tmpdir(), "vantacord-discord-web", build);
    mkdirSync(dir, { recursive: true });
    log.info(`Discord web build ${build}; assets in ${dir}`);

    const save = async (path: string): Promise<string | null> => {
        const file = join(dir, path.split("/").pop() as string);
        if (existsSync(file)) return readFileSync(file, "utf8");
        const text = await get(ORIGIN + path);
        if (text != null) writeFileSync(file, text);
        return text;
    };
    const entries = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map(m => m[1] as string);
    const chunks = new Set<string>();
    for (const text of await Promise.all(entries.map(save))) {
        // Webpack's chunk file map: ""+({123:"0123abcd…",…})[e]+".js" -> /assets/<hash>.js
        const end = text?.indexOf('})[e]+".js"') ?? -1;
        if (!text || end === -1) continue;
        for (const [, hash] of text.slice(text.lastIndexOf("({", end), end).matchAll(/\d+:"([0-9a-f]+)"/g))
            chunks.add(`/assets/${hash}.js`);
    }
    if (chunks.size === 0) throw new Error("Found no chunk list in Discord's entry scripts; its loader changed");
    const queue = [...chunks];
    let done = 0;
    await Promise.all(
        Array.from({ length: 16 }, async () => {
            while (queue.length) {
                await save(queue.pop() as string);
                if (++done % 1000 === 0) log.info(`${done} of ${chunks.size} chunks`);
            }
        }),
    );
    return dir;
}

/** Every webpack module factory (`123(e,t,n){…}` or `123:function(e,t,n){…}`) in the folder's scripts. */
function moduleSources(dir: string): Map<string, string> {
    const modules = new Map<string, string>();
    for (const file of readdirSync(dir).filter(f => f.endsWith(".js"))) {
        const text = readFileSync(join(dir, file), "utf8");
        let ast: AcornNode;
        try {
            ast = parse(text);
        } catch {
            continue; // Not a script (or not one acorn reads); it holds no modules we can check.
        }
        const stack: unknown[] = [ast];
        while (stack.length) {
            const node = stack.pop() as AcornNode | null;
            if (!node || typeof node !== "object") continue;
            if (node.type === "Property") {
                const key = node["key"] as AcornNode & { value?: unknown };
                const value = node["value"] as AcornNode | undefined;
                if (key?.type === "Literal" && typeof key.value === "number" && value && /Function/.test(value.type)) {
                    // As Function.prototype.toString gives it in Discord: a method keeps its key.
                    const source = node["method"]
                        ? text.slice(node.start, node.end)
                        : text.slice(value.start, value.end);
                    modules.set(String(key.value), source);
                    continue;
                }
            }
            for (const [k, v] of Object.entries(node)) {
                if (k === "type" || k === "start" || k === "end") continue;
                if (Array.isArray(v)) stack.push(...v);
                else if (v && typeof v === "object") stack.push(v);
            }
        }
    }
    return modules;
}

export async function checkPatches(dir?: string): Promise<number> {
    const assets = dir ? resolve(dir) : await download();
    const sources = moduleSources(assets);
    // Every patch, including those a setting turns off (their predicates need Discord's settings store).
    const plugins = (await loadPlugins("desktop")).map(plugin => ({
        name: plugin.name,
        patches: ((plugin.patches ?? []) as PatchDefinition[]).map(patch => ({
            ...patch,
            replacement: { ...patch.replacement, predicate: undefined },
        })),
    }));
    const results = dryRunPatches(sources, plugins, code => parse(factoryExpression(code)));
    const problems = results.filter(r => r.outcome !== "applies" || r.broken);
    const counts = { applies: 0, noModule: 0, noEffect: 0, breaks: 0 };
    for (const r of results) counts[r.outcome]++;
    log.info(`${results.length} patches over ${sources.size} modules: ${JSON.stringify(counts)}`);
    for (const r of problems)
        log.warn(
            `${r.outcome}: ${r.plugin} (find: ${r.find}) ${r.match} ${r.broken ? `breaks ${r.broken}` : (r.detail ?? "")}`,
        );
    return problems.length;
}

if (isMain(import.meta.url)) {
    const at = process.argv.indexOf("--dir");
    const problems = await checkPatches(at === -1 ? undefined : process.argv[at + 1]);
    if (problems) {
        log.error(`${problems} patches need attention (a few may be code Discord's web app does not ship)`);
        process.exitCode = 1;
    } else log.info("Every patch applies");
}
