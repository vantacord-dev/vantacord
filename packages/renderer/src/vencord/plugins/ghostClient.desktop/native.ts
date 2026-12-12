// SPDX-License-Identifier: GPL-3.0-or-later

// GhostClient's main-process helpers, written for Vantacord. Instances find each other through small
// files in <Vantacord data>/state/ghost, which only this user can write. Nothing here starts a
// process, opens a network connection, or reads anything of Discord's. Every export can be called
// by the page.

import { BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "fs";
import { join } from "path";

import {
    channelFromExecutable,
    CHANNELS,
    checkStatus,
    type Command,
    COMMAND_TTL_MS,
    type InstanceStatus,
    type InstanceView,
    isChannel,
    isCommand,
    type MicOwner,
    STALE_MS,
    type SyncResult,
} from "./state";

const WINDOWS_FOLDERS = { stable: "Discord", ptb: "DiscordPTB", canary: "DiscordCanary", development: "DiscordDevelopment" };

// The patcher bundle runs from <Vantacord data>/dist; every Discord channel shares that folder.
const dir = () => join(__dirname, "..", "state", "ghost");

function selfChannel() {
    const channel = channelFromExecutable(process.execPath);
    if (!channel) throw new Error("GhostClient does not recognize this Discord build.");
    return channel;
}

function readJson(file: string): unknown {
    try {
        return JSON.parse(readFileSync(file, "utf8"));
    } catch {
        return undefined; // Missing or half-written: the next check reads it again.
    }
}

function writeJson(file: string, value: unknown): void {
    mkdirSync(dir(), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
    renameSync(tmp, file);
}

// Signal 0 only checks that the process exists.
function isAlive(pid: unknown): boolean {
    if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
    try {
        process.kill(pid, 0);
        return true;
    } catch (e) {
        return (e as NodeJS.ErrnoException).code === "EPERM";
    }
}

function readMic(): MicOwner | null {
    const m = readJson(join(dir(), "mic.json")) as MicOwner | undefined;
    return m && isChannel(m.channel) && typeof m.at === "number" ? { channel: m.channel, at: m.at } : null;
}

function isInstalled(channel: keyof typeof WINDOWS_FOLDERS): boolean {
    const root = process.platform === "win32" ? process.env["LOCALAPPDATA"] : undefined;
    return Boolean(root && existsSync(join(root, WINDOWS_FOLDERS[channel])));
}

/** Records this instance's status and returns every instance, the microphone owner and commands for this one. */
export function sync(_event: IpcMainInvokeEvent, rawStatus: unknown): SyncResult {
    const self = selfChannel();
    const status = checkStatus(rawStatus);
    const now = Date.now();
    writeJson(join(dir(), `${self}.json`), { channel: self, pid: process.pid, at: now, status });

    const instances: InstanceView[] = [];
    for (const channel of CHANNELS) {
        const rec = readJson(join(dir(), `${channel}.json`)) as { pid?: unknown; at?: unknown; status?: unknown } | undefined;
        const at = typeof rec?.at === "number" ? rec.at : null;
        const running = at !== null && now - at < STALE_MS && isAlive(rec?.pid);
        let recStatus: InstanceStatus | null = null;
        try {
            recStatus = running ? checkStatus(rec?.status) : null;
        } catch {
            // A damaged file shows the instance without details.
        }
        const view = { channel, installed: isInstalled(channel), linked: at !== null, running, status: recStatus, lastSeen: at };
        if (view.installed || view.linked) instances.push(view);
    }

    // shortcut: a command written between this read and the delete is lost; fine for clicks a person repeats.
    const inbox = join(dir(), `${self}.commands.json`);
    const queued = readJson(inbox);
    rmSync(inbox, { force: true });
    const commands: Command[] = Array.isArray(queued)
        ? queued.filter(c => isCommand(c?.command) && typeof c.at === "number" && now - c.at < COMMAND_TTL_MS).map(c => c.command)
        : [];

    return { self, instances, mic: readMic(), commands };
}

/** This instance takes the microphone; the others mute themselves when they see it. */
export function claimMic(_event: IpcMainInvokeEvent): MicOwner {
    const owner = { channel: selfChannel(), at: Date.now() };
    writeJson(join(dir(), "mic.json"), owner);
    return owner;
}

/** Queues a command for another linked instance, which carries it out at its next check. */
export function send(_event: IpcMainInvokeEvent, target: unknown, command: unknown): void {
    if (!isChannel(target) || !isCommand(command)) throw new Error("Invalid command.");
    const inbox = join(dir(), `${target}.commands.json`);
    const queued = readJson(inbox);
    const list = Array.isArray(queued) ? queued.slice(-19) : [];
    writeJson(inbox, [...list, { command, at: Date.now() }]);
}

/** Brings this instance's window to the front. */
export function focusWindow(event: IpcMainInvokeEvent): void {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
}

/** Removes a linked instance that is not running from the list. */
export function forget(_event: IpcMainInvokeEvent, channel: unknown): void {
    if (!isChannel(channel)) throw new Error("Unknown instance.");
    const rec = readJson(join(dir(), `${channel}.json`)) as { pid?: unknown; at?: unknown } | undefined;
    if (typeof rec?.at === "number" && Date.now() - rec.at < STALE_MS && isAlive(rec.pid))
        throw new Error("That instance is running.");
    rmSync(join(dir(), `${channel}.json`), { force: true });
    rmSync(join(dir(), `${channel}.commands.json`), { force: true });
}
