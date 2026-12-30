# Vantacord

Vantacord is an open-source modification framework for the official Discord desktop client, written in TypeScript. It
patches the client you already have; it is not a separate Discord client.

> **Status: release candidate.** Installs into Discord Stable, PTB and Canary on Windows with a plugin framework, a
> settings UI and about 230 plugins (ported from Vencord, Equicord and, after review, Nightcord and Illegalcord, plus
> Vantacord's own), has a browser extension for Discord's web app, and packs signed releases with a Windows setup.
> It runs daily in Discord Stable; many plugins have not been checked in use. See [PROGRESS.md](PROGRESS.md) for what
> is implemented and verified, and [SECURITY.md](SECURITY.md) for the security review.

**Just want to use it?** See [docs/USING.md](docs/USING.md): install, plugins, updates, troubleshooting, uninstall. Before a release, [docs/TESTING.md](docs/TESTING.md) lists what to check by hand; [CHANGELOG.md](CHANGELOG.md) says what changed.

## Why Vantacord exists

Third-party client mods run with full access to your Discord session and your computer. Vantacord is built so that
everything it does can be read in this repository, and it follows hard rules that are checked in review:

- It never reads, decrypts, stores or transmits your Discord token, other apps' storage or browser cookies.
- It never launches hidden processes. System access goes through a short, explicit list of validated IPC commands.
- Updates are verified against a signing key and content hashes before anything is installed; TLS checks are never
  disabled. Automatic installation of updates is off by default, and has its own switch.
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

| Command              | What it does                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm build`         | Cleans, type-checks, bundles every target and writes `dist/build-manifest.json`.         |
| `pnpm build:prod`    | Same as `build`, minified.                                                               |
| `pnpm dev`           | Builds once, then rebuilds bundles and declarations on save.                             |
| `pnpm dev:deploy`    | Like `dev`, and copies the runtime into the data folder after each rebuild.              |
| `pnpm injector`      | Opens the injector window (run `pnpm build` first).                                      |
| `pnpm test`          | Runs the Vitest suite.                                                                   |
| `pnpm typecheck`     | Type-checks packages, scripts and tests without bundling.                                |
| `pnpm lint`          | Runs ESLint.                                                                             |
| `pnpm format`        | Formats the repository with Prettier.                                                    |
| `pnpm validate`      | Runs every check: metadata, license headers, types, build, exports, lint, tests.         |
| `pnpm release`       | Validates, builds for production and packs a release (see "Releases").                   |
| `pnpm check-patches` | Checks every plugin patch against Discord's current web app (downloads its public code). |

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
  dev.ts       Watch mode (with --deploy: copies the runtime into the data folder on each rebuild)
  release.ts   Release packaging and signing (pnpm release)
  validate.ts  Repository validation, including the security-rule scan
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

A Discord update installs a new `app-<version>` folder without the loader. On Windows, the loader copies itself into
it when Discord quits, even in a session where Vantacord itself did not start. If that is not possible, the injector
reports "Repair required", and Repair installs again.

Run the injector from a normal terminal or the Start menu, not from inside a Microsoft Store (MSIX) app: Windows
redirects new files such a program creates under `%APPDATA%` into that app's private storage, where Discord cannot see
them. The injector detects this and refuses to deploy.

### Choosing plugins

Every built-in plugin is included by default. To leave some out of your build, untick them under **Plugin catalog →
In build** in the injector and build again, or pass them to the build directly:

```powershell
pnpm build -- --exclude Translate,GhostClient
```

Required plugins, and plugins another included plugin depends on, are always kept; the build says which.

### Developing

`pnpm dev:deploy` rebuilds on save and deploys the runtime to the data folder. Discord reads `renderer.js` on every
page load, so press Ctrl+R in Discord to load renderer changes; changes to the patcher or preload need a restart.
The plugin list is read once at start, so restart `pnpm dev:deploy` after adding a plugin folder.

To check every plugin's patches against the Discord you have installed, set `"patchReportOnStart": true` under
`"core"` in the data folder's `settings/settings.json` (with Discord closed) and start Discord. About ten seconds
after start-up Vantacord loads all of Discord's code, as if every feature had been opened, checks each patch of every
plugin (enabled or not) without running any of it, and writes the result to `logs/vantacord.log`. The setting turns
itself off after one run. Loading everything takes about 40 seconds and a lot of memory, so it is not for daily use.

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

## Releases

```powershell
pnpm release --key C:\path\outside\the\repo\vantacord-release-key.pem
```

This runs every validation check (type check, build, lint, tests), makes a production build and writes
`release/<version>/`:

| File                                             | What it is                                                         |
| ------------------------------------------------ | ------------------------------------------------------------------ |
| `vantacord-<version>-injector-setup.exe`         | Windows: one-file setup that installs the injector for the user    |
| `vantacord-<version>-injector-<os>-<arch>.zip`   | The injector as a standalone app for the platform it was packed on |
| `vantacord-<version>-runtime.zip`                | The runtime alone, for updating without a new injector             |
| `vantacord-<version>-chrome.zip`, `-firefox.xpi` | The browser extensions (unsigned by the stores)                    |
| `release.json`, `release.json.sig`               | File list with sizes and SHA-256, signed with Ed25519              |
| `SHA256SUMS`, `build-manifest.json`              | Hashes for manual checks; every built file's hash                  |

The setup is compiled with the C# compiler that ships with Windows (`csc.exe` from .NET Framework 4), so it needs no
extra tools; it installs to `%LOCALAPPDATA%\Programs\Vantacord Injector` with a Start menu shortcut and an Apps &
features entry. The injector is packed only for the platform the release is made on (it bundles that platform's Electron); make the
macOS and Linux injectors on those systems. A release refuses to start with uncommitted changes (`--allow-dirty`
overrides) and never replaces an existing release folder without `--force`.

**Signing key.** The project key is created once by the owner and never committed:

```powershell
pnpm release keygen C:\path\outside\the\repo
```

Put the printed public key into `RELEASE_PUBLIC_KEYS` in `packages/shared/src/release.ts`, commit that, and keep the
private key file safe. Until a key is listed there, the injector refuses every downloaded release.
`pnpm release --unsigned` makes a release for testing, which the injector will not install.

**Installing an update.** In the injector, **Build manager → Install a downloaded release**, or
`node cli.cjs install-release --from <folder>`. The injector checks the signature against its built-in keys, each
file's size and SHA-256, and the archive's paths, then swaps the runtime in as one unit. Older versions are refused
unless you pass `--allow-downgrade`. Your settings and Discord's own files are not touched. Vantacord downloads and
installs updates by itself only when you turn on **Install new versions automatically** in its settings; the same
checks apply, and the injector app is not updated that way.

## Security tools

Tools that watch Discord's files (anti-stealer guards, some antivirus products) may block or suspend the injector:
an unsigned program changing Discord's `app.asar` is what Discord token stealers do too. If yours stops the
injector, check that the file is the one you built or downloaded (compare `SHA256SUMS`), then allow it in that tool,
or install from a source checkout with `node packages/injector/dist/cli.cjs`.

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
is yours. A few plugins act on your account automatically (NitroSniper redeems gift links, DmPurger deletes messages in
bulk) or send things Discord does not allow (FakeNitro). They are off by default and listed in
[docs/USING.md](docs/USING.md#plugins); turning them on raises the risk.

## License

Vantacord is licensed under the [GNU General Public License v3.0 or later](LICENSE). Code adapted from other
GPL-compatible projects keeps its original copyright notices and is listed in [ASSUMPTIONS.md](ASSUMPTIONS.md).
