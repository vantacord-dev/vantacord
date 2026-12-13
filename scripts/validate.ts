// SPDX-License-Identifier: GPL-3.0-or-later

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { BuildManifest } from "../packages/shared/src/index";
import { compareVersions, LICENSE, MIN_NODE_VERSION, PACKAGE_SCOPE } from "../packages/shared/src/index";
import { buildAll, MANIFEST_PATH } from "./build";
import { listFiles, log, readJson, readRootPackage, ROOT, runBin, sha256, toRepoPath } from "./utils";

type Status = "PASS" | "FAIL" | "SKIP";

interface Check {
    name: string;
    /** Names of checks that must pass first; if any did not, this one is skipped. */
    needs?: string[];
    /** Throws on failure. */
    run: () => Promise<void> | void;
}

const REQUIRED_ROOT_FILES = [
    "package.json",
    "pnpm-workspace.yaml",
    "tsconfig.base.json",
    "tsconfig.json",
    "ASSUMPTIONS.md",
    "README.md",
    "PROGRESS.md",
    "LICENSE",
    ".gitignore",
    "userplugins/.gitkeep",
];

const SPDX_HEADER = `// SPDX-License-Identifier: ${LICENSE}`;
const EXACT_VERSION = /^\d+\.\d+\.\d+(-[\w.]+)?$/;

interface WorkspacePackageJson {
    name?: string;
    version?: string;
    license?: string;
    type?: string;
    private?: boolean;
    exports?: Record<string, string | Record<string, string>>;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
}

function workspacePackages(): { dir: string; pkg: WorkspacePackageJson }[] {
    const base = join(ROOT, "packages");
    return readdirSync(base, { withFileTypes: true })
        .filter(entry => entry.isDirectory() && existsSync(join(base, entry.name, "package.json")))
        .map(entry => ({
            dir: entry.name,
            pkg: readJson<WorkspacePackageJson>(join(base, entry.name, "package.json")),
        }));
}

/** Every path an `exports` map points at, flattened. */
function exportTargets(exportsField: WorkspacePackageJson["exports"]): string[] {
    if (!exportsField) return [];
    return Object.values(exportsField).flatMap(value => (typeof value === "string" ? [value] : Object.values(value)));
}

/**
 * Patterns that would break the security rules in ASSUMPTIONS.md, checked in every package's
 * source (copied Vencord and Equicord code included). `allow` lists the files that need one.
 */
const SECURITY_RULES: { pattern: RegExp; why: string; allow?: RegExp }[] = [
    { pattern: /NODE_TLS_REJECT_UNAUTHORIZED|rejectUnauthorized\s*:\s*false/, why: "disables TLS checks (rule 3)" },
    {
        pattern: /Local Storage[\\/]|leveldb|\.ldb\b|Network[\\/]Cookies|Login Data/,
        why: "reads another app's storage (rule 1)",
    },
    {
        pattern: /nodeIntegration:\s*true|contextIsolation:\s*false|sandbox:\s*false|webSecurity:\s*false/,
        why: "weakens Electron's isolation",
    },
    {
        pattern: /child_process|worker_threads/,
        why: "starts processes (rule 2: only the injector may)",
        allow: /^packages\/injector\/src\/(buildManager|process|userPlugins)\.ts$/,
    },
    {
        pattern: /\beval\s*\(|\(0,\s*eval\)|new Function\s*\(/,
        // The patcher evaluates Discord's patched modules; Vencord's extract() re-evaluates one for DevTools.
        why: "runs generated code (only Discord's own module source may be evaluated)",
        allow: /^packages\/renderer\/src\/(core\/patcher\/source|compat|vencord\/webpack\/webpack)\.ts$/,
    },
];

function fail(message: string): never {
    throw new Error(message);
}

function mustRun(bin: string, args: string[]): void {
    if (!runBin(bin, args)) fail("command failed (see output above)");
}

const checks: Check[] = [
    {
        name: "Node.js version",
        run: () => {
            if (compareVersions(process.versions.node, MIN_NODE_VERSION) < 0)
                fail(`Node ${MIN_NODE_VERSION}+ required, found ${process.versions.node}`);
            const engines = readRootPackage().engines?.node;
            if (engines !== `>=${MIN_NODE_VERSION}`)
                fail(`package.json engines.node must be ">=${MIN_NODE_VERSION}" (found ${String(engines)})`);
        },
    },
    {
        name: "Required root files",
        run: () => {
            const missing = REQUIRED_ROOT_FILES.filter(file => !existsSync(join(ROOT, file)));
            if (missing.length) fail(`Missing: ${missing.join(", ")}`);
        },
    },
    {
        name: "Root package.json",
        run: () => {
            const pkg = readRootPackage();
            if (pkg.license !== LICENSE) fail(`license must be ${LICENSE}`);
            if (!pkg.packageManager || !/^pnpm@\d+\.\d+\.\d+/.test(pkg.packageManager))
                fail("packageManager must pin an exact pnpm version");
            const deps = readJson<WorkspacePackageJson>(join(ROOT, "package.json")).devDependencies ?? {};
            const loose = Object.entries(deps).filter(([, version]) => !EXACT_VERSION.test(version));
            if (loose.length)
                fail(`Dependencies must be pinned exactly: ${loose.map(([n, v]) => `${n}@${v}`).join(", ")}`);
        },
    },
    {
        name: "Strict TypeScript config",
        run: () => {
            const base = readJson<{ compilerOptions?: Record<string, unknown> }>(join(ROOT, "tsconfig.base.json"));
            const options = base.compilerOptions ?? {};
            for (const flag of ["strict", "noUncheckedIndexedAccess", "isolatedModules"]) {
                if (options[flag] !== true) fail(`tsconfig.base.json must set ${flag}: true`);
            }
        },
    },
    {
        name: "Workspace package metadata",
        run: () => {
            const rootVersion = readRootPackage().version;
            const packages = workspacePackages();
            if (!packages.length) fail("No workspace packages found");
            const problems: string[] = [];
            for (const { dir, pkg } of packages) {
                const where = `packages/${dir}`;
                if (pkg.name !== `${PACKAGE_SCOPE}/${dir}`)
                    problems.push(`${where}: name must be ${PACKAGE_SCOPE}/${dir}`);
                if (pkg.version !== rootVersion) problems.push(`${where}: version must be ${rootVersion}`);
                if (pkg.license !== LICENSE) problems.push(`${where}: license must be ${LICENSE}`);
                if (pkg.type !== "module") problems.push(`${where}: type must be "module"`);
                if (pkg.private !== true) problems.push(`${where}: must be private`);
                if (!pkg.exports) problems.push(`${where}: missing exports`);
                for (const [name, version] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
                    if (!version.startsWith("workspace:") && !EXACT_VERSION.test(version))
                        problems.push(`${where}: ${name}@${version} must be pinned exactly`);
                }
            }
            if (problems.length) fail(problems.join("\n"));
        },
    },
    {
        name: "License headers",
        run: () => {
            const sourceDirs = [
                join(ROOT, "scripts"),
                ...workspacePackages().flatMap(({ dir }) => [
                    join(ROOT, "packages", dir, "src"),
                    join(ROOT, "packages", dir, "test"),
                ]),
            ];
            const files = sourceDirs
                .flatMap(dir => listFiles(dir, /^(node_modules|dist)$/))
                .filter(file => /\.(ts|tsx|js|mjs|cjs)$/.test(file));
            files.push(join(ROOT, "eslint.config.js"));
            const missing = files.filter(file => !readFileSync(file, "utf8").startsWith(SPDX_HEADER));
            if (missing.length) fail(`Missing "${SPDX_HEADER}" in:\n${missing.map(toRepoPath).join("\n")}`);
        },
    },
    {
        name: "Security rules",
        run: () => {
            const files = workspacePackages()
                .flatMap(({ dir }) => listFiles(join(ROOT, "packages", dir, "src"), /^(node_modules|dist)$/))
                .filter(file => /\.(ts|tsx|js|mjs|cjs)$/.test(file));
            const problems: string[] = [];
            for (const file of files) {
                const path = toRepoPath(file);
                const text = readFileSync(file, "utf8");
                for (const rule of SECURITY_RULES)
                    if (rule.pattern.test(text) && !rule.allow?.test(path)) problems.push(`${path}: ${rule.why}`);
            }
            if (problems.length) fail(problems.join("\n"));
        },
    },
    {
        name: "Type check scripts and tests",
        run: () => {
            mustRun("tsc", ["-p", "tsconfig.check.json"]);
            // The injector's UI tests compile with the UI's own JSX settings.
            mustRun("tsc", ["-p", "packages/injector/tsconfig.uitest.json"]);
        },
    },
    {
        name: "Type check Vencord code",
        run: () => mustRun("tsc", ["-p", "packages/renderer/tsconfig.vencord.json"]),
    },
    {
        name: "Build",
        run: async () => {
            await buildAll("development");
        },
    },
    {
        name: "Package exports resolve",
        needs: ["Build"],
        run: () => {
            const missing: string[] = [];
            for (const { dir, pkg } of workspacePackages()) {
                for (const target of exportTargets(pkg.exports)) {
                    if (!existsSync(join(ROOT, "packages", dir, target))) missing.push(`packages/${dir}: ${target}`);
                }
            }
            if (missing.length) fail(`Export targets not found after build:\n${missing.join("\n")}`);
        },
    },
    {
        name: "Built shared package loads",
        needs: ["Build"],
        run: async () => {
            const built = (await import(pathToFileURL(join(ROOT, "packages/shared/dist/index.js")).href)) as Record<
                string,
                unknown
            >;
            if (built["VERSION"] !== readRootPackage().version) fail("Built VERSION does not match package.json");
            for (const name of ["Logger", "TypedEmitter", "redact", "isReleaseChannel"]) {
                if (typeof built[name] !== "function") fail(`Built bundle does not export ${name}`);
            }
        },
    },
    {
        name: "Build manifest integrity",
        needs: ["Build"],
        run: () => {
            const manifest = readJson<BuildManifest>(MANIFEST_PATH);
            if (manifest.version !== readRootPackage().version) fail("Manifest version mismatch");
            if (!manifest.files.length) fail("Manifest lists no files");
            for (const file of manifest.files) {
                const actual = sha256(readFileSync(join(ROOT, file.path)));
                if (actual !== file.sha256) fail(`Hash mismatch for ${file.path}`);
            }
            const expectedHash = sha256(manifest.files.map(f => `${f.path}:${f.sha256}`).join("\n"));
            if (manifest.buildHash !== expectedHash) fail("buildHash does not match the file list");
        },
    },
    { name: "Lint", run: () => mustRun("eslint", ["."]) },
    { name: "Formatting", run: () => mustRun("prettier", ["--check", "."]) },
    { name: "Tests", run: () => mustRun("vitest", ["run"]) },
];

async function main(): Promise<void> {
    const results = new Map<string, Status>();
    const details: string[] = [];

    for (const check of checks) {
        const blocked = check.needs?.filter(name => results.get(name) !== "PASS") ?? [];
        if (blocked.length) {
            results.set(check.name, "SKIP");
            details.push(`${check.name}: skipped because ${blocked.join(", ")} did not pass`);
            continue;
        }
        log.info(`Checking: ${check.name}`);
        try {
            await check.run();
            results.set(check.name, "PASS");
        } catch (error) {
            results.set(check.name, "FAIL");
            details.push(`${check.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    const width = Math.max(...checks.map(c => c.name.length));
    console.log("\nValidation summary");
    for (const [name, status] of results) console.log(`  ${status}  ${name.padEnd(width)}`);
    if (details.length) console.log(`\n${details.join("\n")}`);

    const failed = [...results.values()].filter(status => status !== "PASS").length;
    console.log(failed ? `\n${failed} check(s) did not pass.` : "\nAll checks passed.");
    process.exitCode = failed ? 1 : 0;
}

main().catch((error: unknown) => {
    log.error("Validation crashed", error);
    process.exitCode = 1;
});
