# Progress

The single source of truth for what exists and how far it has been checked. Update it in the same commit as the work.

## Status levels

Each level means the check was actually performed, not that it should pass.

| Level              | Meaning                                                                  |
| ------------------ | ------------------------------------------------------------------------ |
| Researched         | Reference implementations (Vencord, Equicord) studied; behavior noted.   |
| Implemented        | Code written.                                                            |
| Built              | Compiles and bundles with `pnpm build`.                                  |
| Unit tested        | Vitest tests for it exist and pass.                                      |
| Integration tested | Tested together with the real runtime pieces it depends on (no Discord). |
| Verified           | Run and observed working inside Discord PTB, with the date and version.  |

`✓` done, `✗` attempted and failed, `–` not started, `n/a` does not apply.

## Phases

| Phase | Scope                       | Status   | Commit      |
| ----- | --------------------------- | -------- | ----------- |
| 1     | Monorepo foundation         | Complete | see git log |
| 2     | Desktop injector            | Complete | see git log |
| 3     | Main-process integration    | Complete | see git log |
| 4     | Renderer core               | Complete | see git log |
| 5     | Settings UI                 | Complete | see git log |
| 6     | Initial Tier 2 plugins      | Complete | see git log |
| 7     | Remaining Tier 2 and Tier 3 | Complete | see git log |
| 8     | Advanced features (Tier 4)  | Complete | see git log |
| 9     | Web build                   | Complete | see git log |
| 10    | Production readiness        | Complete | see git log |

## Resume point

Release candidate 0.1.0 (2026-12-17). Vantacord runs daily in Discord Stable 1.0.9274 (128 plugins started), and
every plugin patch applies there: the in-Discord patch report and `pnpm check-patches` (web build 696846) both find
nothing missing or broken. The signing key exists, and the owner decided to keep the risky plugins in the public build, off by default
(2026-12-17). Before release: the GitHub repository. Plugin features are checked one by one with docs/TESTING.md.

## Release preparation (2026-12-14 to 2026-12-17)

- **Windows setup.** `pnpm release` also writes `vantacord-<version>-injector-setup.exe`, compiled with the C#
  compiler that ships with Windows. Tested 2026-12-17: it installs the injector per user, adds a Start menu shortcut
  and an Apps & features entry, and opens the injector.
- **Discord updates.** The loader copies itself into a newer `app-<version>` folder when Discord quits (unit tested
  with a simulated update; not yet seen on a real Discord update).
- **Packaged apps.** Started from inside a Microsoft Store (MSIX) app, Windows redirects the injector's new files
  under `%APPDATA%` into that app's private storage, where Discord cannot see them ("Runtime not found … ENOENT" in
  loader.log). This was the cause of Vantacord not starting on 2026-12-16. The injector now refuses to deploy there.
- **Patch report in Stable (2026-12-17).** Of 444 patches, 30 found nothing, did nothing or broke their module. Fixed:
  LastSeen, ShowID, FakeMuteAndDeafen, TypingFriends, Lightcord (broke the guild list module), AntiStereo,
  AudioLimiter, FastGifPicker, FastDiscord, LarpCord, CustomProfile, ValidSearch. Patches that could never match
  Discord's minified code were removed. The rerun: 427 of 427 apply. `pnpm check-patches` then found FastDiscord's
  sticker patch (setting off, so not in the in-Discord report), also removed.
- **Start-up hang of 738bd47/cd0c9d1** (see the audit notes below): not seen in Stable since the MSIX fix; Vantacord
  starts fully on every restart.
- **Tests and CI.** Tests for DiscordHardened's policies and log redaction and for SilentGroupCall; GitHub Actions
  runs `pnpm validate` on Windows and Linux, and `pnpm check-patches` weekly. Not run yet: the repository is not on
  GitHub.
- **Uninstall (2026-12-17).** Apps & features removes the injector app, its shortcut and entry and leaves Vantacord
  in Discord (the first version left five files the closing app still held; it now waits for it). The injector's
  uninstall restores Discord's original files and Discord starts without Vantacord; installing again keeps settings.
- **Still unverified:** most plugin features in use; the FakePerm "reading 'FakePerm'" crash seen once on 2026-12-14.

## Verification in Discord (PTB 1.0.1239, Electron 44, 2026-12-12)

PTB's broken install was repaired by moving `app-1.0.1239` aside so its updater reinstalled it (the old folder is
kept as `app-1.0.1239.broken`). Vantacord was installed from a source checkout and run with a throwaway account.

Verified working:

- Install into PTB; the patcher, preload and renderer all start; the crash-loop guard resets after a healthy start.
- Discord's webpack is found (5,272 preloaded modules), React 19.2.3 and the Flux dispatcher are found.
- Discord finishes connecting (READY) with 5 default plugins, and with 75 plugins enabled (all but the seven that
  contact other servers, GhostClient and CustomRPC).
- The floating toolbar; Vantacord's section in Discord's settings (Vantacord, Plugins, QuickCSS); the Plugins page.
- Visible plugin effects: ServerListIndicators (online count), ImplicitRelationships (Friends tab),
  GameActivityToggle (button by the microphone), NoPendingCount.

Found and fixed during the run (each with a test):

- **Discord's webpack was never adopted.** Telling Discord's runtime from libdiscore's by chunk file names failed:
  in the desktop client Discord sets its chunk-name function after the bundle path. Now told apart by the script the
  setup runs from. A report of the runtimes seen is logged if webpack is not found within 10 seconds.
- **Discord could not finish connecting.** NoticesAPI's patch calls `Vencord.Api.Notices`, which the compatibility
  layer did not provide; the throw inside READY handling made Discord reconnect forever. A test now checks that every
  `Vencord.Api.<name>` used by copied code is provided.
- **Opening Discord's settings crashed** (React error #130): Vantacord's sidebar items had no `icon`.
- **CustomSounds could not start:** Equicord's AudioPlayerAPI was missing; ported, with Vencord's `group` patches
  (all replacements or none) now supported. Its default-sounds lookup threw inside Discord's sound player at start-up
  and blanked the window; the lookup is now defensive.
- **A patched module that throws is re-run unpatched on a fresh exports object**, since the failed run may already
  have defined exports that cannot be redefined.
- **A patch that replaces in several places** now keeps the places that compile when one place breaks the module.
- The Vencord theme-store hook (Vencord theme links, not part of Vantacord) was removed; popout windows no longer
  report a missing webpack; the 30-second patch report no longer claims Discord changed for code not loaded yet.

**Browser extension (same day).** The Chrome build, loaded with `--load-extension` into Edge 159 with a fresh
throwaway profile, starts on discord.com: Discord loads and works, and Vantacord's toolbar appears, which needs
Discord's webpack to have been found. Not checked: the settings screens and plugin effects on the web (browsers are
view-only to the assistant's tools, so nothing could be clicked), and Firefox.

**Stable (same day).** At the owner's request Stable (1.0.9273) moved from Vencord to Vantacord. The 50 plugins
enabled in Vencord that Vantacord has were turned on with their Vencord options; the other 50 enabled in Vencord are
not ported yet (Vencord's data folder is kept, so they can be imported later). Vencord was removed by restoring
Discord's `_app.asar` (Vencord's loader is kept outside the repository), then Vantacord installed. Stable starts with
50 plugins, connects normally, and the patch report passes there too (same single skip).

**Patch report (same day).** With all of Discord's code loaded (7,081 chunks, 22,601 modules), every one of the
245 patches of all 84 plugins finds its code and changes it to code that still compiles. One place is skipped:
ContextMenuAPI cannot add the menu's arguments to Favorites' channel context menu (`favorites-channel-list-context`,
module 232210), whose code is in a class field where `arguments` is a syntax error. Plugins still add their items to
that menu, without arguments. The report checks that patches apply, not that each feature then behaves right.

**More Vencord plugins (2026-12-13).** 43 of the plugins the owner had enabled in Vencord were copied from Vencord
(7d6d15f), with notices kept, into `packages/renderer/src/vencord/plugins`, and turned on in Stable with their Vencord
options; the catalog now has 127 plugins. NoTrack, FixDiscordCss and ConcatenatedComponentExtractor are required, as in
Vencord. Changes from upstream:

- GifProviderSwitcher: no API keys are built in. Tenor and Giphy are used only with the owner's own key in the plugin's
  settings; without one, Discord's own GIF search is used. It may contact `api.tenor.com` and `api.giphy.com`, and
  ReverseImageSearch `icons.duckduckgo.com` (the engine icons); both are listed in `PLUGIN_HOSTS`.
- DirectFileDownload's main-process helper is allowed in the helper list; it only fetches Discord CDN URLs over HTTPS.
- Vencord plugins with the default `startAt` now start once Discord has connected (`CONNECTION_OPEN`), as in Vencord;
  BetterSessions failed before, reading the current user too early. Starting happens in the background, so the login
  screen and other plugins are not held up; a stop before then cancels it (`test/vencordStart.test.ts`).

In Stable all 92 enabled plugins start and Discord connects; the patch report passes 352 patches with the same single
skip.

**The rest of them (same day).** The plugins left out above are now ported, without loading code at run time:

- oneko: oneko.js (MIT, notice kept) and its sprite are bundled; the script is a function instead of fetched and
  evaluated.
- ShikiCodeblocks: the highlighter's worker (`@vap/shiki-worker`) and oniguruma's wasm (`@vap/shiki`) are npm packages
  (MIT) bundled into the renderer; the worker gets them, and every theme and grammar, as data, never a URL. Themes and
  grammars (JSON) come through a main-process helper that fetches JSON only from `cdn.jsdelivr.net` and
  `raw.githubusercontent.com`; a custom theme must be hosted there. The language icons stay off: their stylesheet and
  font are on cdn.jsdelivr.net, which Discord's CSP blocks for styles and fonts.
- BetterYouTubeEmbeds (which replaced FixYoutubeEmbeds and YoutubeAdblock) and FixSpotifyEmbeds: their main-process
  halves are Vantacord code, `packages/patcher/src/embedFrames.ts`, not plugin code. It runs Vencord's two bundled
  YouTube scripts in YouTube embed frames and sets the volume in Spotify embed frames in Discord's pages, only while the
  plugin is on. For "restore blocked videos" it adds `https://www.youtube-nocookie.com/embed/` to `frame-src` in
  Discord's CSP (see ASSUMPTIONS.md).
- GifProviderSwitcher's Tenor and Giphy requests now go through a main-process helper (GET to their v1 APIs only), as
  Discord's CSP blocks them in the page. ReverseImageSearch shows no engine icons (icons.duckduckgo.com is blocked for
  images); the searches work.
- VencordToolbox is not ported: Vantacord's toolbar does the same.
- A Vencord plugin whose delayed start throws is now shown as failed in the plugin list, not only logged.

In Stable 96 plugins start, Discord connects, and the patch report passes 355 patches (same single skip); the log
shows the frame source added. Not checked in use: Shiki highlighting a code block, the cat, embeds playing, GIF search
with a key, and most of the earlier 43 plugins' features.

**SilentDelete (same day).** Written for Vantacord at the owner's request (the plugin of that name exists only in
Nightcord, whose code is not used). On your own messages, a menu item and a hover button edit the message to a
replacement text (default "."), wait (default 500 ms) and delete it, with Discord's own message actions. Loggers that
keep only a deleted message's last version record the replacement; loggers that keep edit history, such as
MessageLogger with "Log edits" on, still have the original. Not yet checked in Discord.

**Nightcord plugins (2026-12-13).** At the owner's request, Nightcord's 157 own plugins were reviewed (ASSUMPTIONS.md,
"Nightcord"): 42 ported, 37 not yet reviewed, the rest excluded or already here. Two token fallbacks were removed.
They run on Vantacord's newer Vencord base through a small compatibility module (older toasts, Button, Text, Forms,
Flex and modals) and Equicord's header-bar button API, now part of the adapter. Translations (fr, es, ru, zh) were not
copied; the plugins show English. Not yet checked in Discord.

**Nightcord, second pass, and Illegalcord (2026-12-13).** The other 37 Nightcord plugins were reviewed: 19 ported, 18
excluded (ASSUMPTIONS.md, "Nightcord"). Three main-process file helpers were rewritten to stay inside their own folders,
previewHTML's sandbox no longer gives a sent file Discord's origin, and exportDM no longer reads the token. Illegalcord's
83 own plugins were reviewed: 21 ported (two token reads removed, two CSP-blocked lookups moved into fixed-host helpers),
3 left for a later pass, the rest excluded or already here (ASSUMPTIONS.md, "Illegalcord"). All start off. Not yet
checked in Discord.

**Audit fixes (2026-12-13).** A bug-hunting pass found and fixed: SnipeAttachments saving outside its folder for a
server or channel named `..`; SaveVideos and SnipeAttachments forgetting picked folders on restart; BetterAudioPlayer
allowing `http:` and redirects; patches with a RegExp `find` being skipped (six plugins); two Discord windows
overwriting each other's settings (saves now reach the other windows, which keep their own unsaved sections); a
wrong claim that user plugins cannot call helpers; CustomProfile's unreachable sharing code. A start that finds
webpack but not React or the Flux dispatcher now looks in webpack's cache after 15 s and logs what is missing.
Builds 738bd47 and later stalled at that point in Discord Stable (6c4802e did not); the same bundle starts fully
against Discord's web code in a local test page, so the cause is in the desktop app's page and still unconfirmed.

Still open from the run:

- Individual features in use (beyond those listed above) are not checked one by one. PlatformIndicators' profile
  badge kind is not supported (logged).
- Discord's own changelog request fails with a CORS error (duplicate header from Discord's CDN, not Vantacord).

## Unfinished work

Items that belong to the current or a finished phase and are not done. Later-phase work is tracked in the tables below.

- Phase 1: none.
- Phase 2:
    - Not verified on macOS or Linux. Discovery paths are written to platform documentation and covered by unit tests
      only.
    - Not tested on a fresh clone: whether `pnpm install` runs electron's install script by itself.
    - Build manager: the UI renders and the IPC is validated, but no build was started from the window (only `pnpm build`
      directly). There is no runtime to deploy until Phase 3.
    - The window was checked by screenshots (`VANTACORD_INJECTOR_CAPTURE`). Install, uninstall and repair were driven
      through the CLI on real PTB, not by clicking in the window; both call the same `InjectorService`.
- Phase 3:
    - **The preload has not run in Discord's main window yet.** The test PTB (1.0.1239) never gets past its splash
      screen: its updater fails on every start (`InconsistentInstallerState`, `hosts_req_modules_installed: false`) and
      its `modules` folder does not exist, so Discord's main window is never created. This happens without Vantacord
      too. Fix: reinstall PTB from discord.com (the owner's action), then rerun the live test. Until then the preload,
      the `VantacordNative` bridge, QuickCSS push and the crash-loop reset are tested only in unit and integration
      tests.
    - Re-patching after a Discord update (`updater.ts`) is tested on fake Squirrel folders only; no PTB update came out
      during the phase.
    - `matches` URL filters for `registerPreloadScript` are not used, since Electron 44 may not support them. The
      preload checks the origin itself instead.
- Phase 4:
    - **Nothing in the renderer has run inside Discord yet** (same PTB blocker as Phase 3). The patches were checked
      against Discord's public web bundle instead (see "Checked against Discord's web bundle" below), and everything is
      tested against a simulated webpack runtime, including the built `renderer.js` end to end. Still unchecked on real
      code: the React, ReactDOM, Flux and ComponentDispatch filters (they match by exports, which needs the code to
      run), and whether the desktop client's bundle matches the web one.
    - Development hot reload: added in Phase 10 as `pnpm dev:deploy` (renderer changes on reload; patcher and preload
      changes still need a restart).
    - User plugins import the API as `@vantacord/renderer` (a build alias). No user plugin exists yet to try it.
- Phase 5:
    - **Not run inside Discord** (same PTB blocker). The UI is tested in a simulated page with a real React, and the
      built `renderer.js` renders its toolbar and settings window through a simulated Discord React DOM.
    - The section in Discord's own settings is **unverified**. The layout node types (SECTION 1, SIDEBAR_ITEM 2,
      PANEL 3, CATEGORY 5, CUSTOM 19) and the section keys were found in Discord's web bundle, but the
      `.buildLayout().map` patch target and the `$Root` builder key (learned from Vencord) are in a chunk Discord
      loads on demand, which was not downloaded. If the patch finds nothing, the toolbar and `openSettings()` still
      reach every page.
    - No entry in the settings cog's context menu: its menu id (`user-settings-cog` in Vencord) is not in the code
      that was checked.
    - The spec lists `components/Toast.tsx`; toasts stay plain DOM (Phase 4 decision), so there is no React toast
      component.
    - The QuickCSS editor is a plain text area (no syntax highlighting or live preview while typing; saving applies).
- Phase 6:
    - Plugins are ported from Vencord/Equicord (owner's decision 14). **None has run inside Discord** (PTB blocker).
    - Checked against Discord's web code: both Unindent patches and the RevealAllSpoilers patch apply and the patched
      modules still parse; every store and module the plugins look up exists. **Not checkable** without the chunks
      Discord loads on demand (not downloaded): the three MessageEventsAPI patches, NoReplyMention, NormalizeMessageLinks,
      RevealAllSpoilers' CSS classes, and the message and expression-picker context menus.
    - SearchReply, EmoteCloner and TeX: see Phase 7.
    - NoReplyMention's lists are single-line text fields (Vantacord has no multi-line setting yet).
- Phase 7:
    - Plugins come in through a Vencord compatibility layer (`packages/renderer/src/vencord/`, see ASSUMPTIONS.md).
      **None has run inside Discord** (PTB blocker).
    - Checked against Discord's web code: 145 of the 214 source patches of all plugins apply and the patched
      modules still parse; the other 69 target chunks Discord loads on demand (not downloaded), so they are **not
      checkable** yet. No patch target that was checkable failed.
    - In a simulated page with every plugin turned on, 62 of 67 start. BetterRoleContext, HideMedia,
      ImplicitRelationships, KeepCurrentChannel and PinDMs fail there only because they use Discord code the page does
      not have (IndexedDB, UserStore, the DeveloperMode setting, Constants); GifCollections is left off in that test
      for the same reason (IndexedDB). This tests loading and start-up, not behavior.
    - **Not ported, no source:** SearchReply, EmoteCloner, TeX, FriendsSince, FollowUser, MuteNewGuild,
      NoFancyStatusDots, NoStreamPreview, NoScreensharePreview, TypingTricks, PronounDB, TimeBarAllActivities and
      FavoriteGifSearch have no Vencord or Equicord version (in the shallow clones; their git history was not
      fetched). They need writing from scratch.
    - WebContextMenus and WebKeybinds are web-build plugins; Phase 9 builds them.
    - Main-process helpers of ported plugins are not wired: Translate's DeepL and Kagi back ends and OpenInApp's
      short-link resolver. Translate's Google back end runs in the page; whether Discord's content security policy
      allows its request is unverified.
    - Badges that are React components or computed per user (`component`, `getBadges`) are not supported by
      Vantacord's badge API yet; PlatformIndicators' profile badge is therefore not shown (its member list and message
      indicators are unaffected).
    - Vencord's settings modal is not ported; ported plugins' settings appear in Vantacord's own settings window.
      Options of type CUSTOM (data) and BIGINT, and hidden options, are not shown there.
    - Phase 8 wired the main-process helpers (see Phase 8); Translate's DeepL and Kagi back ends and OpenInApp's
      short-link resolver now have their helpers, still **not run inside Discord**.
- Phase 8:
    - **Nothing has run inside Discord** (PTB blocker). GhostClient in particular needs two Vantacord-patched channels
      (PTB and Canary) running at once to try for real; it is tested with two simulated instances sharing a folder.
    - AIAssistant has **not made a real request**: no API key was used (owner's rule). Request building, response
      reading, refusals and the key's binding to one server are unit tested; the Anthropic request shape follows the
      Claude API reference (API version `2026-10-21`, model `claude-opus-5-5`, server-side fallbacks on Anthropic's
      own server). Requests run in the main process, so Discord's content security policy does not apply to them.
    - Checked against Discord's web code: 35 of the 56 patches of the Phase 8 ports apply and the patched modules
      still parse (BetterAudioPlayer, CrashHandler, CustomRPC, MoreCommands, NoticesAPI, RelationshipNotifier,
      VoiceMessages all; FakeNitro 19/26; Decor 5/16; ReviewDB 0/3). The 21 others find no module in the downloaded
      web bundle: mostly profile and sticker code that Discord loads on demand. Whether any of them has changed
      upstream is **not checkable** without the desktop client.
    - In a simulated page with every plugin turned on, 75 of 82 start; Decor (Discord's UserStore and state library)
      and ReviewDB (IndexedDB) join the Phase 7 list for the same reason: the page lacks that Discord code.
      CustomSounds logs a "module not found" error there while its sound list loads; inside Discord the module exists.
    - GhostClient's mute, deafen and connection status use Discord modules found by property and store name
      (`toggleSelfMute`, `GatewayConnectionStore`); marked FRAGILE in the code and unverified.
    - GhostClient cannot start an instance that is not running: the injector's Start button does that (security rule
      2). Its "installed" detection covers Windows only; on macOS and Linux it lists instances that have run.
    - MoreKaomoji has no separate source: its kaomoji commands are part of Equicord's MoreCommands, which is ported.
    - PluginInstaller installs into a source checkout's `userplugins/` and needs a build afterwards. The packaged
      injector (Phase 10) has no compiler, so it says that user plugins need a source checkout; bundling esbuild into
      it was not done. Its risk hints are text matches, not a safety check, and the window says so.
    - The injector's Plugins page with the installer was not opened in a window this phase (unit tests and type
      checks only).
- Phase 9:
    - **The extension has not been loaded in a real browser.** It is tested by running the built script in a
      simulated page (happy-dom) with a simulated Discord webpack runtime, and by checking both manifests. Chrome
      111+ and Firefox 128+ are required for `"world": "MAIN"` content scripts; neither was tried.
    - Discord's web content security policy (`connect-src`) allows only Discord's own hosts and a few others, and the
      extension keeps it (see ASSUMPTIONS.md). Plugins that contact other hosts from the page are expected to fail on
      the web: Translate (Google), MoreCommands (cat, dog, Reddit, nekos.best), ReviewDB, Decor, petpet
      (`raw.githubusercontent.com`). Not measured; the errors surface as the plugin's own error messages.
    - Plugins with main-process helpers that stay in the web build (Translate's DeepL and Kagi, OpenInApp's short-link
      resolver, VoiceMessages' file reading) get "needs the Vantacord desktop app" errors for those features.
    - Checked against Discord's web code: WebKeybinds 2/2 patches apply; WebContextMenus 4 of 18 find their code in
      the downloaded bundle (the rest: context-menu and clipboard code not in the snapshot, or changed upstream;
      not distinguished).
    - Not built: store submissions; no userscript (decision 11); Vencord's other web plugins (WebScreenShareFixes,
      NoDeepLinks, arRPC.web, WebPWA) were not requested by the specification. Packed `.zip`/`.xpi` files come from
      `pnpm release` since Phase 10 (unsigned by the stores).
- Phase 10:
    - **Signing key (2026-12-17).** The owner made the key; its public half is in `RELEASE_PUBLIC_KEYS`. No signed
      release has been made yet.
    - **Release packaging tested on Windows x64 only.** The injector zip was unpacked and its window opened from
      the unpacked copy (screenshots of every page). The macOS and Linux paths of `packInjector` have not run.
    - **Installer testing on real PTB (1.0.1239), with the packaged injector's CLI and bundled runtime:** install
      (8 of 8 checks), verify, uninstall, reinstall, update, uninstall; PTB's `app.asar` was byte-identical afterwards
      (`f96aafcc…`). A further run was **suspended by the owner's anti-stealer guard** partway through deploying the
      runtime (before any Discord file was touched; PTB stayed clean). The suspended process was left as it is, and
      its staging folder `%APPDATA%\Vantacord\.dist.29920-*.tmp` is still there. Settings surviving every operation
      is covered by a unit test instead of that run.
    - Compatibility, against Discord's downloaded web bundle: 180 of 271 desktop patches and 185 of 290 web patches
      find and change their module, and no patched module fails to parse. The rest target code Discord loads on
      demand that was not downloaded. Not checkable against the desktop client until PTB runs.
    - The injector's window capture showed a stale frame for the Plugin catalog page; the "In build" toggles are
      covered by a DOM test instead of a screenshot.
    - Not done: Electron fuse hardening (see SECURITY.md), a network update check (no release host), macOS bundle
      renaming, code signing (decision 12).

## Health, safe mode, share codes, backups, update notice (0.1.5)

| Component                               | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                                       |
| --------------------------------------- | ----------- | ----- | ----------- | ------------------ | -------- | ----------------------------------------------------------- |
| Health tab and broken-plugin toast      | ✓           | ✓     | ✓           | –                  | –        | Full check reuses the patch report                          |
| Safe mode (button, held Shift)          | ✓           | ✓     | ✓           | –                  | –        | Shift only while Discord's window has focus                 |
| Share codes                             | ✓           | ✓     | ✓           | –                  | –        | Only switch, number, choice and slider settings, in or out  |
| Settings backups and restore            | ✓           | ✓     | ✓           | ✓ (boot test, IPC) | –        | 10 kept, at most one an hour                                |
| Injector update button (GitHub, signed) | ✓           | ✓     | ✓           | –                  | –        | Self-update through the verified setup on Windows           |
| Repair keeps a newer installed runtime  | ✓           | ✓     | ✓           | –                  | –        | Compares release.json with the injector version             |
| New-version notice (opt-in)             | ✓           | ✓     | ✓           | –                  | –        | Opens the releases page; Discord may not start the injector |

Per-server plugins already existed: a profile tied to servers (Profiles tab). None of the above was run inside Discord.

## Automatic updates (0.1.6)

Built and tested with unit tests, boot tests and the real signed 0.1.5 files. Opt-in; replaces the runtime at the next
start and goes back if it does not load. Not yet run inside Discord: the first real one is 0.1.6 to 0.1.7.

## Phase 10 components

| Component                                   | Implemented | Built | Unit tested | Integration tested    | Verified | Notes                                           |
| ------------------------------------------- | ----------- | ----- | ----------- | --------------------- | -------- | ----------------------------------------------- |
| Plugin selection (`--exclude`, "In build")  | ✓           | ✓     | ✓           | ✓ (real build)        | –        | Dependencies and required plugins kept          |
| `pnpm release` (validate, build, pack)      | ✓           | ✓     | ✓           | ✓ (Windows x64)       | –        | Archives checked with Python's zipfile          |
| Release signing and `keygen`                | ✓           | ✓     | ✓           | –                     | –        | Ed25519; no project key yet                     |
| Install from a downloaded release (CLI, UI) | ✓           | ✓     | ✓           | ✓ (refusal, unsigned) | –        | Signature, hashes, safe unpack, downgrade check |
| ZIP writer and reader                       | ✓           | ✓     | ✓           | ✓                     | –        | No ZIP64; path, link and size limits            |
| Packaged injector (Windows)                 | ✓           | ✓     | n/a         | ✓                     | –        | Window and CLI run from the unpacked zip        |
| `pnpm dev:deploy` hot reload                | ✓           | ✓     | n/a         | ✓ (scratch data dir)  | –        | Redeploys after each rebuild                    |
| Security-rules check in `pnpm validate`     | ✓           | n/a   | n/a         | ✓                     | n/a      | See SECURITY.md                                 |
| Patch prefilter (performance)               | ✓           | ✓     | ✓           | ✓ (web bundle)        | –        | Full pass 560–710 ms → 140–310 ms               |
| `pnpm release version`                      | ✓           | n/a   | ✓           | n/a                   | n/a      | Root, packages and VERSION together             |

## Phase 9 components

| Component                                    | Implemented | Built | Unit tested  | Integration tested | Verified | Notes                                           |
| -------------------------------------------- | ----------- | ----- | ------------ | ------------------ | -------- | ----------------------------------------------- |
| Web bridge (`packages/web/src/shim.ts`)      | ✓           | ✓     | ✓            | ✓                  | –        | localStorage under Vantacord's keys; no helpers |
| Web page script (`dist/web/vantacord.js`)    | ✓           | ✓     | n/a          | ✓ (simulated page) | partly   | Starts on discord.com (Edge 159, 2026-12-12)    |
| Chrome and Firefox MV3 extensions            | ✓           | ✓     | ✓ (manifest) | –                  | Chromium | No permissions, no background script; unpacked  |
| Per-host plugin sets (`.desktop`, `.web`)    | ✓           | ✓     | n/a          | ✓                  | –        | 82 plugins on the web, 83 on desktop            |
| Host in runtime info (desktop-only settings) | ✓           | ✓     | ✓            | n/a                | –        | DevTools switch hidden on the web               |

## Phase 8 components

| Component                                      | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                            |
| ---------------------------------------------- | ----------- | ----- | ----------- | ------------------ | -------- | ------------------------------------------------ |
| Plugin helper channel (`native.ts`)            | ✓           | ✓     | ✓           | n/a                | –        | Enabled plugins only; JSON args; no user plugins |
| AIAssistant key store and requests (main)      | ✓           | ✓     | ✓           | n/a                | –        | safeStorage; key bound to one server             |
| AIAssistant side panel                         | ✓           | ✓     | –           | ✓ (starts)         | –        | Each button names what it sends and where        |
| GhostClient instance files and commands (main) | ✓           | ✓     | ✓           | n/a                | –        | `<data>/state/ghost`, no processes, no network   |
| GhostClient mic ownership                      | ✓           | ✓     | ✓           | –                  | –        | Rule unit tested; Discord actions FRAGILE        |
| GhostClient overlay and settings list          | ✓           | ✓     | –           | ✓ (starts)         | –        |                                                  |
| PluginInstaller (injector)                     | ✓           | ✓     | ✓           | –                  | –        | Review, copy reviewed text, uninstall            |
| SupportHelper commands                         | ✓           | ✓     | –           | ✓ (starts)         | –        | `/vantacord-debug`, `/vantacord-plugins`         |

## Phase 1 components

| Component                        | Implemented | Built | Unit tested | Notes                                                                               |
| -------------------------------- | ----------- | ----- | ----------- | ----------------------------------------------------------------------------------- |
| Workspace (pnpm, tsconfig, lint) | ✓           | ✓     | n/a         | Checked by `pnpm validate`                                                          |
| `@vantacord/shared` constants    | ✓           | ✓     | ✓           |                                                                                     |
| `@vantacord/shared` types/guards | ✓           | ✓     | ✓           |                                                                                     |
| `@vantacord/shared` TypedEmitter | ✓           | ✓     | ✓           | Listener errors isolated                                                            |
| `@vantacord/shared` Logger       | ✓           | ✓     | ✓           | Redacts tokens and API keys                                                         |
| `scripts/build.ts`               | ✓           | n/a   | n/a         | Dev and production builds run; manifest hashes checked by `pnpm validate`           |
| `scripts/dev.ts`                 | ✓           | n/a   | n/a         | Manually tested: an edit rebuilt the bundle and `.d.ts`; restoring it rebuilt again |
| `scripts/validate.ts`            | ✓           | n/a   | n/a         | Runs 15 checks; manually tested that a file without a license header makes it fail  |

## Phase 2 components

Live test on Discord PTB 1.0.1239 (Windows 11, 2026-12-12), through the CLI with a test data folder. Stable was not
touched.

1. Install: backup with SHA-256, `app.asar` renamed to `_app.asar` (hash unchanged), loader written, verify 7/8 (only
   the runtime check fails, as expected before Phase 3).
2. PTB started through the loader. `loader.log`: "Runtime not found … starting Discord without Vantacord". PTB reached
   "App ready" and stayed running.
3. Uninstall: `app.asar` restored with a byte-identical hash. Done twice.
4. Reinstall reused the existing backup instead of duplicating it.
5. A/B check: the `InconsistentInstallerState` updater error also appears on unmodified PTB (see ASSUMPTIONS.md).

| Component                               | Implemented | Built | Unit tested | Integration tested | Verified (PTB 1.0.1239) | Notes                                                           |
| --------------------------------------- | ----------- | ----- | ----------- | ------------------ | ----------------------- | --------------------------------------------------------------- |
| Installation discovery (`detect.ts`)    | ✓           | ✓     | ✓           | n/a                | ✓                       | Found Stable (flagged as Vencord) and PTB; macOS/Linux untested |
| Status evaluation (6 statuses)          | ✓           | ✓     | ✓           | n/a                | ✓                       | clean, installed and unsupported seen on real installs          |
| Archive validation (`asar.ts`)          | ✓           | ✓     | ✓           | n/a                | ✓                       | Hostile headers rejected in tests                               |
| Loader (`loader.ts`)                    | ✓           | ✓     | ✓           | ✓                  | ✓                       | Fallback, hand-over, throw and disable paths run under Node     |
| Backups (`backup.ts`)                   | ✓           | ✓     | ✓           | n/a                | ✓                       | Never overwritten; deduplicated by hash                         |
| Install / update (`install.ts`)         | ✓           | ✓     | ✓           | n/a                | ✓ (install)             | Update tested on fake installs only                             |
| Uninstall (`uninstall.ts`)              | ✓           | ✓     | ✓           | n/a                | ✓                       | Byte-identical restore                                          |
| Repair / verify / restore (`repair.ts`) | ✓           | ✓     | ✓           | n/a                | ✓ (verify)              | Repair and restore on fake installs only                        |
| Rollback (`transaction.ts`)             | ✓           | ✓     | ✓           | n/a                | n/a                     | Failure injected in tests                                       |
| Process control (`process.ts`)          | ✓           | ✓     | ✓ (parsers) | n/a                | ✓                       | Closed and started PTB                                          |
| IPC contract and validators (`api.ts`)  | ✓           | ✓     | ✓           | n/a                | n/a                     |                                                                 |
| Electron window (7 pages)               | ✓           | ✓     | n/a         | ✓                  | n/a                     | All pages screenshot-checked against the real installs          |
| CLI (`cli.ts`)                          | ✓           | ✓     | ✓ (args)    | ✓                  | ✓                       | Used for the live test                                          |
| Build manager (`buildManager.ts`)       | ✓           | ✓     | –           | –                  | n/a                     | See unfinished work                                             |

## Phase 3 components

Live test on Discord PTB 1.0.1239 (Electron 44.12.1, Windows 11, 2026-12-12), installed through the CLI with a test data
folder. Stable was not touched (its `app.asar` timestamp was checked before and after).

1. Install deployed the runtime (`patcher.js`, `preload.js` and source maps); verify passed 8/8.
2. First run: the BrowserWindow-replacement approach failed. On Electron 44, `require.cache["electron"].exports` is
   getter-only. The error was caught, logged, and Discord started normally (the fail-safe worked as designed).
3. Redesigned to Electron's `session.registerPreloadScript` (see ASSUMPTIONS.md). Second run: "Main-process integration
   ready", and the preload registered on both of PTB's sessions with no preload errors. PTB stayed at its splash screen
   (see unfinished work), so the main window never loaded.
4. Uninstall restored `app.asar` byte-for-byte both times.

| Component                                 | Implemented | Built | Unit tested | Integration tested | Verified (PTB 1.0.1239) | Notes                                                                           |
| ----------------------------------------- | ----------- | ----- | ----------- | ------------------ | ----------------------- | ------------------------------------------------------------------------------- |
| Boot and hand-over (`bootstrap.ts`)       | ✓           | ✓     | ✓           | ✓                  | ✓                       | Discord started through Vantacord                                               |
| Runtime compatibility check               | ✓           | ✓     | ✓           | ✓                  | ✓                       | Electron 44 reported as supported                                               |
| Crash-loop guard                          | ✓           | ✓     | ✓           | ✓                  | –                       | Needs a main window to reset                                                    |
| Preload registration (`browserWindow.ts`) | ✓           | ✓     | ✓           | ✓                  | ✓                       | Registered on PTB's real sessions                                               |
| Preload bridge (`window.VantacordNative`) | ✓           | ✓     | –           | –                  | –                       | Needs Electron's renderer; blocked by PTB's splash                              |
| IPC handlers and validation (`ipc.ts`)    | ✓           | ✓     | ✓           | ✓                  | –                       | Registered live; not yet called from a page                                     |
| Settings and QuickCSS storage             | ✓           | ✓     | ✓           | n/a                | –                       | Atomic writes; damaged files moved aside                                        |
| Runtime log (`logs/vantacord.log`)        | ✓           | ✓     | ✓           | ✓                  | ✓                       |                                                                                 |
| DevTools opt-in (`core.enableDevTools`)   | ✓           | ✓     | n/a         | ✓                  | –                       | Off by default                                                                  |
| Re-patch after Discord update             | ✓           | ✓     | ✓           | ✓ (hook installed) | –                       | Fake Squirrel folders only                                                      |
| Loader format 2 (`injector/loader.ts`)    | ✓           | ✓     | ✓           | ✓                  | ✓                       | Never starts Discord twice                                                      |
| Runtime build (`dist/runtime/`)           | ✓           | ✓     | n/a         | ✓                  | ✓                       | `boot.test.ts` runs the built bundle through the real loader in Electron's Node |

## Phase 4 components

### Checked against Discord's web bundle (2026-12-12)

With the owner's permission, `https://discord.com/app` and its 381 entry scripts (19 MB, main bundle
`web.7313b47fcaa51471.js`) were downloaded to a scratch folder outside the repository. A checker parsed them with
acorn (nothing was executed), extracted 12,050 module factories, and applied Vantacord's patches the way the patcher
does:

- ContextMenuAPI `navId:` patch: 32 modules contain the find string, all 32 changed, all still parse.
- ContextMenuAPI menu-component and item-naming patches: both hit the one menu module and still parse; all six item
  types (item, separator, group, checkbox, radio, control) are named.
- BadgeAPI patch: hits Discord's real `getBadges()` (user profile class) and still parses.
- `path:["empty"]` (the Menu component filter) is in the menu component's own code.
- Discord's badge renderer already uses `iconSrc` when a badge has one, so no render patch is needed.
- **Bug found and fixed:** libdiscore's webpack runtime also uses the `/assets/` public path and loads before
  Discord's. The hook would have adopted it and missed every Discord module. It now skips runtimes whose chunk-name
  function returns one fixed file name (as libdiscore's does), with a test.

No live run (see unfinished work). "Integration tested" means `runtime.test.ts`: the built `dist/runtime/renderer.js`
runs in a simulated page with a fake bridge, adopts a simulated webpack runtime, finds React and Flux, starts both
built-in plugins, and its BadgeAPI source patch changes a simulated profile module.

| Component                                    | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                             |
| -------------------------------------------- | ----------- | ----- | ----------- | ------------------ | -------- | ------------------------------------------------- |
| Webpack hook and module finder               | ✓           | ✓     | ✓           | ✓                  | –        | Runtime shape checked on the web bundle; FRAGILE  |
| Common modules (React, Flux, ...)            | ✓           | ✓     | n/a         | ✓                  | –        | Menu filter checked on the web bundle; others not |
| Source patches (find/match/replace, `$self`) | ✓           | ✓     | ✓           | ✓                  | –        | Bad patches skipped one by one                    |
| Runtime patches (`PatchHelper`)              | ✓           | ✓     | ✓           | n/a                | –        | before/instead/after, `$self`/`$args`, named      |
| Settings store (schemas, migrations, saving) | ✓           | ✓     | ✓           | ✓                  | –        | All 8 option types                                |
| Plugin manager                               | ✓           | ✓     | ✓           | ✓                  | –        | Dependencies, isolation, reload                   |
| Toasts                                       | ✓           | ✓     | ✓ (DOM)     | n/a                | –        | Own DOM, `role="status"`                          |
| QuickCSS                                     | ✓           | ✓     | ✓ (DOM)     | n/a                | –        | Constructed stylesheet                            |
| Context-menu API and ContextMenuAPI plugin   | ✓           | ✓     | ✓           | n/a                | –        | Patches apply to the real web bundle              |
| Badge API and BadgeAPI plugin                | ✓           | ✓     | ✓           | ✓                  | –        | Patch applies to the real web bundle              |
| Page compatibility check (`compat.ts`)       | ✓           | ✓     | n/a         | ✓                  | –        | eval, bridge, constructed stylesheets             |
| Renderer build and `plugins.json` catalog    | ✓           | ✓     | n/a         | ✓                  | –        | Injector lists the catalog                        |

## Phase 5 components

| Component                                       | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                            |
| ----------------------------------------------- | ----------- | ----- | ----------- | ------------------ | -------- | ------------------------------------------------ |
| UI layer (own React root, layers)               | ✓           | ✓     | ✓ (DOM)     | ✓                  | –        | Built bundle renders through simulated React DOM |
| Settings window (Plugins, QuickCSS, Vantacord)  | ✓           | ✓     | ✓ (DOM)     | ✓                  | –        | Dialog, Escape, focus return                     |
| Searchable plugin catalog and toggles           | ✓           | ✓     | ✓ (DOM)     | n/a                | –        | Search, filters, reload banner                   |
| Plugin settings panels (all 8 option types)     | ✓           | ✓     | ✓ (DOM)     | n/a                | –        | Validation errors shown per field                |
| QuickCSS editor                                 | ✓           | ✓     | ✓ (DOM)     | n/a                | –        | Saves through the bridge                         |
| Floating toolbar and quick-toggle panel         | ✓           | ✓     | ✓ (DOM)     | ✓                  | –        | Corner and visibility settings                   |
| Section in Discord's settings (Settings plugin) | ✓           | ✓     | ✓           | –                  | –        | Patch target unverified (see unfinished work)    |
| UI primitives (Forms, Button, Switch, ...)      | ✓           | ✓     | ✓ (DOM)     | n/a                | –        | Vantacord's own, Discord's CSS variables         |
| Error boundaries around pages and fields        | ✓           | ✓     | ✓ (DOM)     | n/a                | –        |                                                  |

## Phase 7 components

| Component                              | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                        |
| -------------------------------------- | ----------- | ----- | ----------- | ------------------ | -------- | -------------------------------------------- |
| Vencord plugin adapter (`fromVencord`) | ✓           | ✓     | ✓           | ✓                  | –        | Settings, features, flux `this`, async start |
| Vencord settings proxy and migrations  | ✓           | ✓     | ✓           | n/a                | –        | Defaults on first read, deep saves, onChange |
| Vencord globals and webpack bridge     | ✓           | ✓     | n/a         | ✓                  | –        | Built bundle loads all ports in a page       |
| Plugin host declarations (`hosts`)     | ✓           | ✓     | ✓ (DOM)     | n/a                | –        | Shown on each plugin card                    |
| Build: Vencord aliases, CSS, catalog   | ✓           | ✓     | n/a         | ✓                  | –        | Catalog evaluated in a simulated page        |
| Type check of the copied code          | ✓           | n/a   | n/a         | n/a                | –        | `tsconfig.vencord.json`, run by validate     |

## Tier 1 — Core framework

| Item                   | Researched | Implemented | Built | Unit tested | Integration tested | Verified | Notes                               |
| ---------------------- | ---------- | ----------- | ----- | ----------- | ------------------ | -------- | ----------------------------------- |
| Settings UI            | ✓          | ✓           | ✓     | ✓           | ✓                  | –        | Discord settings section unverified |
| Plugin manager         | ✓          | ✓           | ✓     | ✓           | ✓                  | –        |                                     |
| Per-plugin toggles     | ✓          | ✓           | ✓     | ✓           | ✓                  | –        |                                     |
| QuickCSS               | ✓          | ✓           | ✓     | ✓           | –                  | –        | Editor in the settings window       |
| Module finder          | ✓          | ✓           | ✓     | ✓           | ✓                  | –        |                                     |
| Patcher                | ✓          | ✓           | ✓     | ✓           | ✓                  | –        |                                     |
| Dependency resolver    | ✓          | ✓           | ✓     | ✓           | –                  | –        |                                     |
| Error isolation        | ✓          | ✓           | ✓     | ✓           | ✓                  | –        |                                     |
| Toast system           | ✓          | ✓           | ✓     | ✓           | –                  | –        |                                     |
| Context-menu API       | ✓          | ✓           | ✓     | ✓           | –                  | –        |                                     |
| Profile badge API      | ✓          | ✓           | ✓     | ✓           | ✓                  | –        |                                     |
| Development hot reload | ✓          | –           | –     | –           | –                  | –        | Deferred (see unfinished work)      |

## Tier 2 — Messaging and content

| Plugin                | Researched | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                                                                                           |
| --------------------- | ---------- | ----------- | ----- | ----------- | ------------------ | -------- | --------------------------------------------------------------------------------------------------------------- |
| MessageLogger         | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord port; In memory only, cleared on reload; per-message "Remove message history"; 12 of 20 patches checked |
| PreviewMessage        | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord port; no source patches                                                                                 |
| FullSearchContext     | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord port; patch targets not checkable (1)                                                                   |
| SearchReply           | –          | –           | –     | –           | –                  | –        | No Vencord or Equicord version to port                                                                          |
| CopyEmojiMarkdown     | ✓          | ✓           | ✓     | ✓           | –                  | –        | Vencord port; Context menu not checked                                                                          |
| EmoteCloner           | –          | –           | –     | –           | –                  | –        | No Vencord or Equicord version to port                                                                          |
| UnsuppressEmbeds      | ✓          | ✓           | ✓     | ✓           | –                  | –        | Vencord port; Context menu not checked                                                                          |
| RevealAllSpoilers     | ✓          | ✓           | ✓     | ✓           | –                  | –        | Vencord port; Patch checked; CSS classes not                                                                    |
| NoReplyMention        | ✓          | ✓           | ✓     | ✓           | –                  | –        | Vencord port; Patch target not checked                                                                          |
| NormalizeMessageLinks | ✓          | ✓           | ✓     | ✓           | –                  | –        | Vencord port; Patch target not checked                                                                          |
| SendTimestamps        | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord port; no source patches                                                                                 |
| MessageLatency        | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord port; patch targets not checkable (1)                                                                   |
| Unindent              | ✓          | ✓           | ✓     | ✓           | –                  | –        | Vencord port; Both patches checked; send hook not                                                               |
| TeX                   | –          | –           | –     | –           | –                  | –        | No Vencord or Equicord version to port                                                                          |
| Translate             | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord port; Google only for now: DeepL and Kagi need main-process helpers (not wired); no source patches      |

## Tier 3 — Interface and quality of life

| Plugin                | Researched | Implemented | Built | Unit tested | Integration tested       | Verified | Notes                                                                                                     |
| --------------------- | ---------- | ----------- | ----- | ----------- | ------------------------ | -------- | --------------------------------------------------------------------------------------------------------- |
| BetterFolders         | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 18 patches checked                                                                      |
| ServerListIndicators  | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; no source patches                                                                           |
| MemberCount           | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 3 patches checked                                                                       |
| ShowHiddenChannels    | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; Metadata only; no access granted; 18 of 34 patches checked                                  |
| PermissionsViewer     | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; patch targets not checkable (1)                                                             |
| PermissionFreeWill    | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; Client-side only; patch targets not checkable (3)                                           |
| ServerInfo            | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; no source patches                                                                           |
| SortFriendRequests    | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 2 patches checked                                                                       |
| FriendsSince          | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| ImplicitRelationships | ✓          | ✓           | ✓     | –           | – (needs Discord's code) | –        | Vencord port; all 9 patches checked                                                                       |
| FollowUser            | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| PinDMs                | ✓          | ✓           | ✓     | –           | – (needs Discord's code) | –        | Vencord port; all 12 patches checked                                                                      |
| KeepCurrentChannel    | ✓          | ✓           | ✓     | –           | – (needs Discord's code) | –        | Vencord port; all 1 patches checked                                                                       |
| NewGuildSettings      | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 2 patches checked                                                                       |
| MuteNewGuild          | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| NoPendingCount        | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 4 patches checked                                                                       |
| NoBlockedMessages     | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; 2 of 3 patches checked                                                                      |
| NoTypingAnimation     | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 1 patches checked                                                                       |
| NoFancyStatusDots     | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| NoStreamPreview       | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| NoScreensharePreview  | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| SilentTyping          | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 1 patches checked                                                                       |
| TypingIndicator       | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; patch targets not checkable (2)                                                             |
| TypingTricks          | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| PlatformIndicators    | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; Profile badge not shown (component badge, see ASSUMPTIONS); all 6 patches checked           |
| ShowMeYourName        | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; patch targets not checkable (1)                                                             |
| UserMessagesPronouns  | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; patch targets not checkable (2)                                                             |
| PronounDB             | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| CallTimer             | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; 1 of 3 patches checked                                                                      |
| VolumeBooster         | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; 7 of 9 patches checked                                                                      |
| VoiceDownload         | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 1 patches checked                                                                       |
| StreamerModeOn        | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; Vencord's StreamerModeOnStream; no source patches                                           |
| GameActivityToggle    | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 1 patches checked                                                                       |
| TimeBarAllActivities  | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| SpotifyControls       | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; Contacts api.spotify.com (see ASSUMPTIONS); all 5 patches checked                           |
| ImageZoom             | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; 4 of 7 patches checked                                                                      |
| UnlockedAvatarZoom    | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; patch targets not checkable (1)                                                             |
| ImageLink             | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 1 patches checked                                                                       |
| BetterGifAltText      | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; all 2 patches checked                                                                       |
| FavoriteEmojiFirst    | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; 1 of 2 patches checked                                                                      |
| FavoriteGifSearch     | –          | –           | –     | –           | –                        | –        | No Vencord or Equicord version to port                                                                    |
| GifCollection         | ✓          | ✓           | ✓     | –           | – (needs IndexedDB)      | –        | Equicord port; Equicord's GifCollections; all 5 patches checked                                           |
| HideAttachments       | ✓          | ✓           | ✓     | –           | – (needs Discord's code) | –        | Vencord port; Vencord's HideMedia; patch targets not checkable (2)                                        |
| BlurNSFW              | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; patch targets not checkable (1)                                                             |
| OpenInApp             | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; Short spotify.link redirects need a main-process helper (not wired); 3 of 5 patches checked |
| WebContextMenus       | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; web build only; 4 of 18 patches checked                                                     |
| WebKeybinds           | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; web build only; all 2 patches checked                                                       |
| ClientTheme           | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; no source patches                                                                           |
| ThemeAttributes       | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; 2 of 4 patches checked                                                                      |
| ShowConnections       | ✓          | ✓           | ✓     | –           | ✓                        | –        | Vencord port; patch targets not checkable (2)                                                             |
| ClickableRoles        | ✓          | ✓           | ✓     | –           | ✓                        | –        | Equicord port; patch targets not checkable (2)                                                            |

## Tier 4 — Advanced

Integration tested here means the plugin loads and starts in a simulated page with the built bundle (`✗`: it
cannot start there because the page lacks Discord code it needs).

| Plugin               | Researched | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                                  |
| -------------------- | ---------- | ----------- | ----- | ----------- | ------------------ | -------- | ------------------------------------------------------ |
| GhostClient          | ✓          | ✓           | ✓     | ✓           | –                  | –        | Written for Vantacord; separate official instances     |
| VoiceMessages        | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord; recording read via helper                     |
| CustomSounds         | ✓          | ✓           | ✓     | –           | ✓                  | –        | Equicord                                               |
| PluginInstaller      | ✓          | ✓           | ✓     | ✓           | –                  | –        | In the injector; source shown, trust warning           |
| AIAssistant          | ✓          | ✓           | ✓     | ✓           | ✓                  | –        | Written for Vantacord; Anthropic and OpenAI-compatible |
| FakeNitro            | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord, reduced per ASSUMPTIONS.md; 19/26 patches     |
| Decor                | ✓          | ✓           | ✓     | –           | ✗                  | –        | Vencord; configurable server; 5/16 patches             |
| BetterAudioPlayer    | ✓          | ✓           | ✓     | –           | ✓                  | –        | Equicord                                               |
| CustomRPC            | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord                                                |
| ReviewDB             | ✓          | ✓           | ✓     | –           | ✗                  | –        | Vencord; configurable server; 0/3 patches found        |
| RelationshipNotifier | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord                                                |
| SupportHelper        | ✓          | ✓           | ✓     | –           | ✓                  | –        | Written for Vantacord                                  |
| CrashHandler         | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord; on by default as upstream                     |
| MoreCommands         | ✓          | ✓           | ✓     | –           | ✓                  | –        | Equicord                                               |
| MoreKaomoji          | ✓          | ✓           | ✓     | –           | ✓                  | –        | Part of Equicord's MoreCommands                        |
| Moyai                | ✓          | ✓           | ✓     | –           | ✓                  | –        | Equicord                                               |
| petpet               | ✓          | ✓           | ✓     | –           | ✓                  | –        | Vencord; uses gifenc (MIT)                             |

Totals: 12 core items, 15 Tier 2, 51 Tier 3 and 17 Tier 4 plugins, matching specification section 9.
