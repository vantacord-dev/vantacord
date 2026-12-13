// SPDX-License-Identifier: GPL-3.0-or-later

import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import type { Logger } from "@vantacord/shared";

import type { BuildEvent } from "./api";

/**
 * Runs the repository build (scripts/build.ts) from a source checkout. The command is fixed:
 * this injector's own Node runtime plus the checkout's tsx, never a shell, and the window only
 * picks development or production.
 */
export class BuildManager {
    readonly #repoRoot: string;
    readonly #log: Logger;
    #child: ChildProcess | null = null;

    constructor(repoRoot: string, log: Logger) {
        this.#repoRoot = repoRoot;
        this.#log = log;
    }

    get running(): boolean {
        return this.#child !== null;
    }

    /** Resolves with the exit code once the build ends. Output and completion arrive through `emit`. */
    start(
        mode: "development" | "production",
        exclude: readonly string[],
        emit: (event: BuildEvent) => void,
    ): Promise<number | null> {
        if (this.#child) return Promise.reject(new Error("A build is already running"));
        const tsx = join(this.#repoRoot, "node_modules", "tsx", "dist", "cli.mjs");
        if (!existsSync(tsx))
            return Promise.reject(new Error("tsx is not installed in the checkout; run pnpm install first"));

        // The names come from validated settings (PLUGIN_NAME_PATTERN) and are one argument, never a shell string.
        const args = [
            tsx,
            join("scripts", "build.ts"),
            ...(mode === "production" ? ["--production"] : []),
            ...(exclude.length ? [`--exclude=${exclude.join(",")}`] : []),
        ];
        this.#log.info(`Build started (${mode})`);
        const child = spawn(process.execPath, args, {
            cwd: this.#repoRoot,
            // Electron's binary acts as plain Node with this set.
            env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", FORCE_COLOR: "0" },
            windowsHide: true,
            shell: false,
        });
        this.#child = child;
        child.stdout.setEncoding("utf8").on("data", (text: string) => emit({ type: "output", stream: "stdout", text }));
        child.stderr.setEncoding("utf8").on("data", (text: string) => emit({ type: "output", stream: "stderr", text }));

        return new Promise(resolve => {
            child.on("error", error => {
                emit({ type: "output", stream: "stderr", text: `${error.message}\n` });
            });
            child.on("close", code => {
                this.#child = null;
                this.#log.info(`Build exited with code ${String(code)}`);
                resolve(code);
            });
        });
    }

    cancel(): void {
        if (!this.#child) return;
        this.#log.warn("Build cancelled");
        this.#child.kill();
    }
}
