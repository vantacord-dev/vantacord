// SPDX-License-Identifier: GPL-3.0-or-later

import { execFile, spawn } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";

import type { Logger, ReleaseChannel } from "@vantacord/shared";

import { exists } from "./fsutil";
import type { DiscordInstallation, RunningProcess } from "./types";

const run = promisify(execFile);

/** Executable names per channel and platform. */
export const PROCESS_NAMES: Record<"win32" | "darwin" | "linux", Record<ReleaseChannel, string>> = {
    win32: { stable: "Discord.exe", ptb: "DiscordPTB.exe", canary: "DiscordCanary.exe" },
    darwin: { stable: "Discord", ptb: "Discord PTB", canary: "Discord Canary" },
    linux: { stable: "Discord", ptb: "DiscordPTB", canary: "DiscordCanary" },
};

function namesFor(platform: NodeJS.Platform): Record<ReleaseChannel, string> {
    return platform === "win32"
        ? PROCESS_NAMES.win32
        : platform === "darwin"
          ? PROCESS_NAMES.darwin
          : PROCESS_NAMES.linux;
}

function channelOf(processName: string, platform: NodeJS.Platform): ReleaseChannel | null {
    const names = namesFor(platform);
    const match = (Object.keys(names) as ReleaseChannel[]).find(channel =>
        platform === "win32"
            ? names[channel].toLowerCase() === processName.toLowerCase()
            : names[channel] === processName,
    );
    return match ?? null;
}

/** Parses `tasklist /FO CSV /NH` output. */
export function parseTasklist(output: string): { pid: number; name: string }[] {
    const rows: { pid: number; name: string }[] = [];
    for (const line of output.split(/\r?\n/)) {
        const cells = [...line.matchAll(/"([^"]*)"/g)].map(m => m[1] ?? "");
        const pid = Number(cells[1]);
        if (cells[0] && Number.isInteger(pid) && pid > 0) rows.push({ name: cells[0], pid });
    }
    return rows;
}

/** Parses `ps -A -o pid=,comm=` output; comm may be a full path on macOS. */
export function parsePs(output: string): { pid: number; name: string }[] {
    const rows: { pid: number; name: string }[] = [];
    for (const line of output.split("\n")) {
        const match = /^\s*(\d+)\s+(.+?)\s*$/.exec(line);
        if (!match) continue;
        const command = match[2] ?? "";
        rows.push({ pid: Number(match[1]), name: command.split("/").pop() ?? command });
    }
    return rows;
}

export async function listDiscordProcesses(platform: NodeJS.Platform = process.platform): Promise<RunningProcess[]> {
    const rows =
        platform === "win32"
            ? parseTasklist((await run("tasklist.exe", ["/FO", "CSV", "/NH"], { windowsHide: true })).stdout)
            : parsePs((await run("ps", ["-A", "-o", "pid=,comm="])).stdout);
    const out: RunningProcess[] = [];
    for (const row of rows) {
        const channel = channelOf(row.name, platform);
        if (channel) out.push({ pid: row.pid, name: row.name, channel });
    }
    return out;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Closes every process of a channel: a normal close request first, then a forced kill for
 * whatever remains after the grace period. Resolves once none are left, or throws.
 */
export async function closeDiscord(
    channel: ReleaseChannel,
    log: Logger,
    { platform = process.platform, graceMs = 5000 }: { platform?: NodeJS.Platform; graceMs?: number } = {},
): Promise<void> {
    const name = namesFor(platform)[channel];
    const running = async () => (await listDiscordProcesses(platform)).filter(p => p.channel === channel);
    if (!(await running()).length) return;

    log.info(`Closing ${name}`);
    const request = async (force: boolean) => {
        try {
            if (platform === "win32")
                await run("taskkill.exe", ["/IM", name, "/T", ...(force ? ["/F"] : [])], { windowsHide: true });
            else await run("pkill", [force ? "-KILL" : "-TERM", "-x", name]);
        } catch {
            // Exit codes signal "nothing matched" or partial success; the process list below decides.
        }
    };

    await request(false);
    for (let waited = 0; waited < graceMs; waited += 250) {
        if (!(await running()).length) return;
        await sleep(250);
    }
    log.warn(`${name} did not exit in ${graceMs}ms; forcing it to close`);
    await request(true);
    for (let waited = 0; waited < 5000; waited += 250) {
        if (!(await running()).length) return;
        await sleep(250);
    }
    throw new Error(`Could not close ${name}. Close it manually and try again.`);
}

/** Starts Discord detached from the injector, the way its own shortcut does. */
export async function startDiscord(
    installation: DiscordInstallation,
    log: Logger,
    platform: NodeJS.Platform = process.platform,
) {
    if (!installation.channel) throw new Error("Cannot start an installation with an unknown channel");
    const name = namesFor(platform)[installation.channel];
    let command: string;
    let args: string[];
    if (platform === "win32") {
        const updater = join(installation.installDir, "Update.exe");
        if (await exists(updater)) {
            command = updater;
            args = ["--processStart", name];
        } else {
            command = join(installation.resourcesDir, "..", name);
            args = [];
        }
    } else if (platform === "darwin") {
        command = "open";
        args = [installation.installDir];
    } else {
        command = join(installation.resourcesDir, "..", name);
        args = [];
    }
    log.info(`Starting ${installation.name}`);
    const child = spawn(command, args, { detached: true, stdio: "ignore", windowsHide: false });
    child.on("error", error => log.error(`Failed to start ${installation.name}`, error));
    child.unref();
}

/** Starts a downloaded, hash-checked setup program on its own; the injector quits right after so it can replace it. */
export function runSetup(path: string, log: Logger): void {
    log.info(`Starting ${path}`);
    const child = spawn(path, [], { detached: true, stdio: "ignore" });
    child.on("error", error => log.error("The setup did not start", error));
    child.unref();
}
