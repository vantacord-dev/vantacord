// SPDX-License-Identifier: GPL-3.0-or-later

import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

import type { ReleaseChannel } from "@vantacord/shared";
import { compareVersions, isReleaseChannel, RELEASE_CHANNEL_LABELS } from "@vantacord/shared";

import type { ArchiveInfo } from "./asar";
import { readArchive, readArchiveText } from "./asar";
import { exists, isDirectory, isWritableDir, readJsonFile } from "./fsutil";
import { identifyMod, LOADER_FORMAT, parseLoaderInfo } from "./loader";
import type { Environment, InjectorPaths } from "./paths";
import type { InstallState } from "./state";
import type { DiscordInstallation, InstallationInfo, InstallationStatus } from "./types";

const WINDOWS_FOLDERS: Record<ReleaseChannel, string> = {
    stable: "Discord",
    ptb: "DiscordPTB",
    canary: "DiscordCanary",
};
const MAC_BUNDLES: Record<ReleaseChannel, string> = {
    stable: "Discord.app",
    ptb: "Discord PTB.app",
    canary: "Discord Canary.app",
};
const LINUX_FOLDERS = [
    "discord",
    "Discord",
    "discord-ptb",
    "discordptb",
    "DiscordPTB",
    "discord-canary",
    "discordcanary",
    "DiscordCanary",
];

export function installationId(installDir: string, platform: NodeJS.Platform = process.platform): string {
    const normalized = resolve(installDir);
    return createHash("sha256")
        .update(platform === "win32" || platform === "darwin" ? normalized.toLowerCase() : normalized)
        .digest("hex")
        .slice(0, 12);
}

/** The newest app-x.y.z folder in a Squirrel install directory, compared numerically. */
async function latestAppVersionDir(installDir: string): Promise<string | null> {
    let entries: string[];
    try {
        entries = await readdir(installDir);
    } catch {
        return null;
    }
    const versions = [];
    for (const name of entries) {
        if (/^app-\d+(\.\d+)*$/.test(name) && (await isDirectory(join(installDir, name)))) versions.push(name);
    }
    versions.sort((a, b) => compareVersions(b.slice(4), a.slice(4)));
    return versions[0] ? join(installDir, versions[0]) : null;
}

/** Candidate resources folders for the platform; each is checked by inspectResources. */
export async function candidateResourceDirs({ platform, env, home }: Environment): Promise<string[]> {
    const out: string[] = [];
    if (platform === "win32") {
        const roots = [
            env["LOCALAPPDATA"],
            env["PROGRAMDATA"] && env["USERNAME"] ? join(env["PROGRAMDATA"], env["USERNAME"]) : undefined,
        ];
        for (const root of roots) {
            if (!root) continue;
            for (const folder of Object.values(WINDOWS_FOLDERS)) {
                const appDir = await latestAppVersionDir(join(root, folder));
                if (appDir) out.push(join(appDir, "resources"));
            }
        }
    } else if (platform === "darwin") {
        for (const root of ["/Applications", join(home, "Applications")]) {
            for (const bundle of Object.values(MAC_BUNDLES)) out.push(join(root, bundle, "Contents", "Resources"));
        }
    } else {
        const roots = [
            "/usr/share",
            "/usr/lib64",
            "/usr/lib",
            "/opt",
            join(home, ".local", "share"),
            join(home, ".dvm"),
        ];
        for (const root of roots) for (const folder of LINUX_FOLDERS) out.push(join(root, folder, "resources"));
        for (const flatpakRoot of ["/var/lib/flatpak/app", join(home, ".local", "share", "flatpak", "app")]) {
            for (const appId of [
                "com.discordapp.Discord",
                "com.discordapp.DiscordCanary",
                "com.discordapp.DiscordPTB",
            ]) {
                const files = join(flatpakRoot, appId, "current", "active", "files");
                let entries: string[];
                try {
                    entries = await readdir(files);
                } catch {
                    continue;
                }
                for (const entry of entries) out.push(join(files, entry, "resources"));
            }
        }
        out.push("/snap/discord/current/usr/share/discord/resources");
    }
    return out;
}

/** The folder identifying an installation across updates. */
function installDirFor(resourcesDir: string): string {
    const parent = dirname(resourcesDir);
    if (/^app-\d+(\.\d+)*$/.test(basename(parent))) return dirname(parent); // Windows Squirrel layout
    if (basename(resourcesDir) === "Resources" && basename(parent) === "Contents") return dirname(parent); // macOS bundle
    return parent;
}

function channelFromName(path: string): ReleaseChannel | null {
    const lower = path.toLowerCase();
    if (lower.includes("canary")) return "canary";
    if (lower.includes("ptb")) return "ptb";
    if (/discord/.test(lower)) return "stable";
    return null;
}

interface BuildInfo {
    releaseChannel?: unknown;
    version?: unknown;
}

/** Reads a resources folder into a DiscordInstallation, or null if it holds no Discord archive. */
export async function inspectResources(
    resourcesDir: string,
    source: "auto" | "manual",
): Promise<DiscordInstallation | null> {
    const hasArchive =
        (await exists(join(resourcesDir, "app.asar"))) || (await exists(join(resourcesDir, "_app.asar")));
    if (!hasArchive) return null;

    const buildInfo = await readJsonFile<BuildInfo>(join(resourcesDir, "build_info.json")).catch(() => null);
    const installDir = installDirFor(resourcesDir);
    const channel = isReleaseChannel(buildInfo?.releaseChannel)
        ? buildInfo.releaseChannel
        : channelFromName(installDir);
    const discordVersion = typeof buildInfo?.version === "string" ? buildInfo.version : null;

    return {
        id: installationId(installDir),
        name: channel
            ? `Discord${channel === "stable" ? "" : ` ${RELEASE_CHANNEL_LABELS[channel]}`}`
            : basename(installDir),
        channel,
        discordVersion,
        installDir,
        resourcesDir,
        source,
        writable: await isWritableDir(resourcesDir),
    };
}

/**
 * Turns a folder the user picked into a resources folder: accepts the resources folder itself, an
 * app-x.y.z folder, a Squirrel install folder (newest version wins) or a macOS .app bundle.
 */
export async function resolveManualPath(selected: string): Promise<string | null> {
    const candidates = [selected, join(selected, "resources"), join(selected, "Contents", "Resources")];
    const latest = await latestAppVersionDir(selected);
    if (latest) candidates.push(join(latest, "resources"));
    for (const dir of candidates) {
        if ((await exists(join(dir, "app.asar"))) || (await exists(join(dir, "_app.asar")))) return resolve(dir);
    }
    return null;
}

async function tryReadArchive(
    path: string,
): Promise<{ info: ArchiveInfo | null; error: string | null; present: boolean }> {
    if (!(await exists(path))) return { info: null, error: null, present: false };
    try {
        return { info: await readArchive(path), error: null, present: true };
    } catch (error) {
        return { info: null, error: error instanceof Error ? error.message : String(error), present: true };
    }
}

export interface StatusContext {
    paths: InjectorPaths;
    /** Vantacord version this injector installs. */
    version: string;
    state: InstallState;
}

/** Decides the status shown for an installation. Read-only. */
export async function evaluateStatus(
    installation: DiscordInstallation,
    ctx: StatusContext,
): Promise<InstallationStatus> {
    const { resourcesDir } = installation;
    const base = { vantacordVersion: null, otherMod: null } as const;
    const versionKnown = installation.discordVersion !== null;

    if (await isDirectory(join(resourcesDir, "app"))) {
        return {
            ...base,
            status: "unsupported",
            otherMod: "a client mod using resources/app",
            reason: "A resources/app folder overrides app.asar, which means another client mod is installed. Uninstall it first.",
            compatibility: "incompatible",
        };
    }

    const app = await tryReadArchive(join(resourcesDir, "app.asar"));
    const original = await tryReadArchive(join(resourcesDir, "_app.asar"));
    const originalOk = original.info?.kind === "discord";

    if (!app.present && !original.present) {
        return { ...base, status: "corrupt", reason: "No Discord app archive found.", compatibility: "unknown" };
    }

    if (!app.present || !app.info) {
        if (originalOk) {
            return {
                ...base,
                status: "repair-required",
                reason: app.present
                    ? `The loader is damaged: ${app.error ?? "unreadable"}.`
                    : "The Vantacord loader is missing.",
                compatibility: "compatible",
            };
        }
        return {
            ...base,
            status: "corrupt",
            reason: `Discord's app archive is damaged: ${app.error ?? original.error ?? "unreadable"}. Reinstall Discord.`,
            compatibility: "unknown",
        };
    }

    if (!installation.writable) {
        return {
            ...base,
            status: "unsupported",
            reason: "This installation is read-only. On Linux, run the injector CLI with sudo; Snap installs cannot be modified.",
            compatibility: "unknown",
        };
    }

    switch (app.info.kind) {
        case "vantacord-loader": {
            const loader = parseLoaderInfo(app.info.packageJson);
            const vantacordVersion = loader?.version ?? null;
            if (!originalOk) {
                return {
                    ...base,
                    vantacordVersion,
                    status: "repair-required",
                    reason: original.present
                        ? `Discord's original archive (_app.asar) is damaged: ${original.error ?? "not a Discord archive"}.`
                        : "Discord's original archive (_app.asar) is missing.",
                    compatibility: "compatible",
                };
            }
            if (!loader || loader.patcherFile !== ctx.paths.patcherFile || loader.loaderLog !== ctx.paths.loaderLog) {
                return {
                    ...base,
                    vantacordVersion,
                    status: "repair-required",
                    reason: "The loader points at a different Vantacord data folder.",
                    compatibility: "compatible",
                };
            }
            if (loader.format < LOADER_FORMAT) {
                return {
                    ...base,
                    vantacordVersion,
                    status: "outdated",
                    reason: "The installed loader is an older format. Update rewrites it.",
                    compatibility: "compatible",
                };
            }
            if (compareVersions(loader.version, ctx.version) < 0) {
                return {
                    ...base,
                    vantacordVersion,
                    status: "outdated",
                    reason: `Vantacord ${loader.version} is installed; ${ctx.version} is available.`,
                    compatibility: "compatible",
                };
            }
            return {
                ...base,
                vantacordVersion,
                status: "installed",
                reason: `Vantacord ${loader.version} is installed.`,
                compatibility: versionKnown ? "compatible" : "unknown",
            };
        }
        case "foreign-loader": {
            const source = await readArchiveText(app.info.path, "index.js").catch(() => "");
            const mod = identifyMod(source);
            return {
                ...base,
                otherMod: mod,
                status: "unsupported",
                reason: `${mod} is installed in this Discord. Uninstall it before installing Vantacord.`,
                compatibility: "incompatible",
            };
        }
        case "discord": {
            if (original.present) {
                return {
                    ...base,
                    status: "repair-required",
                    reason: "A leftover _app.asar from a previous client mod is present. Repair moves it into backups.",
                    compatibility: "compatible",
                };
            }
            const previous = ctx.state.get(installation.id);
            if (previous && previous.resourcesDir !== resourcesDir) {
                return {
                    ...base,
                    vantacordVersion: previous.vantacordVersion,
                    status: "repair-required",
                    reason: `Discord updated to ${installation.discordVersion ?? "a new version"}, which removed Vantacord. Repair re-installs it.`,
                    compatibility: "compatible",
                };
            }
            return {
                ...base,
                status: "clean",
                reason: "Discord is unmodified.",
                compatibility: versionKnown ? "compatible" : "unknown",
            };
        }
        default:
            return {
                ...base,
                status: "unsupported",
                reason: "app.asar is not a recognized Discord archive.",
                compatibility: "incompatible",
            };
    }
}

/** Finds every installation (automatic locations plus manually added paths) and evaluates each. */
export async function detectInstallations(
    env: Environment,
    manualPaths: string[],
    ctx: StatusContext,
): Promise<InstallationInfo[]> {
    const seen = new Set<string>();
    const found: InstallationInfo[] = [];
    const add = async (resourcesDir: string, source: "auto" | "manual") => {
        const key = env.platform === "win32" ? resolve(resourcesDir).toLowerCase() : resolve(resourcesDir);
        if (seen.has(key)) return;
        const installation = await inspectResources(resourcesDir, source);
        if (!installation) return;
        seen.add(key);
        found.push({ ...installation, ...(await evaluateStatus(installation, ctx)) });
    };
    for (const dir of await candidateResourceDirs(env)) await add(dir, "auto");
    for (const path of manualPaths) {
        const dir = await resolveManualPath(path);
        if (dir) await add(dir, "manual");
    }
    return found;
}
