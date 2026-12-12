# Vantacord

Vantacord is an open-source modification framework for the official Discord desktop client, written in TypeScript. It
patches the client you already have; it is not a separate Discord client.

> **Status: Phase 1 of 10 (monorepo foundation).** Nothing installs into Discord yet. See [PROGRESS.md](PROGRESS.md)
> for exactly what is implemented, built, tested and verified.

## Why Vantacord exists

Third-party client mods run with full access to your Discord session and your computer. Vantacord is built so that
everything it does can be read in this repository, and it follows hard rules that are checked in review:

- It never reads, decrypts, stores or transmits your Discord token, other apps' storage or browser cookies.
- It never launches hidden processes. System access goes through a short, explicit list of validated IPC commands.
- Updates are verified against a signing key and content hashes before anything is installed; TLS checks are never
  disabled. Automatic installation of updates is off by default.
- Each plugin declares the network hosts it contacts, and the settings UI shows them. There is no telemetry and no
  cloud service enabled by default.
- Multi-account support (GhostClient) uses separate official Discord installations that you log in to yourself. It
  never uses tokens.

The full list of decisions is in [ASSUMPTIONS.md](ASSUMPTIONS.md).

## Requirements

- Node.js 22.12 or newer
- pnpm, pinned through Corepack (see below)
- Git

## Setup

Enable Corepack once so the pinned pnpm version is used. On Windows, Node.js in `C:\Program Files` needs an
administrator terminal for this:

```powershell
corepack enable pnpm
```

Without administrator rights, prefix every command with `corepack`, for example `corepack pnpm install`.

```powershell
pnpm install
pnpm validate
```

## Commands

| Command           | What it does                                                                     |
| ----------------- | -------------------------------------------------------------------------------- |
| `pnpm build`      | Cleans, type-checks, bundles every target and writes `dist/build-manifest.json`. |
| `pnpm build:prod` | Same as `build`, minified.                                                       |
| `pnpm dev`        | Builds once, then rebuilds bundles and declarations on save.                     |
| `pnpm test`       | Runs the Vitest suite.                                                           |
| `pnpm typecheck`  | Type-checks packages, scripts and tests without bundling.                        |
| `pnpm lint`       | Runs ESLint.                                                                     |
| `pnpm format`     | Formats the repository with Prettier.                                            |
| `pnpm validate`   | Runs every check: metadata, license headers, types, build, exports, lint, tests. |
| `pnpm release`    | Not available yet; it is implemented in Phase 10.                                |

## Repository layout

```text
packages/
  shared/      Types, constants, typed events and the redacting logger used by every package
scripts/
  build.ts     Build pipeline (tsc for declarations, esbuild for bundles, hashed manifest)
  dev.ts       Watch mode
  validate.ts  Repository validation
  utils.ts     Helpers shared by the scripts
userplugins/   Your own plugins (untracked by git; treated as untrusted code)
```

The injector, patcher, preload, renderer, web and supervisor packages are added in later phases.

## Unsigned releases

Vantacord releases are not code-signed, because the project has no paid signing certificates. Your operating system
will warn you the first time you run the installer:

- **Windows:** SmartScreen shows "Windows protected your PC". Choose **More info**, check that the publisher is
  "Unknown publisher" and the file name matches the release you downloaded, then **Run anyway**.
- **macOS:** Gatekeeper reports that the app "cannot be opened because the developer cannot be verified". Open
  **System Settings → Privacy & Security** and choose **Open Anyway**, or right-click the app and choose **Open**.
- **Linux:** there is no signing prompt. Mark AppImage builds as executable with `chmod +x`.

Every release publishes SHA-256 hashes. Compare the hash of your download before running it, or build from source.

## Discord's Terms of Service

Client modifications are against Discord's Terms of Service. Accounts are rarely actioned for using them, but the risk
is yours. Vantacord does not automate accounts or act as a self-bot.

## License

Vantacord is licensed under the [GNU General Public License v3.0 or later](LICENSE). Code adapted from other
GPL-compatible projects keeps its original copyright notices and is listed in [ASSUMPTIONS.md](ASSUMPTIONS.md).
