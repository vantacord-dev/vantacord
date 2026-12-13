// SPDX-License-Identifier: GPL-3.0-or-later

// Headless injector, for scripted use and for installs that need elevated rights (e.g. sudo on
// Linux system packages). Run with Node 22.12+: node packages/injector/dist/cli.cjs help

import { isReleaseChannel, Logger, consoleSink, VERSION } from "@vantacord/shared";

import { createFileSink } from "./logging";
import { currentEnvironment, defaultDataDir, resolvePaths } from "./paths";
import { closeDiscord } from "./process";
import { installRelease } from "./release";
import { InjectorService, locateRuntime } from "./service";
import type { InstallationInfo, OperationResult } from "./types";

// Under Electron (the packaged injector runs this with ELECTRON_RUN_AS_NODE), fs would treat
// Discord's app.asar as a folder; Vantacord handles archives itself. No effect in plain Node.
process.noAsar = true;

const USAGE = `Vantacord injector ${VERSION}

Usage: node cli.cjs <command> [options]

Commands:
  list                       Show detected Discord installations
  install | update | uninstall | repair | verify | backup
                             Run the operation on one installation
  backups                    List backups of one installation
  restore --backup <id>      Restore a backup
  install-release --from <folder>
                             Install the runtime from a downloaded, signed release folder
  help                       Show this text

Options:
  --channel <stable|ptb|canary>   Pick the installation by release channel
  --id <id>                       Pick the installation by id (from "list")
  --path <folder>                 Also look for an installation in this folder
  --close                         Close the running Discord first
  --json                          Print machine-readable output
  --allow-downgrade               install-release: allow an older version than the deployed one
`;

interface Args {
    command: string;
    channel?: string;
    id?: string;
    path?: string;
    backup?: string;
    from?: string;
    allowDowngrade: boolean;
    close: boolean;
    json: boolean;
}

export function parseArgs(argv: string[]): Args {
    const args: Args = { command: argv[0] ?? "help", close: false, json: false, allowDowngrade: false };
    for (let i = 1; i < argv.length; i++) {
        const flag = argv[i];
        const value = () => {
            const v = argv[++i];
            if (v === undefined || v.startsWith("--")) throw new Error(`${flag} needs a value`);
            return v;
        };
        switch (flag) {
            case "--channel":
                args.channel = value();
                break;
            case "--id":
                args.id = value();
                break;
            case "--path":
                args.path = value();
                break;
            case "--backup":
                args.backup = value();
                break;
            case "--from":
                args.from = value();
                break;
            case "--allow-downgrade":
                args.allowDowngrade = true;
                break;
            case "--close":
                args.close = true;
                break;
            case "--json":
                args.json = true;
                break;
            default:
                throw new Error(`Unknown option ${flag}`);
        }
    }
    return args;
}

function pick(service: InjectorService, args: Args): InstallationInfo {
    if (args.id) return service.find(args.id);
    if (!args.channel) throw new Error("Pick an installation with --channel or --id");
    if (!isReleaseChannel(args.channel)) throw new Error(`Unknown channel ${args.channel}`);
    const matches = service.findByChannel(args.channel);
    if (matches.length === 0) throw new Error(`No ${args.channel} installation found`);
    if (matches.length > 1) throw new Error(`Several ${args.channel} installations found; use --id`);
    return matches[0] as InstallationInfo;
}

function printResult(result: OperationResult, json: boolean): void {
    if (json) {
        console.log(JSON.stringify(result, null, 2));
        return;
    }
    console.log(`${result.ok ? "OK" : "FAILED"}: ${result.message}`);
    if (result.steps.length) console.log(`Steps: ${result.steps.join(" > ")}`);
    if (result.rolledBack !== undefined) console.log(`Rolled back: ${result.rolledBack ? "yes" : "NO"}`);
    for (const check of result.checks ?? [])
        console.log(`  [${check.ok ? "ok" : "!!"}] ${check.name}: ${check.detail}`);
}

export async function main(argv: string[]): Promise<number> {
    const args = parseArgs(argv);
    if (args.command === "help") {
        console.log(USAGE);
        return 0;
    }
    const env = currentEnvironment();
    const paths = resolvePaths(defaultDataDir(env));
    const log = new Logger("Injector", { sinks: [consoleSink, createFileSink(paths.logsDir)] });
    if (args.command === "install-release") {
        if (!args.from) throw new Error("install-release needs --from <folder>");
        const result = await installRelease(args.from, { paths, log, allowDowngrade: args.allowDowngrade });
        console.log(result.message);
        return 0;
    }
    const { runtimeSource } = locateRuntime(__dirname);
    const service = await InjectorService.create({ env, paths, log, runtimeSource });
    if (args.path && !service.settings.manualPaths.includes(args.path))
        service.settings = { ...service.settings, manualPaths: [...service.settings.manualPaths, args.path] };
    await service.detect();

    switch (args.command) {
        case "list": {
            if (args.json) console.log(JSON.stringify(service.installations, null, 2));
            else if (!service.installations.length) console.log("No Discord installations found.");
            for (const i of args.json ? [] : service.installations) {
                console.log(
                    `${i.id}  ${i.name.padEnd(15)} ${String(i.discordVersion ?? "?").padEnd(10)} ${i.status.padEnd(16)} ${i.resourcesDir}`,
                );
                console.log(`              ${i.reason}`);
            }
            return 0;
        }
        case "backups": {
            const backups = await service.backups(pick(service, args).id);
            if (args.json) console.log(JSON.stringify(backups, null, 2));
            else
                for (const b of backups) console.log(`${b.id}  ${b.sha256.slice(0, 12)}  ${b.size} bytes  ${b.reason}`);
            return 0;
        }
        case "restore": {
            if (!args.backup) throw new Error("restore needs --backup <id>");
            const installation = pick(service, args);
            if (args.close && installation.channel) await closeDiscord(installation.channel, log);
            const result = await service.restore(installation.id, args.backup);
            printResult(result, args.json);
            return result.ok ? 0 : 1;
        }
        case "install":
        case "update":
        case "uninstall":
        case "repair":
        case "verify":
        case "backup": {
            const installation = pick(service, args);
            if (args.close && installation.channel) await closeDiscord(installation.channel, log);
            const result = await service.run(args.command, installation.id);
            printResult(result, args.json);
            return result.ok ? 0 : 1;
        }
        default:
            console.error(`Unknown command ${args.command}\n\n${USAGE}`);
            return 2;
    }
}

if (typeof require !== "undefined" && require.main === module) {
    main(process.argv.slice(2)).then(
        code => {
            process.exitCode = code;
        },
        (error: unknown) => {
            console.error(error instanceof Error ? error.message : String(error));
            process.exitCode = 1;
        },
    );
}
