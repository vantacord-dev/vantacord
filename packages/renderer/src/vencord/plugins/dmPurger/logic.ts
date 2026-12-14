// SPDX-License-Identifier: GPL-3.0-or-later
// Vantacord: rewrite of Nightcord's dmPurger (https://source.nightcord.st/nightcord/nightcord, src/nightcordplugins/dmPurger
// at d3cca3f). Its email login, PowerShell unzip and native file helpers are gone: the package is read here, in the
// page, from a file you pick. The parts below need no Discord, so tests load them directly.

export type ChannelKind = "dm" | "group";

export interface PackageChannel {
    id: string;
    kind: ChannelKind;
    name?: string;
    recipients: string[];
    messageIds: string[];
}

export interface DataPackage {
    /** The account the package belongs to, from account/user.json. */
    userId?: string;
    channels: PackageChannel[];
}

/** A Discord ID. Checked before an ID goes into a request path, so a package cannot point a request elsewhere. */
export const SNOWFLAKE = /^\d{15,21}$/;

const CHANNEL_FILE = /(?:^|\/)messages\/c(\d+)\/(channel|messages)\.json$/i;
const USER_FILE = /(?:^|\/)account\/user\.json$/i;
const INDEX_FILE = /(?:^|\/)messages\/index\.json$/i;

interface ZipEntry {
    name: string;
    method: number;
    size: number;
    offset: number;
}

async function view(blob: Blob, start: number, end: number) {
    return new DataView(await blob.slice(start, end).arrayBuffer());
}

/** Lists a ZIP archive's entries from its central directory (PKWARE APPNOTE 6.3.10), ZIP64 included. */
async function listEntries(zip: Blob): Promise<ZipEntry[]> {
    const tailStart = Math.max(0, zip.size - 0xffff - 22);
    const tail = await view(zip, tailStart, zip.size);
    let end = tail.byteLength - 22;
    while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error("This file is not a zip archive.");

    let count = tail.getUint16(end + 10, true);
    let dirSize = tail.getUint32(end + 12, true);
    let dirOffset = tail.getUint32(end + 16, true);
    if (count === 0xffff || dirSize === 0xffffffff || dirOffset === 0xffffffff) {
        const locator = end - 20;
        if (locator < 0 || tail.getUint32(locator, true) !== 0x07064b50) throw new Error("The zip archive is damaged.");
        const recordAt = Number(tail.getBigUint64(locator + 8, true));
        const record = await view(zip, recordAt, recordAt + 56);
        if (record.getUint32(0, true) !== 0x06064b50) throw new Error("The zip archive is damaged.");
        count = Number(record.getBigUint64(32, true));
        dirSize = Number(record.getBigUint64(40, true));
        dirOffset = Number(record.getBigUint64(48, true));
    }

    const dir = await view(zip, dirOffset, dirOffset + dirSize);
    const decoder = new TextDecoder();
    const entries: ZipEntry[] = [];
    for (let at = 0, i = 0; i < count; i++) {
        if (dir.getUint32(at, true) !== 0x02014b50) throw new Error("The zip archive is damaged.");
        const nameLength = dir.getUint16(at + 28, true);
        const extraLength = dir.getUint16(at + 30, true);
        const name = decoder.decode(new Uint8Array(dir.buffer, dir.byteOffset + at + 46, nameLength));
        const uncompressed = dir.getUint32(at + 24, true);
        let size = dir.getUint32(at + 20, true);
        let offset = dir.getUint32(at + 42, true);
        // The ZIP64 field holds, in this order, each of these values that the header set to 0xFFFFFFFF.
        for (let field = at + 46 + nameLength; field < at + 46 + nameLength + extraLength; ) {
            const fieldLength = dir.getUint16(field + 2, true);
            if (dir.getUint16(field, true) === 1) {
                let value = field + 4;
                if (uncompressed === 0xffffffff) value += 8;
                if (size === 0xffffffff) {
                    size = Number(dir.getBigUint64(value, true));
                    value += 8;
                }
                if (offset === 0xffffffff) offset = Number(dir.getBigUint64(value, true));
            }
            field += 4 + fieldLength;
        }
        entries.push({ name, method: dir.getUint16(at + 10, true), size, offset });
        at += 46 + nameLength + extraLength + dir.getUint16(at + 32, true);
    }
    return entries;
}

async function readJson(zip: Blob, entry: ZipEntry): Promise<any> {
    const header = await view(zip, entry.offset, entry.offset + 30);
    if (header.getUint32(0, true) !== 0x04034b50) throw new Error(`The zip archive is damaged at ${entry.name}.`);
    const start = entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const data = zip.slice(start, start + entry.size);
    if (entry.method === 0) return JSON.parse(await data.text());
    if (entry.method !== 8) throw new Error(`${entry.name} uses a compression this reader does not know.`);
    return new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).json();
}

function kindOf(type: unknown): ChannelKind | undefined {
    const value = String(type);
    if (value === "DM" || value === "1") return "dm";
    if (value === "GROUP_DM" || value === "3") return "group";
    return undefined;
}

/**
 * Reads the DMs and group DMs of a Discord data package (the package.zip Discord emails you). Server channels are
 * left out without reading their messages.
 */
export async function readDataPackage(zip: Blob): Promise<DataPackage> {
    const files = new Map<string, { channel?: ZipEntry; messages?: ZipEntry; }>();
    let userFile: ZipEntry | undefined;
    let indexFile: ZipEntry | undefined;
    for (const entry of await listEntries(zip)) {
        if (USER_FILE.test(entry.name)) userFile = entry;
        else if (INDEX_FILE.test(entry.name)) indexFile = entry;
        const match = CHANNEL_FILE.exec(entry.name);
        if (!match) continue;
        const slot = files.get(match[1]!) ?? {};
        slot[match[2]!.toLowerCase() as "channel" | "messages"] = entry;
        files.set(match[1]!, slot);
    }
    if (!files.size) throw new Error("No messages found. Pick the package.zip that Discord emailed you.");

    const userId = userFile ? String((await readJson(zip, userFile))?.id ?? "") || undefined : undefined;
    const names: Record<string, unknown> = indexFile ? await readJson(zip, indexFile) : {};
    const channels: PackageChannel[] = [];
    for (const [folderId, { channel, messages }] of files) {
        if (!channel || !messages) continue;
        const info = await readJson(zip, channel);
        const kind = kindOf(info?.type);
        const id = String(info?.id ?? folderId);
        if (!kind || !SNOWFLAKE.test(id)) continue;
        const list = await readJson(zip, messages);
        const messageIds = (Array.isArray(list) ? list : [])
            .map(message => String(message?.ID ?? message?.id ?? ""))
            .filter(messageId => SNOWFLAKE.test(messageId));
        if (!messageIds.length) continue;
        channels.push({
            id,
            kind,
            name: typeof names?.[id] === "string" ? (names[id] as string) : undefined,
            recipients: Array.isArray(info.recipients) ? info.recipients.map(String) : [],
            messageIds,
        });
    }
    return { userId, channels };
}

/** The channels to clear: every DM, group DMs if asked, minus any channel or DM partner in `keep`. */
export function pickChannels(pkg: DataPackage, options: { includeGroups: boolean; keep: string; }): PackageChannel[] {
    const keep = new Set(options.keep.split(/[\s,]+/).filter(Boolean));
    return pkg.channels.filter(channel =>
        (channel.kind === "dm" || options.includeGroups) &&
        !keep.has(channel.id) &&
        !(channel.kind === "dm" && channel.recipients.some(user => user !== pkg.userId && keep.has(user))),
    );
}

export type Outcome = "gone" | "skipped" | "noAccess" | "failed";

/** What a failed delete means, from Discord's HTTP status and JSON error code. */
export function outcomeOf(status: number | undefined, code: number | undefined): Outcome {
    if (code === 10003 || code === 50001) return "noAccess"; // unknown channel, missing access: skip the channel
    if (code === 10008 || status === 404) return "gone"; // unknown message: already deleted
    if (code === 50021 || status === 403) return "skipped"; // system message, or not allowed
    return "failed";
}

export interface Progress {
    index: number;
    deleted: number;
    gone: number;
    skipped: number;
    failed: number;
}

export const emptyProgress = (): Progress => ({ index: 0, deleted: 0, gone: 0, skipped: 0, failed: 0 });

/** Deletes one message. Resolves "deleted", why it was not deleted, or how many ms Discord asked to wait. */
export type DeleteFn = (channelId: string, messageId: string) => Promise<"deleted" | Outcome | number>;

export interface PurgeHooks {
    /** Checked before each delete; false once paused or discarded. */
    keepGoing(): boolean;
    wait(ms: number): Promise<void>;
    /** The pause between deletes, read each time so a settings change applies at once. */
    delay(): number;
    /** After each result, or with `waitMs` when Discord asked to slow down. */
    onStep(channelId: string, waitMs?: number): void;
}

/**
 * Works through `items` ("channelId/messageId", grouped by channel) from `progress.index`, counting into `progress`.
 * Resolves "done" at the end, "stopped" once keepGoing() is false, "failing" after ten failures in a row.
 */
export async function purge(
    items: readonly string[],
    progress: Progress,
    del: DeleteFn,
    hooks: PurgeHooks,
): Promise<"done" | "stopped" | "failing"> {
    let failedInARow = 0;
    while (progress.index < items.length) {
        if (!hooks.keepGoing()) return "stopped";
        const [channelId, messageId] = items[progress.index]!.split("/") as [string, string];
        const result = await del(channelId, messageId);
        if (typeof result === "number") {
            hooks.onStep(channelId, result);
            await hooks.wait(result);
            continue; // the same message again
        }
        progress.index++;
        if (result === "noAccess") {
            // No access to the channel any more: skip the rest of its messages instead of asking for each one.
            progress.skipped++;
            while (items[progress.index]?.startsWith(`${channelId}/`)) {
                progress.index++;
                progress.skipped++;
            }
        } else progress[result]++;
        hooks.onStep(channelId);
        failedInARow = result === "failed" ? failedInARow + 1 : 0;
        if (failedInARow >= 10) return "failing";
        if (progress.index < items.length) await hooks.wait(hooks.delay());
    }
    return "done";
}
