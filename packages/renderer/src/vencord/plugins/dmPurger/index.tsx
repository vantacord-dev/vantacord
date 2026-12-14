// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: rewrite of Nightcord's dmPurger (https://source.nightcord.st/nightcord/nightcord, src/nightcordplugins/dmPurger
// at d3cca3f); the deletion loop follows its purgerEngine. Left out: the email login and automatic data requests, the
// PowerShell unzip, the log file of deleted messages, the reaction cleanup and the automatic resume at startup.
/*
 * Nightcord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { definePluginSettings } from "@api/Settings";
import { Button } from "@components/Button";
import { Notice } from "@components/Notice";
import { Paragraph } from "@components/Paragraph";
import { sleep } from "@utils/misc";
import { useForceUpdater } from "@utils/react";
import definePlugin, { OptionType } from "@utils/types";
import { chooseFile } from "@utils/web";
import { Alerts, RestAPI, UserStore, useEffect } from "@webpack/common";

import {
    type DataPackage,
    emptyProgress,
    outcomeOf,
    pickChannels,
    type Progress,
    purge,
    readDataPackage,
    SNOWFLAKE,
} from "./logic";

const QUEUE_KEY = "DmPurger_queue";
const PROGRESS_KEY = "DmPurger_progress";

type Status = "idle" | "reading" | "ready" | "running" | "paused" | "done";

interface Queue {
    /** "channelId/messageId", grouped by channel. */
    items: string[];
    names: Record<string, string>;
}

let status: Status = "idle";
let note = "";
let pkg: DataPackage | null = null;
let queue: Queue = { items: [], names: {} };
let progress = emptyProgress();
/** The job whose loop is alive, which can outlast a pause by one request or wait. */
let liveJob: Queue | null = null;
const listeners = new Set<() => void>();

function update(nextStatus = status, nextNote = note) {
    status = nextStatus;
    note = nextNote;
    listeners.forEach(listener => listener());
}

const saveProgress = () => DataStore.set(PROGRESS_KEY, progress).catch(() => {});

const settings = definePluginSettings({
    includeGroups: {
        type: OptionType.BOOLEAN,
        description: "Also delete your messages in group DMs",
        default: false,
    },
    keep: {
        type: OptionType.STRING,
        description: "Leave these alone: user IDs of DM partners or channel IDs, separated by commas",
        default: "",
    },
    delay: {
        type: OptionType.SLIDER,
        description: "Wait between deletions, in milliseconds",
        markers: [500, 1000, 1500, 2000, 3000, 5000],
        default: 1500,
        stickToMarkers: false,
    },
    panel: {
        type: OptionType.COMPONENT,
        description: "Pick your data package and run the deletion.",
        component: () => <Panel />,
    },
});

async function deleteMessage(channelId: string, messageId: string) {
    try {
        await RestAPI.del({ url: `/channels/${channelId}/messages/${messageId}` });
        return "deleted" as const;
    } catch (error: any) {
        const httpStatus = error?.status ?? error?.statusCode;
        if (httpStatus === 429) return (Number(error?.body?.retry_after) || 2) * 1000 + 250;
        return outcomeOf(httpStatus, error?.body?.code);
    }
}

async function run() {
    const job = queue;
    if (liveJob === job) return; // its loop from before a quick pause and resume is still alive and carries on
    liveJob = job;
    try {
        const end = await purge(job.items, progress, deleteMessage, {
            keepGoing: () => status === "running" && queue === job,
            wait: sleep,
            delay: () => Math.max(300, settings.store.delay),
            onStep(channelId, waitMs) {
                if (queue !== job) return; // discarded while a request was out
                if (!waitMs) void saveProgress();
                if (status !== "running") return update(); // paused meanwhile: new counts, same note
                const name = job.names[channelId] ?? channelId;
                update(status, waitMs ? `Discord asked to slow down; waiting ${Math.ceil(waitMs / 1000)} s` : `Working in ${name}`);
            },
        });
        if (queue !== job) return;
        if (end === "done") {
            update("done", "");
            await DataStore.delMany([QUEUE_KEY, PROGRESS_KEY]).catch(() => {});
        } else if (end === "failing") {
            update("paused", "Ten deletions in a row failed, so it paused. Check your connection, then resume.");
        }
    } finally {
        if (liveJob === job) liveJob = null;
    }
}

function pause() {
    if (status !== "running") return;
    update("paused", "Paused.");
    void saveProgress();
}

function resume() {
    if (status !== "paused") return;
    update("running", "");
    void run();
}

function discard() {
    queue = { items: [], names: {} };
    progress = emptyProgress();
    pkg = null;
    update("idle", "");
    void DataStore.delMany([QUEUE_KEY, PROGRESS_KEY]).catch(() => {});
}

async function choosePackage() {
    const file = await chooseFile(".zip");
    if (!file) return;
    update("reading", "Reading the package…");
    try {
        const read = await readDataPackage(file);
        const me = UserStore.getCurrentUser()?.id;
        if (read.userId && read.userId !== me) throw new Error("This package belongs to another account.");
        pkg = read;
        update("ready", "");
    } catch (error: any) {
        pkg = null;
        update("idle", String(error?.message ?? error));
    }
}

function start(channels: ReturnType<typeof pickChannels>) {
    const items = channels.flatMap(channel => channel.messageIds.map(messageId => `${channel.id}/${messageId}`));
    queue = { items, names: Object.fromEntries(channels.map(channel => [channel.id, channel.name ?? channel.id])) };
    progress = emptyProgress();
    pkg = null;
    update("running", "");
    void DataStore.set(QUEUE_KEY, queue).catch(() => {});
    void saveProgress();
    void run();
}

function confirmStart() {
    if (!pkg) return;
    const channels = pickChannels(pkg, settings.store);
    const count = channels.reduce((sum, channel) => sum + channel.messageIds.length, 0);
    if (!count) return update("ready", "Nothing to delete with these settings.");
    Alerts.show({
        title: "Delete your messages?",
        body: `This deletes ${count.toLocaleString()} of your messages in ${channels.length.toLocaleString()} conversations. Deleted messages cannot be brought back.`,
        confirmText: "Delete them",
        cancelText: "Cancel",
        onConfirm: () => start(channels),
    });
}

async function loadSaved() {
    try {
        const [savedQueue, savedProgress] = await Promise.all([DataStore.get<Queue>(QUEUE_KEY), DataStore.get<Progress>(PROGRESS_KEY)]);
        if (status !== "idle" || !savedQueue?.items?.length || !savedProgress) return;
        // Saved data is checked like a package, since it ends up in request paths.
        if (!savedQueue.items.every(item => item.split("/").length === 2 && item.split("/").every(id => SNOWFLAKE.test(id)))) return;
        if (savedProgress.index >= savedQueue.items.length) return;
        queue = savedQueue;
        progress = savedProgress;
        update("paused", "A deletion was interrupted. Resume it, or discard it.");
    } catch {
        // No IndexedDB: nothing to resume.
    }
}

function Panel() {
    const forceUpdate = useForceUpdater();
    const { includeGroups, keep } = settings.use(["includeGroups", "keep"]);
    useEffect(() => {
        listeners.add(forceUpdate);
        return () => void listeners.delete(forceUpdate);
    }, []);

    const total = queue.items.length;
    const busy = status === "running" || status === "paused" || status === "done";
    const preview = status === "ready" && pkg ? pickChannels(pkg, { includeGroups, keep }) : [];
    return (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <Paragraph>
                Ask Discord for your data in User Settings → Data &amp; Privacy → Request all of my Data, with Messages
                ticked. When the email arrives, download package.zip and choose it here. Only your own messages in DMs
                (and group DMs, if you turn that on) are deleted, and only after you confirm.
            </Paragraph>
            {status === "ready" && (
                <Paragraph>
                    {preview.reduce((sum, channel) => sum + channel.messageIds.length, 0).toLocaleString()} messages in{" "}
                    {preview.length.toLocaleString()} conversations match your settings.
                </Paragraph>
            )}
            {busy && (
                <Paragraph>
                    {progress.index.toLocaleString()} of {total.toLocaleString()} done: {progress.deleted.toLocaleString()}{" "}
                    deleted, {progress.gone.toLocaleString()} already gone, {progress.skipped.toLocaleString()} skipped,{" "}
                    {progress.failed.toLocaleString()} failed.
                </Paragraph>
            )}
            {note && <Notice variant={status === "idle" ? "danger" : "info"}>{note}</Notice>}
            <div style={{ display: "flex", gap: 8 }}>
                {(status === "idle" || status === "ready" || status === "done") && (
                    <Button variant="secondary" onClick={() => void choosePackage()}>
                        Choose package.zip
                    </Button>
                )}
                {status === "ready" && (
                    <Button variant="dangerPrimary" onClick={confirmStart}>
                        Delete…
                    </Button>
                )}
                {status === "running" && <Button onClick={pause}>Pause</Button>}
                {status === "paused" && <Button onClick={resume}>Resume</Button>}
                {(status === "paused" || status === "done") && (
                    <Button variant="secondary" onClick={discard}>
                        {status === "done" ? "Clear" : "Discard"}
                    </Button>
                )}
            </div>
        </div>
    );
}

export default definePlugin({
    name: "DmPurger",
    description:
        "Deletes your own messages in DMs, and group DMs if you choose, using the data package Discord sends you. Nothing is deleted until you confirm.",
    authors: [{ name: "Nightcord", id: 0n }],
    settings,
    start() {
        void loadSaved();
    },
    stop() {
        pause();
    },
});
