// SPDX-License-Identifier: GPL-3.0-or-later

import { join } from "node:path";

import { context } from "esbuild";
import type { BuildContext, Plugin } from "esbuild";

import { deployRuntime } from "../packages/injector/src/install";
import { currentEnvironment, defaultDataDir, resolvePaths } from "../packages/injector/src/paths";
import { buildAll, esbuildOptions, TARGETS } from "./build";
import { log, ROOT, startBin } from "./utils";

const RUNTIME_DIR = join(ROOT, "dist", "runtime");
const RUNTIME_TARGETS = new Set(["patcher", "preload", "renderer"]);
const DEPLOY_DELAY_MS = 300;

/**
 * With --deploy: copies the runtime into Vantacord's data folder after each rebuild, the same
 * verified swap the injector uses. Discord reads renderer.js on every page load, so reloading
 * Discord (Ctrl+R) picks up renderer changes; patcher and preload changes need a restart.
 */
function deployer(): Plugin {
    const paths = resolvePaths(defaultDataDir(currentEnvironment()));
    let timer: NodeJS.Timeout | undefined;
    const deploy = async () => {
        try {
            const runtime = await deployRuntime(RUNTIME_DIR, paths, log);
            await runtime.commit();
            if (runtime.deployed) log.info("Runtime deployed: reload Discord (Ctrl+R) to load renderer changes");
        } catch (error) {
            log.error("Deploying the runtime failed", error);
        }
    };
    return {
        name: "vantacord-dev-deploy",
        setup(b) {
            b.onEnd(result => {
                if (result.errors.length) return;
                clearTimeout(timer);
                timer = setTimeout(() => void deploy(), DEPLOY_DELAY_MS);
            });
        },
    };
}

// Development mode: one full build, then esbuild rebuilds bundles on save while
// `tsc -b --watch` keeps declarations and type errors current.
async function main(): Promise<void> {
    const deploy = process.argv.includes("--deploy");
    await buildAll("development");

    const contexts: BuildContext[] = [];
    const deployPlugin = deploy ? deployer() : null;
    for (const target of TARGETS) {
        const options = esbuildOptions(target, "development");
        if (deployPlugin && RUNTIME_TARGETS.has(target.name))
            options.plugins = [...(options.plugins ?? []), deployPlugin];
        const ctx = await context(options);
        await ctx.watch();
        contexts.push(ctx);
        log.info(`Watching ${target.name}`);
    }
    if (deploy) log.info("Deploying the runtime to the data folder after each rebuild");

    const tsc = startBin("tsc", ["-b", "--watch", "--preserveWatchOutput"]);

    const shutdown = async (): Promise<void> => {
        log.info("Stopping watchers");
        tsc.kill();
        await Promise.all(contexts.map(ctx => ctx.dispose()));
        process.exit(0);
    };
    process.once("SIGINT", () => void shutdown());
    process.once("SIGTERM", () => void shutdown());

    tsc.once("exit", code => {
        if (code !== null && code !== 0) log.error(`tsc --watch exited with code ${code}`);
    });
}

main().catch((error: unknown) => {
    log.error("Dev mode failed", error);
    process.exitCode = 1;
});
