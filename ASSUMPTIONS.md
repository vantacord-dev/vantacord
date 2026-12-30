# Assumptions and decisions

This file records every engineering decision, every deviation from the specification and the reason for it. Entries
are never deleted; superseded entries are marked as such.

## Decisions made by the project owner (2026-12-12)

| #   | Topic             | Decision                                                                                                                                                                                                                                                                                                                               |
| --- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | License           | GPL-3.0-or-later. Code from other projects is reused only when its license permits it, with its copyright notice and attribution kept, and listed under "Third-party code" below.                                                                                                                                                      |
| 2   | Reference code    | Vencord and Equicord are cloned for research into `../vantacord-refs/` (outside this repository, never committed). Nightcord: see "Nightcord" below.                                                                                                                                                                                   |
| 3   | Test target       | Discord PTB. Stable was left alone until 2026-12-12, when the owner lifted that rule and Stable moved from Vencord to Vantacord.                                                                                                                                                                                                       |
| 4   | Discord internals | Discord's internal modules may be inspected through DevTools in the PTB test client. The owner logs in; tokens and credentials are never accessed or extracted.                                                                                                                                                                        |
| 5   | pnpm              | Pinned in `packageManager` and run through Corepack.                                                                                                                                                                                                                                                                                   |
| 6   | Git               | Local repository with one commit per phase. Nothing is pushed without the owner's permission.                                                                                                                                                                                                                                          |
| 7   | Delivery          | Real files on disk, built and tested; results reported honestly.                                                                                                                                                                                                                                                                       |
| 8   | Outside services  | ReviewDB and Decor server addresses are configurable; public community servers may reject clients other than Vencord. Translate supports Google's unofficial endpoint and DeepL with a user-provided key.                                                                                                                              |
| 9   | AIAssistant       | OpenAI-compatible APIs and Anthropic's API directly; provider, model and endpoint are configurable; no API key is ever hardcoded.                                                                                                                                                                                                      |
| 10  | GhostClient       | Starts with one account per installed Discord channel (Stable, PTB, Canary). More profiles only after they are tested against the current Discord version.                                                                                                                                                                             |
| 11  | Web build         | Chrome Manifest V3 and Firefox extensions. No userscript in the initial release.                                                                                                                                                                                                                                                       |
| 12  | Release signing   | No code-signing certificates. Releases are unsigned and the README explains the resulting warnings. Update manifests are still signed with a project key (see Security rules).                                                                                                                                                         |
| 13  | Pacing            | Work stops after each phase for review.                                                                                                                                                                                                                                                                                                |
| 14  | Plugin sources    | From Phase 6, plugins are ported from Vencord (and from Equicord where Vencord has none) rather than rewritten. Both are GPL-3.0-or-later; each copied file keeps its copyright notice and is listed under "Third-party code". Nightcord code is used only after the review recorded under "Nightcord" (owner's decision, 2026-12-13). |

## Security rules

These follow from an inspection of Nightcord v1.32.4 on 2026-12-12, which decrypted every local Discord client's
login token through a hidden PowerShell process, decrypted browser cookies, logged in extra accounts by token and
auto-updated unsigned code. Vantacord must never contain those patterns.

1. Never read, decrypt, store or transmit Discord tokens, other applications' storage, or browser cookies.
2. No renderer-reachable code may start processes. Main-process system access is limited to explicit, validated IPC
   channels.
3. Updates are verified by signature and SHA-256 before installation; TLS verification is never disabled; automatic
   installation is off by default.
4. Plugins declare the hosts they contact; the settings UI lists them. No telemetry, no default cloud service.
5. GhostClient uses separate official Discord instances that the user logs in to manually. It never handles tokens.
6. Logs redact anything shaped like a token or API key (`packages/shared/src/logger.ts`).
7. User and community plugins are untrusted code: installing one shows its source and a trust warning.

## Scope adjustments to the specification

- **FakeNitro.** Implemented: sending emoji and stickers as plain image links, and rendering those links inline for
  Vantacord users. Not implemented: stream resolution/FPS unlocks, upload-size bypasses, or changing the account's
  reported Nitro status. These would make Discord's servers accept paid features, which section 9's own boundaries
  exclude.
- **GhostClient.** Built on separate official instances (decision 10 and security rule 5), not on tokens.
- **FakeNitro, as ported in Phase 8.** Vencord's plugin is copied with these parts removed: the stream quality
  setting and its `canUseHighVideoUploadQuality`/`canStreamQuality` replacements, the stream FPS patch, and the
  soundboard "available" patch. What remains sends emoji and stickers as links, renders them inline for other users
  of the plugin, and applies Nitro client themes and app icons on this device only. Its description says so.

## Technical decisions

- **TypeScript 6.0.3, not 7.x.** typescript-eslint 8.75 supports TypeScript below 6.1 only. Vencord pins 6.0.x for the
  same reason. Revisit when typescript-eslint supports 7.
- **Node.js 22.12+ instead of the specification's 20+.** Node 20 reached end of life in April 2026, and Vitest 5
  requires `^22.12.0 || ^24 || >=26`. This applies to development tooling only; Discord's own Electron runtime is
  unaffected. `@types/node` is pinned to the 22 line so code cannot use APIs newer than the minimum.
- **eslint 10.16.0, not 10.17.0.** pnpm 12 refuses packages younger than its minimum release age (a supply-chain
  safeguard). 10.17.0 was published the day before setup; the older release is used instead of an exclusion. Upgrades
  happen once a release has aged past the gate.
- **Install scripts.** Only esbuild and electron may run an install script (`allowBuilds` in `pnpm-workspace.yaml`).
  Electron's downloads its official binary and checks it against the checksums shipped in the package. During setup
  the script did not run because electron was installed before it was allowed; `node install.js` in the electron
  package fixed that. Whether a fresh clone runs it automatically is not yet verified.
- **Module system.** Every package is ESM (`"type": "module"`). `@vantacord/shared` ships an ESM bundle plus
  declarations and no CommonJS build: every consumer (Electron main process, preload, renderer, extension) is bundled
  by esbuild, which converts the format where Discord requires CommonJS. A CommonJS build is added if a non-bundled
  consumer appears.
- **Module resolution `Bundler`.** All runtime code is bundled, so imports omit file extensions.
- **Declarations from `tsc -b`, JavaScript from esbuild.** tsc type-checks and emits `.d.ts`; esbuild produces the
  runtime bundles. `pnpm build` runs both.
- **Scripts run through `tsx`**, which handles TypeScript features (such as parameter properties and enums) that
  Node's built-in type stripping rejects.
- **The shared package compiles without DOM or Node typings** because it runs in all four runtimes;
  `src/globals.d.ts` declares only `console`.
- **`exactOptionalPropertyTypes` is off.** It conflicts with React and with the specification's optional-field
  interfaces. All other strict flags are on.
- **Version source.** `VERSION` in `packages/shared/src/constants.ts` must equal the root `package.json` version; both
  a unit test and `pnpm validate` enforce it. `pnpm release version <x.y.z>` sets it in all of them at once.
- **Dependencies pinned exactly** (`.npmrc` `save-exact=true`; `pnpm validate` rejects ranges).
- **`pnpm dev`** watches bundles and declarations but does not rewrite the build manifest; run `pnpm build` for a
  hashed build.
- **Corepack on Windows.** `corepack enable` needs administrator rights when Node.js is installed in Program Files.
  Without them, `corepack pnpm <command>` works the same way.
- **Discord updates on Windows** install into a new `app-<version>` folder, which drops any injection. The injector
  identifies an installation by its parent folder (for example `%LOCALAPPDATA%\DiscordPTB`), so after an update it
  reports "Repair required" and Repair installs again. Re-injecting automatically from inside Discord is Phase 3
  (patcher), following Vencord's approach of re-patching the newest `app-*` folder on quit.
- **Platform verification.** Development and testing happen on Windows 11. macOS and Linux code paths are written to
  their platform documentation but are marked "not yet verified" until run on those systems.

## Injector (Phase 2)

- **Loader layout.** Same scheme as Vencord and Equicord, since Discord loads `resources/app.asar`: the original moves
  to `_app.asar` and a small loader replaces it. The loader's `package.json` keeps `"name": "discord"`, because Electron
  derives the user-data folder from it. A `vantacord` key in it carries the loader format, version and target paths,
  which is how the injector recognizes its own loader. The loader script is generated (`src/loader.ts`), not copied.
- **Fail-safe loader.** The loader starts Discord unmodified when the runtime is missing, throws, or
  `VANTACORD_DISABLE` is set. A broken Vantacord build therefore cannot stop Discord from opening.
- **Runtime outside Discord's folder.** The runtime lives in the data folder (`dist/`), so a rebuild never touches
  Discord, and Discord updates never delete it.
- **`process.noAsar`.** Inside Electron, `fs` treats `.asar` files as folders. The injector's main process turns that
  off, and `@electron/asar` uses `original-fs` there.
- **Archive validation.** Every archive is parsed and checked (entry names, offsets within the file, link targets)
  before it is read, backed up or extracted. `@electron/asar` 4.3 validates headers too; both layers run.
- **Other mods.** An app.asar that is a small loader (package.json plus one script), or a `resources/app` folder, is
  reported as another mod by name (Vencord, Equicord, BetterDiscord, ...) and is never changed.
- **Backups are content-addressed.** A second install of the same original reuses the existing backup (same SHA-256).
  Backup folders are created by staging and renaming, so an existing one is never overwritten.
- **Writability** is a permission check (`access W_OK`). An earlier draft created and deleted a probe file in every
  Discord folder on each refresh, Stable's included; that was removed. Windows ACL denials surface when an operation
  writes, and the operation rolls back.
- **Closing Discord.** First a normal close request (`taskkill /T` or `SIGTERM`), then a forced one after 5 seconds.
  Discord minimizes to the tray on a normal close, so in practice the forced close is what ends it. Discord is only
  closed when the user asks (`--close`, the button, or the setting).
- **IPC.** The window is sandboxed with context isolation, and IPC is accepted only from the injector's own page. Every
  argument is validated in `src/api.ts`. Installation ids must belong to an installation the main process detected
  itself. Folders are added only through the native folder picker, never from a string the page sends. The build
  manager runs a fixed command (`node tsx scripts/build.ts`) without a shell.
- **CLI.** `dist/cli.cjs` runs the same operations without Electron. It exists for scripted use and for installs that
  need elevated rights (for example Linux system packages).
- **Plugin catalog.** It lists `plugins.json` from the deployed runtime, which the plugin build writes from Phase 6. It
  is empty until then, and the page says so.
- **The owner's local anti-stealer tool.** It suspends Discord PTB when PTB starts
  (`BrowserMemoryWatch`), with or without Vantacord. This was observed at 01:14 on a clean PTB and again during the
  live test. The owner allowed PTB in the guard on 2026-12-12. Vantacord never touches `.ldb` files.
- **Discord updater error on PTB 1.0.1239.** PTB logs `InconsistentInstallerState: Attempt to install host that is
currently running` on start. An A/B run showed the same error on unmodified PTB, so Vantacord does not cause it. In
  Phase 3 it turned out PTB never gets past its splash screen: the updater reports `hosts_req_modules_installed: false`
  and `app-1.0.1239\modules` does not exist. The install is probably incomplete because the guard suspended PTB's
  first start. Reinstalling PTB should fix it.

## Main-process integration (Phase 3)

- **Preload through the session, not by replacing BrowserWindow.** Vencord and Equicord swap the `BrowserWindow` that
  `require("electron")` returns for a subclass that replaces Discord's preload and sets `sandbox: false`. On PTB's
  Electron 44.12.1 that fails: `require.cache["electron"].exports` is getter-only (seen in the live test). Vantacord
  uses Electron's supported `session.registerPreloadScript` on every session Discord creates. Electron runs it before
  each page's own preload. Discord's window options, its preload, **its sandbox and context isolation stay as Discord
  set them**, which is safer than turning the sandbox off.
- **Where the bridge exists.** The preload only acts in the top frame of `https://discord.com`, `ptb.discord.com` and
  `canary.discord.com`. The main process checks the same thing on every IPC message (sender's main frame, Discord
  origin), so the splash screen, iframes and pages that navigated away get nothing.
- **Bridge surface.** `window.VantacordNative` has settings get/set, QuickCSS get/set/onChange, runtime version and
  info, log, and openExternal. Each is one fixed IPC channel from `packages/shared/src/ipc.ts`. Payloads are validated
  in the main process: settings must be plain JSON objects (max 1 MiB, depth 32), CSS max 1 MiB, log entries trimmed,
  URLs only `https:`, `http:` and `mailto:`. No Node API, file path or process reaches the page.
- **Data stays outside the runtime.** Settings are in `<data>/settings/settings.json`, QuickCSS in
  `<data>/settings/quickCss.css`, logs in `<data>/logs/vantacord.log`, and the boot state in `<data>/state/`. The runtime
  in `<data>/dist` can be replaced or removed without touching them. A settings file that is not a JSON object is
  renamed to `settings.json.corrupt-<time>` and kept, never overwritten.
- **Data folder discovery.** The runtime derives the data folder from its own location (`<data>/dist/patcher.js`).
  Nothing has to be passed through Discord's process.
- **Loader format 2.** The patcher sets `global.__vantacordDiscordStarted` right before it hands over to Discord. If
  Discord itself throws after that, the loader rethrows instead of starting Discord a second time. Format-1 loaders
  show as "outdated", and Update rewrites them.
- **Problems in Vantacord's setup never stop Discord.** Any error before the hand-over is logged and Discord starts.
  Missing `_app.asar` or package.json throw early so the loader's fallback starts Discord.
- **Compatibility check.** Electron 30 or newer is required. 44 is tested; other versions are allowed and logged as
  untested.
- **Crash-loop guard.** A start counts as failed until a Discord page reports ready and stays up 20 seconds. After 3
  failed starts in a row, the next start runs Discord without Vantacord once, then tries again.
- **DevTools.** Discord only opens DevTools when its `appSettings` key
  `DANGEROUS_ENABLE_DEVTOOLS_ONLY_ENABLE_IF_YOU_KNOW_WHAT_YOURE_DOING` is set. Vantacord sets it only when the user
  turns on `core.enableDevTools` (in `settings.json` until the Phase 5 settings UI). Off by default.
- **Discord updates.** On Windows, at `before-quit`, the runtime checks for a newer `app-<version>` folder. If its
  `app.asar` is an original Discord archive and nothing else is installed there, it moves it to `_app.asar` and copies
  the loader in, undoing the move if the copy fails. Archives are read with `original-fs` and a small header reader,
  because Electron's archive-aware fs caches old headers. The injector shows the new folder as needing Repair to
  refresh its record and backup.
- **No CSP changes and no custom protocol yet.** Vencord's main process rewrites Discord's Content-Security-Policy
  headers and registers a `vencord://` protocol for themes. Neither is needed for Phase 3, and the spec asks not to
  change unrelated Electron behavior. They will be added only when a feature needs them, with the reason recorded here.
  One CSP change exists (2026-12-13): with BetterYouTubeEmbeds on and its "restore blocked videos" setting on at start,
  `https://www.youtube-nocookie.com/embed/` is added to `frame-src` of Discord's own pages, nothing else. It needs a
  header listener on Discord's session; Electron keeps one per session, so a listener Discord sets later (its crash
  reporter's) is chained, not dropped (`packages/patcher/src/embedFrames.ts`).
- **Renderer start.** The preload runs `renderer.js` (deployed from Phase 4) in the page with
  `webFrame.executeJavaScript`, before Discord's scripts. Without it, the bridge still works and the preload logs that
  no renderer is deployed.

## Renderer core (Phase 4)

- **Patch `find` is a source search.** The spec's type comment calls `PatchDefinition.find` a "property path on the
  target module". A path cannot work: a function's code can only be changed by recompiling its module's source, and a
  module has to be found before it runs, when it has no exports yet. So `find` is text that occurs in the target
  module's source, as in Vencord and Equicord. Runtime patches on objects that already exist use `PatchHelper`.
- **`all`** applies a replacement in every module that contains `find`. Without it, a replacement stops after the
  first module it changes. A global regex already replaces every occurrence inside one module.
- **`$self` and `$args`.** In source patches, `$self` becomes `Vantacord.plugins["Name"]` (the plugin object on
  `window.Vantacord`). In runtime patches, callbacks get a context with `$self` (the call's `this`), `$args` (the
  arguments, which `before` may change), `original`, and `result` in `after`. `$args` does not exist in Vencord or
  Equicord; this is Vantacord's own design.
- **How patches compile.** Each replacement is compiled on its own with indirect `eval` (sourceURL
  `vantacord://webpack/<id>`). One that breaks the module is skipped and logged; the others still apply. A patched
  module that throws when it runs is run again unpatched. Discord's CSP allows `'unsafe-eval'` (checked 2026-12-12 from
  the public `ptb.discord.com/app` headers), so no CSP change is needed.
- **Finding Discord's webpack.** A setter on `Function.prototype.m` catches each webpack runtime as it is set up. The
  one whose public path `p` is `"/assets/"` is Discord's; it is adopted and the hook removed. Factories are wrapped, and
  later chunks are wrapped through a proxy on `m`. libdiscore's runtime also uses `/assets/` and loads first; it is skipped because its chunk-name function `u` returns one fixed file name (found by checking Discord's web bundle on 2026-12-12; Vencord skips it for the same reason).
- **Plugin lifecycle.** Source patches of the plugins that will run are registered before Discord's modules load.
  Plugins start when React and the Flux dispatcher are found. Turning on or off a plugin that has source patches takes
  effect after a restart; other plugins start and stop at once. Flux handlers and context-menu patches declared in a
  definition are added on start and removed on stop, and so are the plugin's `PatchHelper.for(name)` patches.
- **Definition additions.** `contextMenus` (patches by navId) and `enabledByDefault`. `definePlugin` also accepts
  extra members (helpers that patched code calls through `$self`).
- **Settings file.** `{ "version": 1, "core": {...}, "plugins": { "<Name>": { "enabled": bool, ... } } }`, migrated
  step by step on load. A stored value that does not fit its option is ignored in favor of the default. BIGINT is
  stored as a decimal string; CUSTOM stores what `fromValue` returns. Writes are validated and saved 300 ms after the
  last change.
- **Toasts and QuickCSS do not use Discord's internals.** Toasts are Vantacord's own DOM (`role="status"`,
  `aria-live="polite"`). QuickCSS uses a constructed stylesheet (`adoptedStyleSheets`), which CSP does not restrict.
- **Plugin catalog.** The build bundles the plugin definitions for Node, reads their name, description, authors and
  `required`, and writes `dist/runtime/plugins.json` for the injector. No plugin code is started for this.

## Settings UI (Phase 5)

- **Vantacord's own UI primitives.** `Forms`, `Margins`, `Button`, `Switch`, `TextInput` (plus `Select`, `Slider`,
  `TextArea`, `ErrorBoundary`) are Vantacord components styled with Discord's CSS variables, not Discord's internal
  components. Discord's components have no stable names; if one moved, every settings page would break. These follow
  the user's theme and keep working whatever Discord changes.
- **Discord's React, never bundled.** Components compile JSX to `React.createElement` against a binding to Discord's
  React (`core/ui/react.ts`), so hooks share Discord's React instance. The UI mounts in its own container with
  Discord's `createRoot` (react-dom/client, found by its `nodeType` check; seen in the web bundle, React DOM 19.2.3).
- **Two ways in.** Vantacord's settings window (`openSettings()`, the floating toolbar) works without touching
  Discord's UI code. The Settings plugin also adds a Vantacord section to Discord's own settings through its layout
  builder; that patch is FRAGILE (see PROGRESS.md) and can be turned off with the "Not in Discord's settings" option.
- **Reload instead of restart.** Plugins with source patches apply after "Reload Discord", which reloads the page and
  so reruns the renderer. A full restart is only needed for main-process settings (DevTools).
- **Setting types.** A setting's value type comes from its option type, not from its default: `default: true` still
  allows `false`. SELECT values are the union of the option values (`definePluginSettings` uses a `const` type
  parameter for this).
- **Accessibility.** Switches are `role="switch"` buttons with labels; fields are labelled with help and errors linked
  by `aria-describedby`; the settings window is a modal dialog that closes on Escape and returns focus; the result
  count of a search is announced; motion is reduced when the system asks for it.

## Vencord compatibility layer (Phase 7)

- **Plugins run as Vencord wrote them.** Instead of rewriting each port against Vantacord's API (Phase 6), Phase 7
  copies Vencord's plugins together with the parts of Vencord they import (`api`, `components`, `utils`, `webpack`,
  `shared`) into `packages/renderer/src/vencord/`, mirroring Vencord's `src/`. Vencord's import aliases (`@api`,
  `@webpack`, ...) resolve there at build time (`scripts/vencord-paths.ts`). This keeps upstream behavior and makes
  updating a port a copy, not a rewrite. Copied files are kept as upstream wrote them (no lint or formatting rules
  apply; `tsconfig.vencord.json` type-checks them); local edits are marked `Vantacord:`.
- **One plugin manager.** `vencord/adapter.ts` turns each Vencord plugin into a Vantacord plugin: authors become names,
  the Vencord APIs it uses become dependencies, its options become a settings schema, its patches are flattened one
  replacement per patch, and its features (commands, chat-bar and popover buttons, decorations, accessories, styles,
  badges, flux handlers with Vencord's `this`) are registered on start and removed on stop. Vantacord's manager does
  the ordering, isolation and status for both kinds of plugin.
- **Vantacord replacements for Vencord's core.** Vencord's settings store, plugin manager, webpack patcher,
  context-menu and badge APIs are not copied. Small Vantacord modules with the same names stand in for them
  (`api/Settings.ts`, `api/PluginManager.ts`, `api/ContextMenu.ts`, `api/Badges.ts`, `webpack/patchWebpack.ts`), backed
  by Vantacord's settings, plugin manager, patcher and APIs. Plugin settings live in Vantacord's settings file under the
  plugin's name, so Vencord's settings migrations (`migratePluginSettings`) work on them.
- **Vencord's module finder is used for Vencord code.** Its `webpack.ts` and `common/` are copied and fed Discord's
  modules by `vencord/bootstrap.ts`, which hands it the webpack require that Vantacord's finder adopted and every
  module as it loads. Both finders read the same modules; neither patches anything the other relies on.
- **Data store.** Vencord's IndexedDB store is used by some ports. Its database is renamed `VantacordData`, so it never
  shares data with a Vencord install on the same site (the web build); on desktop each Discord channel has its own
  profile anyway.
- **Hosts.** Vencord plugins do not declare the hosts they contact, so the adapter adds them from a table written by
  reading the ported code (`PLUGIN_HOSTS`); plugins show them on their card. Translate contacts Google's translation
  endpoint (and DeepL or Kagi when chosen, through their main-process helpers since Phase 8); SpotifyControls contacts `api.spotify.com`.
  SpotifyControls passes the Spotify connection's access token, which Discord's own Spotify module holds, to that
  module's request function for Spotify's player API only, the way Discord's own player controls do. No ported plugin
  reads the Discord token.
- **Not supported yet.** Badges that are React components or computed per user, Vencord's settings modal (settings
  appear in Vantacord's window; CUSTOM, BIGINT and hidden options are not shown), RegExp `find`s (no ported plugin
  uses one; they would be skipped with a warning). Main-process helpers (`native.ts`) were added in Phase 8.
- **Not ported.** Plugins with no Vencord or Equicord source (listed in PROGRESS.md). The `.web` plugins were built
  from Phase 9 on.

## Advanced features (Phase 8)

- **Main-process helpers.** A ported plugin's `native.ts` is bundled into the patcher (`~pluginHelpers`, generated by
  `scripts/build.ts`) and called through one IPC channel, `vantacord:plugin-helper`. The channel accepts calls only
  from Discord's own page, only for a plugin that is enabled in the settings file, only for functions the helper
  file exports itself, and only with plain JSON arguments (at most 8, 256 KB). User plugins cannot bring a helper
  of their own (security rules 2 and 7). They can still call the built-in plugins' helpers: the bridge is a global in
  Discord's page, the main process cannot tell which code in the page is calling, and page code can turn a plugin on
  by saving the settings. Reading a user plugin's source before installing it is the protection. A test fails if any helper mentions `child_process`, `spawn`, `exec`, `eval`, `vm`
  or `worker_threads`.
- **AIAssistant.** Written for Vantacord. Requests run in Discord's main process with plain `fetch`, not an SDK:
  no third-party code goes into the main process, and one code path serves Anthropic and OpenAI-compatible servers.
  The API key is encrypted with Electron `safeStorage` (the system key store) in `<data>/state/aiAssistant-key.json`,
  saved together with the provider and server it was entered for, and only ever sent to that server: changing the
  server in the settings needs the key entered again. The key never returns to the page. Without a system key store
  the key is not saved at all. Servers must be https (http only for this computer, for local models); redirects are
  refused. Defaults: `https://api.anthropic.com` with model `claude-opus-5-5` and API version `2026-10-21`;
  server-side fallbacks (`fallbacks: "default"`) are requested only from Anthropic's own server; a refusal is shown as
  such. Messages are sent only when the user presses a panel button, and each button names how many messages go
  where. The model is told that the transcript is other people's text and not instructions. Answers are kept in
  memory for the session (optional) and never written to disk.
- **GhostClient.** Written for Vantacord. Instances find each other through files in `<data>/state/ghost` (all
  Discord channels share the Vantacord data folder): each instance writes its status every two seconds (its channel,
  process ID, the signed-in account's display name, connection and voice state; never a token or user ID) and reads
  the others'. Commands (focus, restart, mute, unmute, deafen, undeafen) are queued in a file per instance and
  expire after 30 seconds. The microphone rule: an instance that joins voice or unmutes takes the microphone; any
  other live instance that sees the newer claim mutes itself. GhostClient starts no processes and opens no
  connections: restart uses Discord's own relaunch, and starting a stopped instance is left to the injector's
  Start button. An installed Discord without Vantacord (Stable, until 2026-12-12) is listed without controls.
  A file-based exchange was chosen over a named pipe: no listening socket, no shared secret to protect, and
  folder permissions already limit it to this user.
- **PluginInstaller.** Lives in the injector, not in Discord: it copies plugin source into `userplugins/` for the
  next build. The user picks a folder or a `.ts`/`.tsx` file; the injector reads it (source files only, no links,
  no `node_modules`, at most 100 files and 2 MB) and shows every file in full with a trust warning and text-match
  hints (tokens, storage, network, `eval`, native modules). Installing copies the reviewed text, not the files as
  they are by then, and the page can only install the plugin the main process last reviewed.
- **SupportHelper.** Written for Vantacord (Vencord's is tied to its support server): two commands that post
  versions, compatibility and plugin names into the chat when the user runs them.
- **Decor and ReviewDB servers.** Both servers are settings (decision 8). They identify the client as `vantacord`,
  which the public servers may reject; a self-hosted server can accept it.
- **Hosts.** Added to `PLUGIN_HOSTS`: AIAssistant (`api.anthropic.com`, `api.openai.com`, or the configured server),
  Decor, ReviewDB, MoreCommands (cat, dog, Reddit and nekos.best APIs) and petpet (`raw.githubusercontent.com`).
- **Lint coverage.** ESLint's ignore list now matches files rather than folders, so Vantacord's own files inside the
  copied tree (listed below) are linted; before, the exceptions were silently ignored.

## Web build (Phase 9)

- **One renderer, two bridges.** `packages/web` builds `dist/web/vantacord.js` from the same
  `packages/renderer/src/runtime.ts` the desktop app runs; only the bridge differs. `packages/web/src/shim.ts`
  provides `window.VantacordNative` before the renderer starts, as the preload does on desktop.
- **Settings in the page's storage.** Settings and QuickCSS are saved to discord.com's `localStorage` under
  `VantacordSettings` and `VantacordQuickCss`, with the desktop size limits (1 MB each). The bridge keeps a
  reference to `localStorage` before Discord's code removes it from `window`, and reads and writes only those two
  keys; Discord's own entries (including its token) are never read (security rule 1). If storage is disabled,
  settings last until the page reloads. QuickCSS saved in one tab applies in the others.
- **Per-host plugin sets.** Plugin folders ending in `.desktop` are left out of the web build and folders ending in
  `.web` out of the desktop build (Vencord's convention). AIAssistant and GhostClient were renamed to
  `aiAssistant.desktop` and `ghostClient.desktop`: both depend on main-process helpers. The web build sets Vencord's
  flags `IS_WEB` and `IS_EXTENSION` to true and `IS_DISCORD_DESKTOP` to false.
- **Capability checks.** `RuntimeInfo` gained `host` (`"desktop"` or `"web"`). On the web, plugin helpers reject with
  "needs the Vantacord desktop app", links open in a new tab (http and https only) and the DevTools switch is
  hidden. The renderer's existing checks (eval allowed, constructed stylesheets) apply unchanged.
- **The extension.** Manifest V3 for Chrome (111+) and Firefox (128+), decision 11: one content script in the page's
  main world at `document_start` on `discord.com`, `ptb.discord.com` and `canary.discord.com`. No permissions, no
  host permissions beyond those matches, no background script, no remote code. Vencord's keyboard-command service
  worker was not copied; WebKeybinds needs none. The Firefox add-on ID `vantacord-web@vantacord.local` is a
  placeholder until a signing account exists (Phase 10).
- **Discord's content security policy is kept.** Vencord's extension removes Discord's CSP headers. Vantacord does
  not: the policy allows `'unsafe-eval'` (needed for source patches) and inline styles, and constructed stylesheets
  are not restricted, so the core works under it. The cost is that `connect-src` blocks plugin requests to hosts
  other than Discord's (Translate's Google back end, MoreCommands' APIs, ReviewDB, Decor, petpet). Removing the
  policy would weaken a protection Discord's page relies on, for every script in it; relaying those requests through
  the extension would need host permissions and a background script. Both were left for a later decision.

## Production readiness (Phase 10)

- **Plugin selection.** `pnpm build --exclude A,B` (and the injector's "In build" toggles, saved as
  `excludedPlugins` in the injector settings) leaves built-in plugins out of both the desktop and web bundles and
  their main-process helpers out of the patcher. Required plugins and every dependency of an included plugin are
  kept, with a warning; unknown names are ignored with a warning, so a stale setting cannot break a build. The
  catalog (`plugins.json`) always lists every plugin with `included`, so a left-out plugin can be chosen again.
- **Release format.** `pnpm release` runs `pnpm validate` first (the specification's "verify that all required
  packages compile"), then a production build, and writes the archives, `SHA256SUMS`, the build manifest and
  `release.json`. `release.json`'s exact bytes are signed with Ed25519 (`release.json.sig`, base64): Node's own
  crypto, no dependency, and one signature over one file rather than per-file signatures. Archives are plain ZIP
  written by `packages/injector/src/zip.ts` (stored or deflated, no ZIP64, fixed timestamps so the same files give
  the same archive). The same file reads archives for updates and refuses absolute paths, `..`, symbolic links,
  duplicate names, more than 200 entries or more than 128 MB.
- **Signing key.** Created by the owner with `pnpm release keygen <folder>`, which refuses folders inside the
  repository and never overwrites a key. The public key goes into `RELEASE_PUBLIC_KEYS`
  (`packages/shared/src/release.ts`), which is **empty** in this commit: the key is the owner's to create, so no
  release can be installed until it exists. A release made with a key that is not in that list is refused before
  building, since injectors built from it could not verify it.
- **Updates.** "Update staging" and "atomic updates" are the injector's existing runtime swap (stage a copy, verify
  every file's hash, move the old runtime aside, move the new one in, undo on failure), now also fed from a
  downloaded release: signature, size and SHA-256, safe unpacking, a required-files check and a downgrade check
  (the installed release's `release.json` is kept with the runtime). Settings live in other folders and are never
  touched; a test runs install, update, repair, uninstall and install again and compares them byte for byte. There
  is no update check over the network: the project has no release host yet, and rule 3 keeps automatic installation
  off anyway.
- **Packaged injector.** Electron's prebuilt binary for the release machine's platform with the injector in
  `resources/app` (`default_app.asar` removed, executable renamed on Windows and Linux; on macOS `Electron.app`
  keeps its name, as renaming a bundle also needs its Info.plist changed). Cross-platform packing would need other
  platforms' Electron downloads, so each platform is packed on its own machine. A packaged injector carries its
  runtime in `runtime/` and uses it even when unzipped inside a source checkout; the build manager and the plugin
  installer need a checkout and say so. The packaged CLI runs as
  `ELECTRON_RUN_AS_NODE=1 "Vantacord Injector.exe" resources/app/cli.cjs <command>`.
- **Hot reload.** `pnpm dev:deploy` deploys the runtime after each rebuild; Discord re-reads `renderer.js` on each page
  load, so a reload (Ctrl+R) picks up renderer changes. Patcher and preload changes need a restart; reloading them
  in place would mean replacing main-process code in a running Discord.
- **Performance.** The source patcher now tests each module against one regular expression of all pending `find`
  strings before looking at individual patches. On Discord's web bundle (12,679 modules, 18.5 MB) with every desktop
  plugin, a full pass went from 560–710 ms to 140–310 ms with the same 95 modules patched. Production bundles:
  `renderer.js` 564 KB (190 KB gzipped), `patcher.js` 27 KB, `preload.js` 4 KB.
- **Supervisor package.** The specification's file tree lists `packages/supervisor` (launcher, instances, IPC,
  health). Its work is done elsewhere: starting instances is the injector's Start button (security rule 2 keeps
  process starts out of Discord), and instance discovery, commands, health and microphone ownership are GhostClient's
  main-process helper (`plugins/ghostClient.desktop/native.ts`), exchanging files in `<data>/state/ghost`. A
  separate always-running supervisor process would add a background service with no extra capability.
- **Security review.** Recorded in SECURITY.md, with the automated "Security rules" check in `pnpm validate`.

## Nightcord

The official source repository is `https://source.nightcord.st/nightcord/nightcord`. This is confirmed by the release
API URL hardcoded in Nightcord's own installer (`/api/v1/repos/nightcord/nightcord/releases/latest`). With the owner's
go-ahead it was cloned on 2026-12-12 (commit d3cca3f, hooks and LFS disabled) into `../vantacord-refs/Nightcord`,
outside this repository. Its code contains the patterns listed under Security rules, so until 2026-12-13 it was used
only as a description of features.

On 2026-12-13 the owner asked for Nightcord's own plugins (`src/nightcordplugins`, 157 of them) to be ported after
review. Nightcord is GPL-3.0-or-later. The review:

- Every file was screened for token and credential access, cookies and other apps' storage, child processes and
  PowerShell, `eval`, `new Function`, remote scripts, Mellowtel, encoded or obfuscated strings (every hit was an
  image, an encryption helper or a decoder) and the hosts contacted.
- Excluded whatever their code, by what they do:
    - against the security rules: antiMoveDeco, DMBomb, dmPurger, enhancedScreenshare, GhostInstaller.desktop, multiInstance, privateBrowser, soundcloudPlayer, statusCycler, stereoInstaller.desktop, tokenImporter, totpManager;
    - aimed at other people (spam, harassment, watching or scraping people, fake messages, friends or permissions for
      screenshots; autoClaim, fakeFriends, fakePerm, followMe and PrevNames were ported later, below): AutoCallRecorder, autoClaim, autoDeco, autoMute, fakeAccount, fakeDM, fakeFriends, fakePerm, FakeVoice, floodPanel, followMe, massDM, mutualScanner, PrevNames, serverCloner, Surveillance;
    - obtaining Discord's rewards with faked progress: autoQuests (ported later, below);
    - Nightcord's own infrastructure, or depending on Nightcord-only changes to Vencord's core (`backpack`,
      `profileDrawing`, `fastPFP`) or replacing Discord's request function for all of Discord (`lockGroup`):
      _kamidereCompat, _utils, autoTranslateNightcord, backpack, compactMode, fastPFP, lockGroup, nightcordAI, nightcordOfficialDM, nightcordUpdater, profileDrawing, stealthMode;
    - already in Vantacord from Vencord or Equicord: _api, antiDeleteMessage, callTimer, crashHandler, disableCallIdle, ghostClient, hideAttachments, imageLink, imageZoom, memberCount, messageLogger, noUnblockToJump, optimisations, pinDms, platformIndicators, previewMessage, reverseImageSearch, showHiddenChannels, showHiddenThings, spotifyCrack, translate, unlockEmoji, userVoiceShow, validUser, voiceDownload, voiceMessages, VolumeBooster;
    - Equicord's or Vencord's plugins under a Nightcord header, to be taken from the original if wanted: equicordHelper, equicordToolbox, iconViewer, ignoreCalls, messageLoggerEnhanced, musicControls, themeLibrary, unlimitedAccounts, viewIcons, whosWatching.
- In the plugins ported (listed under "Third-party code"), every line that touches the network, storage, the keyboard,
  the page's HTML, Electron or Discord's API, and every patch replacement, was read; the rest was not read line by
  line. Two plugins read the Discord token as a fallback (`hypeSquadChanger`, `bulkFriendRemove`); the fallback was
  removed and Discord's own modules are used. Plugins that Nightcord turned on by default, or required, start off.
- Second pass (the other 37, 2026-12-13), screened the same way:
    - ported with changes: antiDMAll, autoJoin, autoReply, bigFileUpload, customStream, encryptedMessage,
      EnhancedRandomVoice, exportDM, messageCleaner, passcodeLock, platformSpoofer, previewHTML, savedMessages,
      SaveThem, SaveVideos, screenFreeze, SecureBookmarks, snipeAttachments, validSearch. The changes:
        - platformSpoofer was later (2026-12-17) replaced by Equicord's version, as copied into Illegalcord at 36c7015:
          Nightcord's faked the OS, device and user agent and closed the gateway on every start and stop, and Discord
          logged the owner out. Equicord's patches the identify payload to change only `browser` (and, for VR, `os`
          and `device`), applied on reload.
        - exportDM read the Discord token for direct API calls; Discord's own request module is used instead. Its HTML
          export, when opened in a browser, loads a component script and styles from cdn.jsdelivr.net and emoji from
          cdnjs (left as is: it runs in the browser that opens the file, not in Discord).
        - The main-process helpers of SaveVideos, snipeAttachments and savedMessages wrote, read, deleted or opened any
          path the page sent. They were rewritten for Vantacord with the same functions, limited to the plugin's own
          folder or one chosen in the folder dialog, plain file names and Discord's media servers (HTTPS, no
          redirects); opening folders in Explorer was removed (rule 2). The rule-2 test now also forbids
          `shell.openPath`, `shell.showItemInFolder` and `shell.openExternal` in helpers.
        - Audit fixes (2026-12-13): SaveVideos and snipeAttachments share `vencord/shared/saveFiles.ts`. Folders picked
          in the dialog are kept in `<Vantacord data>/state/save-folders.json`, which only the main process writes, so
          they still work after Discord restarts. Server, channel and file names lose leading and trailing dots and
          spaces and Windows device names, so a server named `..` can no longer send files outside the folder.
        - previewHTML rendered a sent HTML file with `allow-same-origin` (with scripts allowed, that file got Discord's
          page and login); it now runs scripts only in an empty origin, or none.
        - bigFileUpload's helper uploads only to gofile.io, catbox.moe (and litterbox), or over HTTPS to a custom
          uploader you set; the page-side gofile server lookup (blocked by Discord's CSP) was removed.
        - passcodeLock fetched six imgur GIFs at load, even with the plugin off; that preload was removed. Its passcode
          hash is PBKDF2-SHA-1 with 4,000 iterations, weak against someone with the settings file; it is a screen
          lock, not encryption. encryptedMessage and SecureBookmarks use PBKDF2 and AES-256-GCM with random salts
          and IVs; their passwords are stored in the settings file in plain text.
        - encryptedMessage replaces Discord's event dispatcher while on (restored on stop), to decrypt messages as
          they arrive. autoReply sends messages for you; autoJoin joins calls for you (automation Discord may act on).
    - excluded: clearActivityHistory, eventLogs and SaveGroups (replace Discord's request or send function for all of
      Discord, like lockGroup); sharePerms (runs ban, kick, timeout and nickname commands that other users send,
      through your account); wordBomb (plays a multiplayer word game for you; ported later, below); qxChat, youtubePlayer and
      previewWebsite (frame other sites: they would need a CSP change, and previewWebsite sends every linked domain to
      Google's favicon service); mullvadDNS (imports Nightcord's main-process code, resolves any URL the page sends and
      replaces `window.fetch` for all of Discord, rewriting hostnames to IP addresses); aiSummarizer, alwaysRight,
      autoCorrect, autoResponder and voiceDictation (need Nightcord's AI module and its Groq and Gemini keys; AIAssistant
      covers this here); ClientDiagnostics, DynamicIslande and channelWallpaper (need Nightcord-only modules: its
      core settings and plugin list, its musicControls, and PluginSync/OAuth2 APIs).
    - customProfile was ported later the same day at the owner's request (own-profile changers, below).
- Six more at the owner's request (2026-12-13), first left out as aimed at other people:
    - fakeFriends and fakePerm: client-only, like the own-profile changers. fakePerm makes admin and moderation
      controls appear; while it is on, the moderation requests they make (mute, deafen, move, disconnect, nickname,
      roles) are answered locally and never sent, which also swallows real actions on servers where you are a mod.
    - autoClaim clicks a button on bot messages in a ticket category you choose (an interaction from your account).
    - followMe moves a user you pick into each voice channel you join; it needs Move Members there.
    - PrevNames runs the Crow Bots username-history command for you (you must join its server). It read the Discord
      token for one profile request; Discord's request module is used instead. It reads the gateway session ID, which
      Discord's own client sends with every command.
    - wordBomb (French only) suggests and types words for the WordBomb game. Its word lists, French Wikipedia theme
      words and Groq definitions are fetched by `wordBomb/native.ts` (fixed hosts) since Discord's CSP blocks them in
      the page; its options moved from Discord's localStorage to plugin settings, and its Groq key from Nightcord's AI
      module to a WordBomb setting (stored in plain text). Nightcord's native typing helper does not exist here, so it
      types through Discord's composer.
    - All start off.
    - Still excluded: DMBomb, massDM and floodPanel (spam; DMBomb also rotates other accounts' tokens), NightyNitroSniper (claims
      gifts meant for others, through the Nighty selfbot's files; NitroSniper was ported later, below), mutualScanner (scrapes member lists of whole servers),
      antiMoveDeco (undoes moderators moving or disconnecting you), enhancedScreenshare (its helper starts programs,
      against rule 2), dmPurger (logs in to your email with its password and runs PowerShell; rewritten later, below),
      FakeVoice (FakeMuteAndDeafen does the same).
- autoQuests (owner's request, 2026-12-13): first left out because it reports quest progress you did not make (watch
  time, play time, stream time) to Discord's quest API to claim the rewards. The owner chose to take that risk with
  their own account. It contacts only Discord's API (`/quests/...`), through Discord's own request module; it reads no
  token and starts no programs. While on it wraps `history.pushState`/`replaceState` (restored on stop) to notice
  when the Quests page opens. Changes: "Open Quests Page" uses Discord's router instead of reloading the page. Starts
  off; once on, its own defaults resume quests in progress and enroll in new ones.
    - Equicord's user-area button API (`api/UserArea.tsx`, `plugins/_api/userArea/`) was copied for customStream and
      EnhancedRandomVoice and wired into the adapter.

## Illegalcord

Illegalcord (https://github.com/ImHisako/Illegalcord) is a fork of Equicord, GPL-3.0 (its LICENSE), with 83 plugins of
its own in `src/illegalcordplugins`. At the owner's request (2026-12-13) it was shallow-cloned (commit 36c7015, 26 MB
on disk) into `../vantacord-refs/Illegalcord` for review and screened like Nightcord:

- Ported: 2FA HIder (as twoFaHider), BoosterCount, ClanSwitcher, ConsoleCleaner, DisableAnimations, EmbeddedURLs,
  ExpandedWidgets, FastGifPicker, Hisako's Optimizations (as HisakosOptimizations), OpenOptimizer, OpSec, ScamLinkDetector, ScreenShareAlert,
  SilentEdit, SoundPad, StaffDetector, StereoScreenshareAudio, TypingFriends, VoiceServerInfo, WebRTCLeakPrevent,
  ZeroWidthSanitizer. Changes:
    - BoosterCount and ClanSwitcher read the Discord token for direct requests (BoosterCount with copied browser
      headers); Discord's own request module is used instead. ClanSwitcher changed your clan tag every 5 seconds by
      default (floor 1 s); the default and floor are now 60 seconds.
    - ScamLinkDetector's "delete the message" option was removed (its request had no login, so it never worked). Its
      blocklist download and VoiceServerInfo's IP location lookup moved into main-process helpers with fixed hosts,
      since Discord's CSP blocks them in the page.
    - StaffDetector's built-in sounds (clips from games and anime, loaded from jsdelivr) were not copied; it plays only
      sounds you add.
- Excluded:
    - against the security rules (start programs, edit files outside Vantacord, the registry or Discord's install):
      ClientIcon.desktop, configEditor.desktop, CustomDNS, DiscordCleaner.desktop, FloeP2PService.desktop,
      GhostSelfbot, MultiInstance, PrivateSearchEngine.desktop, RamOptimizer.desktop, SecureZipper,
      stereoInstaller.desktop, vencord-gpubinder-main, yMusicSync.desktop, SoundcloudRPC.desktop;
    - aimed at other people or at Discord's rules (spam, bypassing server moderation, faking mute, taking gifts,
      watching or scraping people, detecting blocks; FakeMuteAndDeafen and serverCloner were ported later, below): AutoModBypass, detectBlock, dontLimitMe, FakeMuteAndDeafen,
      MassMention, mutualScanner, NightyNitroSniper, NitroSniper, OSINTToolkit, presenceLab, serverCloner, stalker,
      statusCycler, Surveillance;
    - replacing Discord's request function for all of Discord: Silentcall (ported later, below);
    - Illegalcord's own infrastructure: _kamidereCompat, ghostClient, IllegalcordAnnouncements,
      IllegalcordDynamicIsland, illegalcordEasterEgg, IllegalcordTutorial, legalWarnings, NightcordPort, PluginStars,
      shareClientConfig;
    - logging gateway payloads to the console (may include private data): gatewayLogger;
    - already here, or Equicord's and taken from there if wanted: ClientDiagnostics, crashHandlerEnhanched,
      customStream, DiscordLock, FollowUser, illegalMessageLogger, philsPluginLibrary, betterMicrophone.desktop,
      betterScreenshare.desktop, platformSpoofer, SecureBookmarks, Securecord, SecurecordOpossum, sendTrail,
      SilentDelete, StreamProof.
- Own-profile changers (owner's request, 2026-12-13): BadgesSelector, LarpCord and ServerBadges from Illegalcord, and
  customProfile from Nightcord. They change how your own name, avatar, banner, badges and profile look in your client
  only; nobody else sees the change. They were first left out because screenshots of fake staff badges are a scam prop;
  the owner pointed out that Inspect Element does the same, so excluding them protects no one. Reviewed: BadgesSelector
  and ServerBadges contact nothing; LarpCord only reads Discord's shop catalog (for profile effects) and stores its data
  locally. customProfile could sign you in to Nightcord's server through Discord OAuth and upload your profile there for
  other Nightcord users to see; `customProfile/noSync.ts` (written for Vantacord) replaces Nightcord's PluginSync and
  OAuth2 modules, so sharing and seeing others' shared profiles are always off. Still excluded: Nightcord's fakeAccount
  (copies a real person's profile onto yours), fakeDM (fake messages from real people), fakeFriends and fakePerm.
- FakeMuteAndDeafen and serverCloner (owner's request, 2026-12-13), first left out as aimed at other people:
    - FakeMuteAndDeafen tells Discord's server you are muted or deafened (so others see the icon) while your client keeps
      sending your microphone or playing their voices. It changes only your own voice state and local audio; it
      contacts nothing. Its `/fakemute` and `/fakedeafen` commands only reply locally.
    - serverCloner (Illegalcord's, not Nightcord's, which reads the Discord token) copies a server you can see (channels,
      roles, emoji, stickers, soundboard, onboarding, settings) into a new server or one you own, through Discord's own
      request module and its CDN. Before it overwrites a server you own it asks; it then deletes that server's channels
      and roles. The source server is only read. Removed: its version display and update check against the cloner's
      GitHub repository (`components/VersionDisplay.tsx`, `components/UpdateModal.tsx`, `constants.ts`), which also
      opened a browser link.
    - Both start off.
- DiscordHardened (owner's request, 2026-12-13), renderer half only. Ported: the request firewall on fetch,
  XMLHttpRequest and sendBeacon (telemetry, Sentry, tracing, fingerprinting, GoofCord's lists, your own URL rules),
  fingerprint reduction (hardware, WebGL/WebGPU, client hints, user agent as seen by page scripts), page-level blocks
  for camera, microphone, screen capture, clipboard reading, geolocation, notifications, hardware and gamepad APIs,
  microphone privacy (push-to-talk lock, mute lock), attachment-name warnings, embed allowlist, GIF and video
  autoplay, and an in-memory request log (no bodies, headers or query strings). It contacts nothing. Its security
  and request panels are shown in its plugin settings; its own settings page needed Equicord's settings components.
  Not ported, the whole main-process half: the advanced request log attaches Chrome's debugger to Discord's window,
  whose event stream carries every request header including the login token (rule 1); the session hooks replace
  Discord's own network, permission and proxy listeners at every start even with the plugin off; the browser
  launcher starts programs (rule 2). Lost with it: the desktop proxy, session-wide firewall, Electron permission
  handlers, navigation and webview blocking, and the user agent sent in request headers. `components/Notice.tsx`
  and `.css` are copied from Equicord for it. Starts off (the original starts on).
- Silentcall (owner's request, 2026-12-13), first left out because it replaces Discord's request function. Reviewed:
  its wrapper passes every request through untouched except `POST /channels/{id}/call/ring` sent within 15 seconds of
  you joining that call and naming nobody; that one is dropped (or narrowed to the people you tick in its right-click
  picker on a group call's button). Rings you send on purpose later go through. It contacts nothing, and on stop it
  restores the original function unless another plugin wrapped it since. Starts off.
- NitroSniper (owner's request, 2026-12-14; MIT, its LICENSE kept), first left out because it claims gifts meant for
  others. The owner's reasoning: a code posted in a channel they can read is one they could redeem by hand. Kept: it
  watches new messages for discord.gift / discord.com/gifts links and redeems each code once, in order, through
  Discord's own redeem action, skipping codes Discord already knows are used. Left out: the paid CAPTCHA-solver
  services (a way around Discord's bot detection; Discord's own CAPTCHA shows instead), reading the Nighty selfbot's
  log files for its alt accounts, and the webhook reports. It contacts nothing but Discord. Automatic redeeming can
  get an account flagged by Discord. Starts off.
- dmPurger (owner's request, 2026-12-13), rewritten from Nightcord's at d3cca3f. You pick the package.zip Discord
  emails you; the page reads it with the browser's own file and unzip support (no email login, no PowerShell, no
  native code). It reads only DMs and group DMs, refuses a package of another account, checks every ID before it goes
  into a request path, and deletes only after you confirm, one message at a time through Discord's request module,
  waiting when Discord asks. Progress is kept in IndexedDB so an interrupted run can be resumed by hand; it never
  resumes by itself. Left out: the automatic data requests, the log file of deleted messages and the reaction cleanup.
  Starts off.
- Not reviewed yet: IGP (bundles a minified OpenPGP.js build that could not be checked
  against its source; keyserver lookups would also need a helper), AnonLiDrop (an anon.li uploader; BigFileUpload
  covers uploads).

## Third-party code

Up to Phase 5 no source code was copied. For Phase 3, Vencord's main process (`src/main/patcher.ts`, `ipcMain.ts`, `settings.ts`,
`persistAfterDiscordUpdates.ts`, `csp/`) and preload were read for behavior. Vantacord's preload mechanism differs (see
above); the update re-patch and the DevTools `appSettings` key follow the same idea, written independently. The
injector's loader approach (`_app.asar` plus a loader that calls `app.setAppPath` and
requires the original main) follows the technique Vencord (GPL-3.0-or-later) and Equicord use; the code is written
independently. Runtime dependencies are listed with their licenses in `packages/injector/dist/ui/renderer.js.LEGAL.txt`
after a build. For Phase 4, Vencord's `webpack/patchWebpack.ts`, `webpack/webpack.ts`, `webpack/common/`,
`api/ContextMenu.ts`, `api/Badges.ts` and the `contextMenu` and `_api/badges` plugins (commit 7d6d15f,
GPL-3.0-or-later) were read. Vantacord's code is written independently. Facts about Discord's code were taken from
them: the `"/assets/"` public path, the common-module filters, and the `find` strings and regexes of the ContextMenuAPI
and BadgeAPI patches. For Phase 5, Vencord's `plugins/_core/settings.tsx` (same commit and license) was read for the `.buildLayout().map` patch target, the `$Root` builder key and the shape of settings layout nodes; the UI is written independently. Every adapted file is listed here with its source repository, path, commit, license and copyright
holder.

### Copied and adapted files (Phase 6)

All from Vencord (https://github.com/Vendicated/Vencord, commit 7d6d15f) unless noted, GPL-3.0-or-later, copyright
Vendicated and contributors (year in each file's header). Each file's header names its source path and what changed;
the common change is that imports point at Vantacord's API.

| Vantacord file                                                 | Source                                                                                                      |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `packages/renderer/src/core/messageEvents/index.ts`            | `src/api/MessageEvents.ts`                                                                                  |
| `packages/renderer/src/plugins/messageEventsApi/index.ts`      | `src/plugins/_api/messageEvents.ts`                                                                         |
| `packages/renderer/src/api/discord.ts`                         | store names and filters from `src/webpack/common/`                                                          |
| `packages/renderer/src/components/icons.tsx`                   | `src/components/Icons.tsx` (3 icons)                                                                        |
| `packages/renderer/src/plugins/unindent/index.ts`              | `src/plugins/unindent/index.ts`                                                                             |
| `packages/renderer/src/plugins/noReplyMention/index.ts`        | `src/plugins/noReplyMention/index.tsx`                                                                      |
| `packages/renderer/src/plugins/unsuppressEmbeds/index.tsx`     | `src/plugins/unsuppressEmbeds/index.tsx`                                                                    |
| `packages/renderer/src/plugins/revealAllSpoilers/index.ts`     | `src/plugins/revealAllSpoilers/index.ts`                                                                    |
| `packages/renderer/src/plugins/copyEmojiMarkdown/index.tsx`    | `src/plugins/copyEmojiMarkdown/index.tsx`                                                                   |
| `packages/renderer/src/plugins/normalizeMessageLinks/index.ts` | Equicord (https://github.com/Equicord/Equicord, commit 96c4bc8) `src/equicordplugins/normalizeMessageLinks` |

### Copied files (Phase 7)

- `packages/renderer/src/vencord/` (233 files): copied from Vencord (https://github.com/Vendicated/Vencord, commit
  7d6d15f), GPL-3.0-or-later, copyright Vendicated and contributors. Each file starts with an SPDX line and a
  `Vantacord: copied from ...` line naming its source path, followed by Vencord's own notice. Exceptions:
    - `plugins/clickableRoles/` and `plugins/gifCollections/` are from Equicord (https://github.com/Equicord/Equicord,
      commit 96c4bc8), GPL-3.0-or-later, copyright Equicord contributors; `TrashIcon` and `RemixIcon` in
      `components/Icons.tsx` are from Equicord too.
    - Written for Vantacord, not copied: `adapter.ts`, `bootstrap.ts`, `setGlobals.ts`, `globals.d.ts`,
      `ambient.d.ts`, `shims/`, `api/Settings.ts`, `api/PluginManager.ts`, `api/Badges.ts`, `api/index.ts`,
      `api/MessageEvents.ts`, `utils/intlHash.ts`, `webpack/patchWebpack.ts`. `api/ContextMenu.ts` is Vantacord's,
      with Vencord's `findGroupChildrenByChildId` copied in (noted in the file).
- `packages/renderer/vendor/discord-types/`: Vencord's `packages/discord-types` (same commit), type declarations
  and enums for Discord's internals, **LGPL-3.0-or-later**; its LICENSE file is kept beside it. Only the enums end up
  in the build.

### Copied files (Phase 8)

- `packages/renderer/src/vencord/` gained 78 copied files, same convention as Phase 7. From Vencord (commit 7d6d15f):
  the `voiceMessages`, `fakeNitro`, `decor`, `customRPC`, `reviewDB`, `relationshipNotifier`, `crashHandler` and
  `petpet` plugins, `plugins/_api/notices/`, `api/Notices.tsx`, `api/Notifications/`, `components/List.*`,
  `components/settings/tabs/plugins/components/Common.tsx`, `components/settings/tabs/vencord/NotificationSettings.tsx`,
  `utils/apng.ts` and `utils/margins.ts`. From Equicord (commit 96c4bc8, GPL-3.0-or-later, copyright Equicord
  contributors): the `customSounds`, `betterAudioPlayer.desktop`, `moreCommands` and `moyai` plugins,
  `api/AudioPlayer.ts`, and appended to existing files `GUILD_IDS` and `EquicordDevs` (`utils/constants.ts`),
  `ColorUtils` (`webpack/common/utils.ts`) and `SoundpackStore` (`webpack/common/stores.ts`).
- Written for Vantacord, not copied: `plugins/aiAssistant.desktop/`, `plugins/ghostClient.desktop/`, `plugins/supportHelper/`,
  `plugins/reviewDB/server.ts`, `shims/updater.ts`.
- Dependency: `gifenc` 1.0.3 (MIT, by Matt DesLauriers), used by petpet; downloaded with the owner's approval.

### Copied files (Phase 9)

- None new. `plugins/webContextMenus.web/` and `plugins/webKeybinds.web/` were copied from Vencord (commit 7d6d15f)
  in Phase 7 and are built from Phase 9 on. `packages/web/` is written for Vantacord; its settings and QuickCSS
  approach follows Vencord's `browser/VencordNativeStub.ts` without copying code.

`packages/renderer/src/core/patcher/intl.ts` is not copied: it computes Discord's translation-key hashes (xxHash64,
written from the published algorithm) the way Discord's MIT-licensed discord-intl library does.

### Copied files (Nightcord plugins, 2026-12-13)

From Nightcord (https://source.nightcord.st/nightcord/nightcord, commit d3cca3f, `src/nightcordplugins/`),
GPL-3.0-or-later, copyright Vendicated and contributors and Nightcord contributors (as each file's header says), after
the review described under "Nightcord": abreviation, addNickname, antiNickname, antiStereo, audioLimiter, autoAFK, autoUnmute, bulkFriendRemove, cancelFriendRequest, ClearDMs, ClearGroups, closeGroup, copyProfileId, doubleEmoji, fakeDeleteMessage, fastDiscord, fastPing, fixScreenshare, followUser, gifConvertor, hypeSquadChanger, lastSeen, leaveAllServers, lightcord, liveWallpaper, macOsButtons, muteAllServers, noCaps, noDMWhileStreaming, quickDM, quickMessages, realtimeTimestamps, SaveProfile, selfDestruct, serverFolderIcons, showID, smartPingFilters, SmoothType, streamProof, uncompressedImages, voiceChannelSearch, voiceIsolator (in `packages/renderer/src/vencord/plugins/`). Each
file's header names its source path; local changes are marked "Vantacord:". Also copied for them: from Equicord
(commit 96c4bc8) `api/HeaderBar.tsx` and `plugins/_api/headerBar/` (from `src/equicordplugins/_api/headerBar.ts`);
from Vencord (commit 7d6d15f) `utils/modal.tsx` and `components/BaseText.tsx`. `api/nightcordCompat.tsx` follows
Vencord's removed `ButtonCompat` and `TextCompat` (as kept in Nightcord); `api/pluginI18n.ts` is written for Vantacord.

Second pass, same source and terms: antiDMAll, autoJoin, autoReply, bigFileUpload, customStream, encryptedMessage,
EnhancedRandomVoice, exportDM, messageCleaner, passcodeLock, platformSpoofer, previewHTML, savedMessages, SaveThem,
SaveVideos, screenFreeze, SecureBookmarks, snipeAttachments, validSearch. The `native.ts` of SaveVideos, snipeAttachments
and savedMessages are written for Vantacord (see "Nightcord"). From Equicord (commit 96c4bc8): `api/UserArea.tsx` and
`plugins/_api/userArea/` (from `src/equicordplugins/_api/userArea.ts`). Later the same day: customProfile, with
`customProfile/noSync.ts` written for Vantacord. Later: autoQuests, autoClaim, fakeFriends, fakePerm, followMe, PrevNames,
wordBomb (`wordBomb/native.ts` and `wordBomb/settings.ts` written for Vantacord).

### Copied files (Illegalcord plugins, 2026-12-13)

From Illegalcord (https://github.com/ImHisako/Illegalcord, commit 36c7015, `src/illegalcordplugins/`), GPL-3.0,
copyright Vendicated and contributors, Equicord contributors and Illegalcord contributors (as each file's header
says), after the review under "Illegalcord": boosterCount, clanSwitcher, consoleCleaner, disableAnimations,
embeddedURLs, expandedWidgets, fastGifPicker, hisakosOptimizations, openOptimizer, opSec, scamLinkDetector,
screenShareAlert, silentEdit, soundPad, staffDetector, stereoScreenshareAudio, twoFaHider, typingFriends,
voiceServerInfo, webRtcLeakPrevent, zeroWidthSanitizer, and later badgesSelector, larpCord, serverBadges, fakeMuteAndDeafen, serverCloner, discordHardened, Silentcall, dmPurger, NitroSniper (folder names in `packages/renderer/src/vencord/plugins/`; each
header names the source path). `scamLinkDetector/native.ts` is written for Vantacord.

### Copied files (community plugins, 2026-12-19)

At the owner's request ("look for custom plugins people made on github ... check for malware", then "Port all safe
ones"), GitHub repos tagged vencord-plugin, equicord-plugin and vencord-userplugin were searched. Candidates were
shallow-cloned into `../vantacord-refs/community` (never built or run there) and screened: network calls, token use,
code loading (eval, Function, remote scripts), processes, odd bytes and minified lines; the small ones were read in
full, the large ones by every import, Discord action, storage, network and DOM call.

- Ported (folder in `packages/renderer/src/vencord/plugins/`, source repo and commit in each file's header): all
  GPL-3.0 except antiRickroll (MIT, its LICENSE kept as `antiRickroll/LICENSE-MIT`):
    - messageScheduler (ih8js-git/messageScheduler 03f39f0), showMeYourTime (ih8js-git/showMeYourTime 7d5b742): both
      credited Ven or the plugin name; now credited to ih8js-git.
    - showAllBadges (ItzMeShadow999/showAllBadges 080592d): only `index.ts`; its PowerShell installer and console
      script were not copied.
    - junkCleanup (Sqaaakoi/vc-junkCleanup 2a3b173): patches that only hide parts of Discord's UI. Its
      `merchandiseLink`, `socialLinks` and `voiceGradientBackground` settings were removed on 2026-12-29: Discord web
      build 700817 no longer has those things.
    - antiRickroll (schmayterling/vencord-antirickroll 979de99): local lists of hosts and video IDs, no requests.
    - voiceLeveler (naystie/vc-voiceLeveler d17aba2): sets your local volume for others in your call.
    - voiceBuffer (luizbizzio/voicebuffer ac7316a): sets jitter buffer, decode and output delay on your own voice
      connections; no requests.
    - youTubeMusicControls (cxntered/youtubeMusicControls bd7c299): talks only to the YouTube Music desktop app's API
      on 127.0.0.1 (its own access token, not Discord's). Its `native.ts` (CSP) is replaced by a
      `PLUGIN_PAGE_SOURCES` entry for 127.0.0.1 and the two googleusercontent image hosts.
- Changes: imports of Vencord APIs Vantacord lacks point at `@api/nightcordCompat`; `openPluginModal` is a stand-in
  (`components/settings/`) that opens Vantacord's settings at the plugin.
- Excluded: CustomScreenSharePreview (reads the Discord token for its own requests), VillainsRule's pack (a command
  that prints your token), 3xyy's pack (uploads chat exports to an outside host, starts programs), Discord-Activity-
  Tracker (logs other people's status and voice changes: watching people), repos with no license (LastOnlineTracker,
  cleanCord, FakeDeafen, base64 decoder, others), "deep-live-cam" repos tagged as plugins (fake-repo malware bait),
  and plugins Vantacord already has.

### Copied files (Vencord and Equicord plugins, 2026-12-19)

At the owner's request ("we need MORE"), every plugin folder in the reference copies of Vencord (commit 6955774) and
Equicord (commit 978d3316) was compared with Vantacord's; plugins already reviewed above were skipped. The rest were
screened for the Discord token, processes, main-process code, code loading and every host they contact. Both are
GPL-3.0-or-later; each file's header names its source path and commit.

- From Vencord `src/plugins/` (52): alwaysAnimate, alwaysTrust, anonymiseFileNames, autoDndWhilePlaying.discordDesktop, betterGifPicker, betterRoleDot, betterSearch, betterSettings, betterUploadButton, clearURLs, colorSighted, consoleJanitor, copyFileContents, copyUserURLs, customCommands, customIdle, dearrow, f8break, friendInvites, gifPaste, ignoreActivities, imageFilename, ircColors, loadingQuotes, messageClickActions, messageLinkEmbeds, mutedServersActivityBadge, noDevtoolsWarning, noMaskedUrlPaste, noMiddleClickPaste, noMosaic, noOnboardingDelay, noProfileThemes, noServerEmojis, noSystemBadge.discordDesktop, overrideForumDefaults, pauseInvitesForever, plainFolderIcon, quickMention, quickReply, reactErrorDecoder, replaceGoogleSearch, replyTimestamp, roleColorEverywhere, showAllMessageButtons, spotifyShareCommands, stickerPaste, superReactionTweaks, textReplace, usrbg, vcNarrator, viewRaw.
- From Equicord `src/equicordplugins/` (121): advancedPermissions, altKrispSwitch, alwaysExpandProfiles, autoJumpToMessage, bannersEverywhere, baseDecoder, betterActivities, betterBackreading, betterBanReasons, betterBlockedUsers, betterCommands, betterInvites, betterMutualServers, betterPlusReacts, betterPollDetails, betterTimeMention, blockKrisp, bypassPinPrompt, bypassStatus, channelBadges, cleanChannelName, cleanerChannelGroups, clientSideBlock, clipsEnhancements.discordDesktop, collapsibleUi, contentWarning, copyProfileColors, copyStatusUrls, copyUserMention, customStatusTimeouts, customUserColors, declutter, disableCameras, draftNavigator, dragFavoriteEmotes, duplicateCategory, equissant, exportMessages, fixFileExtensions, flattenCopyServerInfo, folderNotificationSettings, frequentQuickSwitcher, friendCodes, friendTags, fullVcPfp, ghosted, hideChatButtons, hideMessages, hideServers, homeTyping, husk, idleAutoRestart, inRole, ingtoninator, instantScreenshare, inviteDefaults, jumpTo, keyboardSounds, keywordNotify, lastActive, limitlessScreenshare, markdownTables, mediaPlaybackSpeed, messageBurst, messageFetchTimer, messageLinkTooltip, messageNotifier, messagePeek, micLoopbackTester, middleClickTweaks, moreUserTags, neverPausePreviews, noNitroUpsell, noPushToTalk, noRPC.discordDesktop, noRoleHeaders, notificationTitle.discordDesktop, partyMode, pinIcon, pingNotifications, reactionTimestamps, recentDMSwitcher, remix, repeatMessages, replyPingControl, richMagnetLinks, rpcEditor, searchFix, sedEnhanced, serverSearch, showMessageEmbeds, showResourceChannels, showRolesInChat, showSongName, sidebarChat, silenceUsers, snowfall, splitLargeMessages, statusPresets, statusWhileActive.desktop, steamStatusSync, stopAutoUnread, streamingCodecDisabler, talkInReverse, title, toastNotifications, toggleVideoBind, toneIndicators, unitConverter, universalMention, unreadBadgeCount, urlHighlighter, vcPanelSettings, voiceButtons, voiceChatUtils, voiceMessagesInBackground, voiceRejoin, voiceStats, whitelistedEmojis, wigglyText, writeUpperCase.
- Equicord's SurfaceClasses API (`api/SurfaceClasses.ts`, `plugins/_api/surfaceClasses/`), `components/ServerListItem`
  and `utils/native.ts` were copied; Vantacord's server-list API and its patch were replaced by Equicord's (adds the
  "Below" position). Icons, `useFixedTimer`, `pluralize`, `useDrag`/`useDrop`, `VoiceActions`, `GuildActions`,
  `ApplicationStreamingSettingsStore`, `loadUserSettingsModal`, 68 `EquicordDevs` entries and three `ChannelMessages`
  type members were added to the existing copies from the same commits. `@equicordplugins` resolves to the plugins
  folder.
- Hosts (plugin cards and page sources): ClearURLs and ReactErrorDecoder fetch from raw.githubusercontent.com,
  Dearrow sends each YouTube embed's video ID to sponsor.ajay.app, USRBG fetches usrbg.is-hardly.online. The other
  ported plugins contact no outside host; Husk, DuplicateCategory, VoiceChatUtils and ShowMessageEmbeds call Discord's
  API only for the action the user clicks.
- Excluded: tokens or processes (SongSpotlight reads the token; OpenInMpv, UserpluginInstaller start programs);
  aimed at other people (AtSomeone pings random members, IRememberYou saves everyone you talk to, VoiceJoinMessages
  reports friends' voice joins); Vencord- or Equibop-only (VencordToolbox, StartupTimings, ConsoleShortcuts,
  NewPluginsManager, Equibop plugins, the `.web`/`.browser` web plugins); duplicates of plugins here (FollowVoiceUser,
  RandomVoice, PendingFriendRequest, ScheduledMessages); needing a new dependency or Equicord's core (AutoZipper,
  ChannelTabs, BetterForwards, DiscordDevBanner); not yet reviewed (plugins that contact other hosts or have
  main-process code, such as FileUpload, Questify, MusicRichPresence, XSOverlay, Translate+, GlobalBadges).
- Local fixes found by the longer test: AutoJoin (Nightcord) started its timer before its first check, so a failed
  start left it running; LiveWallpaper (Nightcord) had no error handling on its first paint; AudioLimiter (Nightcord)
  enabled itself from a timer that stop() did not cancel; HideServers added its indicator before loading its store.

### Copied files (reviewed service and account plugins, 2026-12-29)

At the owner's request ("Review the rest"), the plugins the section above left as "not yet reviewed" were read for
their network, main-process and account actions. Same sources and commits as above.

- From Vencord `src/plugins/` (2): musicRichPresence, xsOverlay.
- From Equicord `src/equicordplugins/` (38): animalese, betterImageEditor, blockKeywords, commandPalette, cursorBuddy,
  customFolderIcons, customTimestamps, downloadAllAttachments, dragify, equiTweaks, exitSounds, fastDeleteChannels,
  favoriteAnything, findReply, fontLoader, friendshipRanks, gifMaker, githubRepos, googleThat, guildPickerDumper,
  messageColors, messageTranslate, orbolayBridge, polishWording, profileSets, quoter, saveFavoriteGIFs, sekaiStickers,
  showBadgesInChat, songLink.desktop, stickerBlocker, tidalEmbeds, timezones, translatePlus, triviaAI, userpfp,
  waitForSlot, zipPreview. Helpers copied with them: `utils/TTLMap.ts`, `utils/promptToRestart.tsx`,
  `components/Heart.tsx`, six icons and 23 `EquicordDevs` entries.
- New dependencies, both MIT and pinned: `fflate` (zip files) and `gifuct-js` (reading GIFs).
- `PLUGIN_PAGE_SOURCES` can now also allow frames, sound, stylesheets and fonts. A server set in a plugin's settings is
  allowed at the next page load if it is https, so Equicord's "Allow Host" question has nothing to ask
  (`utils/csp.ts` is a stand-in). A plain-http server, such as a local AI for TriviaAI, stays blocked.
- What the user should know: FastDeleteChannels deletes a channel on one click, without asking, while its keys are held.
  Dragify creates an invite when you drop a server or voice channel into a chat. MessageTranslate and TranslatePlus send
  message text to Google. TriviaAI sends the chosen messages to the server in its settings, with the user's own key.
  Timezones signs in to timezone.creations.works only when the user sets a time zone there.
- Changes from upstream: EquiTweaks no longer moves (and deletes) the settings of plugins that are separate here;
  MusicRichPresence lost its last.fm scraper, which posed as a browser to pass last.fm's bot protection, and its advice
  to take other apps' API keys, so last.fm needs an own key and ListenBrainz none; TranslatePlus does not send text to
  aiapi.serversmp.xyz unless "toki" is turned on; ShowBadgesInChat does not download other mods' donor lists;
  FriendshipRanks removes its badges when stopped; XSOverlay starts when the overlay is not running yet and connects
  when it has something to send; ProfileSets shows its page in the plugin's settings; CommandPalette switches plugins
  through Vantacord's plugin manager. RelationshipNotifier (ported earlier) now cancels its timer when stopped.
- Excluded, runs code downloaded from a CDN: InvisibleChat, VoiceMessageTranscriber, MoreStickers, ClipUpload.
- Excluded, account or privacy: LoginWithQR (signs another device in to the account, the usual QR scam), Streaks (tells
  streaks.equicord.org who you message each day), VoiceChannelLog (logs other people's voice activity), HopOn (anyone's
  message can open a program), RichPresence (built-in last.fm key; puts the Plex token in image links sent to Discord).
- Excluded, already covered: Questify (AutoQuests), FileUpload (BigFileUpload), KeyboardNavigation (CommandPalette).
- Excluded, cannot work here: QuickThemeSwitcher (needs Vencord's themes folder), GlobalBadges (needs per-user dynamic
  badges, which Vantacord's badge API does not have).
- The weekly "Patch check" workflow failed because it never built `@vantacord/shared`; it now builds first.

## Automatic updates

- **Runs inside Discord, not in the background.** No service, scheduled task or helper program: rule 2 forbids starting
  processes from there, which is also why the injector app is not updated this way.
- **Staged, then swapped at the next start.** The page re-reads `renderer.js` from the runtime folder on every reload, so
  replacing files under a running Discord would mix two versions. The old runtime waits in `<data>/update/previous`
  until the new one has kept a window open for 20 seconds.
- **Going back uses the crash-loop guard:** three starts in a row that never loaded, or a patcher that throws. A version
  that was taken back is never installed automatically again; the next release is. A version that starts but has broken
  plugins is not detected.
- **Custom builds are left alone** (development, plugins left out, user plugins): a release would drop the owner's
  choices. They get a message instead. `pnpm release` refuses to run with plugins in `userplugins/` for the same reason.
- The verification code is the injector's own (`verify.ts`, `update.ts`), bundled into the patcher.

## Profiles and moving from other mods

- **Profiles live in core settings** (`profiles`, `activeProfile`, `profileReturn`), so they sync like every other
  setting. A profile stores on/off choices for optional plugins only; required plugins and plugins installed after
  it was saved are left as they are when switching.
- **Server rules switch live plugins only.** Plugins with source patches change Discord's code when it loads, so
  switching them waits for a reload; doing that on every server change would be unusable. Automatic switches skip
  them, and the Profiles tab says so. The state before a rule took effect is saved in `profileReturn`, so leaving
  the rule's servers (or starting Discord somewhere else) goes back to it. A switch by hand clears it.
- **Turning off goes dependents-first**, retrying while that unblocks more; a plugin something still needs is
  reported, not forced.
- **Import reads one file the user picks** (security rule 1: Vantacord never looks in another app's folders). From a
  Vencord/Equicord export it reads `settings.plugins` and `quickCss` only; `dataStore`, where Vencord keeps its
  cloud-sync secret, is never read. A plugin setting is imported only when it decodes against Vantacord's own
  option definition, so options Vantacord does not show (Vencord's hidden and CUSTOM ones) and wrong types are
  dropped. BetterDiscord plugin names are matched ignoring case, spaces and dashes; BetterDiscord plugins
  themselves are JavaScript and are never imported. CSS is appended to QuickCSS under a comment, never replacing
  it; when the result would pass the 1 MiB limit nothing is imported at all.
