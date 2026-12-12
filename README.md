# Vantacord

Vantacord is an open-source modification framework for the official Discord desktop client, written in TypeScript. It
patches the client you already have; it is not a separate Discord client.

> **Status: Phase 9 of 10 (web build).** Installs into Discord with a plugin framework, settings UI
> and 68 feature plugins (ported from Vencord and Equicord, plus AIAssistant, GhostClient and SupportHelper), and has a
> browser extension for Discord's web app, but nothing in the page has been verified inside a real Discord window or
> browser yet. See [PROGRESS.md](PROGRESS.md) for exactly what is
> implemented, built, tested and verified.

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
| `pnpm injector`   | Opens the injector window (run `pnpm build` first).                              |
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
  injector/    Installs Vantacord into Discord: Electron window, headless CLI, backups and repair
  patcher/     Runs in Discord's main process: start-up, preload registration, IPC, settings, update re-patch
  preload/     Runs before Discord's page: exposes window.VantacordNative and starts the renderer bundle
  renderer/    Runs in Discord's page: module finder, patcher, plugin manager, settings, toasts, QuickCSS, plugin API
  web/         Browser extension: the web bridge (settings in the page's storage) around the same renderer
scripts/
  build.ts     Build pipeline (tsc for declarations, esbuild for bundles, hashed manifest)
  dev.ts       Watch mode
  validate.ts  Repository validation
  utils.ts     Helpers shared by the scripts
userplugins/   Your own plugins (untracked by git; treated as untrusted code)
```

`pnpm build` writes the runtime (`patcher.js`, `preload.js`, `renderer.js` and the `plugins.json` catalog) to
`dist/runtime/`, which the injector deploys, and the browser extensions to `dist/web/chrome` and `dist/web/firefox`.

Plugins live in `packages/renderer/src/plugins/<Name>/index.ts` (built in) or `userplugins/<Name>/index.ts` (yours),
export a `definePlugin({...})` as default, and import the API from `@vantacord/renderer`.

## Installing into Discord

Close Discord, then either open the window with `pnpm injector`, or use the headless CLI:

```powershell
node packages/injector/dist/cli.cjs list
node packages/injector/dist/cli.cjs install --channel ptb
node packages/injector/dist/cli.cjs uninstall --channel ptb
```

Other commands: `update`, `repair`, `verify`, `backup`, `backups`, `restore --backup <id>`. Add `--close` to close the
running Discord first. What the injector changes:

1. A verified copy of Discord's `resources/app.asar` goes to `backups/` in the Vantacord data folder
   (`%APPDATA%\Vantacord`, `~/Library/Application Support/Vantacord` or `~/.config/Vantacord`; override it with
   `VANTACORD_DATA_DIR`).
2. `app.asar` is renamed to `_app.asar` and a 2 KB loader takes its place.
3. The loader starts Vantacord from the data folder. If Vantacord is missing or throws, or `VANTACORD_DISABLE` is set,
   it starts Discord unmodified and writes the reason to `logs/loader.log`.

Every step is undone if a later one fails. Uninstall puts the original archive back byte-for-byte. Damaged or leftover
files are moved to `quarantine/`, never deleted. Run `pnpm build` before installing, so there is a runtime to deploy.

Inside Discord, Vantacord keeps its settings in `settings/`, logs in `logs/vantacord.log` and nothing else outside the
data folder. Set `"core": { "enableDevTools": true }` in `settings/settings.json` to let Discord open DevTools.

A Discord update installs a new `app-<version>` folder without the loader. On Windows, Vantacord copies the loader into
it when Discord quits. If that is not possible, the injector reports "Repair required", and Repair installs again.

## Using Vantacord in the browser

Build first, then load the unpacked extension:

- Chrome or Edge (111 or later): `chrome://extensions`, turn on Developer mode, Load unpacked, pick `dist/web/chrome`.
- Firefox (128 or later): `about:debugging#/runtime/this-firefox`, Load Temporary Add-on, pick
  `dist/web/firefox/manifest.json`. Firefox may ask you to allow the extension on discord.com.

The extension asks for no permissions and has no background script: one script runs in discord.com pages before
Discord's own code. Settings and QuickCSS are kept in that page's storage under `VantacordSettings` and
`VantacordQuickCss`. Features that need the desktop app (AIAssistant, GhostClient, BetterAudioPlayer, plugin
helpers, DevTools) are not in the web build or report that they need the app. Discord's web page only allows
connections to Discord's own servers and a few others, so plugins that fetch from other sites may not work there.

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
