// SPDX-License-Identifier: GPL-3.0-or-later

import { context } from "esbuild";
import type { BuildContext } from "esbuild";

import { buildAll, esbuildOptions, TARGETS } from "./build";
import { log, startBin } from "./utils";

// Development mode: one full build, then esbuild rebuilds bundles on save while
// `tsc -b --watch` keeps declarations and type errors current.
async function main(): Promise<void> {
    await buildAll("development");

    const contexts: BuildContext[] = [];
    for (const target of TARGETS) {
        const ctx = await context(esbuildOptions(target, "development"));
        await ctx.watch();
        contexts.push(ctx);
        log.info(`Watching ${target.name}`);
    }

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
