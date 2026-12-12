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

| Phase | Scope                       | Status      | Commit      |
| ----- | --------------------------- | ----------- | ----------- |
| 1     | Monorepo foundation         | Complete    | see git log |
| 2     | Desktop injector            | Complete    | see git log |
| 3     | Main-process integration    | Not started |             |
| 4     | Renderer core               | Not started |             |
| 5     | Settings UI                 | Not started |             |
| 6     | Initial Tier 2 plugins      | Not started |             |
| 7     | Remaining Tier 2 and Tier 3 | Not started |             |
| 8     | Advanced features (Tier 4)  | Not started |             |
| 9     | Web build                   | Not started |             |
| 10    | Production readiness        | Not started |             |

## Resume point

Phase 2 is complete. Next: **Phase 3 — Main-process integration** (`packages/patcher`): the runtime that the loader
requires from `<data folder>/dist/patcher.js`, its build target writing `dist/runtime/`, booting the original
`_app.asar`, and re-injection after Discord updates.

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
| `scripts/validate.ts`            | ✓           | n/a   | n/a         | Runs 14 checks; manually tested that a file without a license header makes it fail  |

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

## Tier 1 — Core framework

| Item                   | Researched | Implemented | Built | Unit tested | Integration tested | Verified | Notes |
| ---------------------- | ---------- | ----------- | ----- | ----------- | ------------------ | -------- | ----- |
| Settings UI            | –          | –           | –     | –           | –                  | –        |       |
| Plugin manager         | –          | –           | –     | –           | –                  | –        |       |
| Per-plugin toggles     | –          | –           | –     | –           | –                  | –        |       |
| QuickCSS               | –          | –           | –     | –           | –                  | –        |       |
| Module finder          | –          | –           | –     | –           | –                  | –        |       |
| Patcher                | –          | –           | –     | –           | –                  | –        |       |
| Dependency resolver    | –          | –           | –     | –           | –                  | –        |       |
| Error isolation        | –          | –           | –     | –           | –                  | –        |       |
| Toast system           | –          | –           | –     | –           | –                  | –        |       |
| Context-menu API       | –          | –           | –     | –           | –                  | –        |       |
| Profile badge API      | –          | –           | –     | –           | –                  | –        |       |
| Development hot reload | –          | –           | –     | –           | –                  | –        |       |

## Tier 2 — Messaging and content

| Plugin                | Researched | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                            |
| --------------------- | ---------- | ----------- | ----- | ----------- | ------------------ | -------- | ------------------------------------------------ |
| MessageLogger         | –          | –           | –     | –           | –                  | –        | Local only; retention and clear-history required |
| PreviewMessage        | –          | –           | –     | –           | –                  | –        |                                                  |
| FullSearchContext     | –          | –           | –     | –           | –                  | –        |                                                  |
| SearchReply           | –          | –           | –     | –           | –                  | –        |                                                  |
| CopyEmojiMarkdown     | –          | –           | –     | –           | –                  | –        |                                                  |
| EmoteCloner           | –          | –           | –     | –           | –                  | –        |                                                  |
| UnsuppressEmbeds      | –          | –           | –     | –           | –                  | –        |                                                  |
| RevealAllSpoilers     | –          | –           | –     | –           | –                  | –        |                                                  |
| NoReplyMention        | –          | –           | –     | –           | –                  | –        |                                                  |
| NormalizeMessageLinks | –          | –           | –     | –           | –                  | –        |                                                  |
| SendTimestamps        | –          | –           | –     | –           | –                  | –        |                                                  |
| MessageLatency        | –          | –           | –     | –           | –                  | –        |                                                  |
| Unindent              | –          | –           | –     | –           | –                  | –        |                                                  |
| TeX                   | –          | –           | –     | –           | –                  | –        |                                                  |
| Translate             | –          | –           | –     | –           | –                  | –        | Google (unofficial) and DeepL                    |

## Tier 3 — Interface and quality of life

| Plugin                | Researched | Implemented | Built | Unit tested | Integration tested | Verified | Notes                            |
| --------------------- | ---------- | ----------- | ----- | ----------- | ------------------ | -------- | -------------------------------- |
| BetterFolders         | –          | –           | –     | –           | –                  | –        |                                  |
| ServerListIndicators  | –          | –           | –     | –           | –                  | –        |                                  |
| MemberCount           | –          | –           | –     | –           | –                  | –        |                                  |
| ShowHiddenChannels    | –          | –           | –     | –           | –                  | –        | Metadata only; no access granted |
| PermissionsViewer     | –          | –           | –     | –           | –                  | –        |                                  |
| PermissionFreeWill    | –          | –           | –     | –           | –                  | –        | Client-side only                 |
| ServerInfo            | –          | –           | –     | –           | –                  | –        |                                  |
| SortFriendRequests    | –          | –           | –     | –           | –                  | –        |                                  |
| FriendsSince          | –          | –           | –     | –           | –                  | –        |                                  |
| ImplicitRelationships | –          | –           | –     | –           | –                  | –        |                                  |
| FollowUser            | –          | –           | –     | –           | –                  | –        |                                  |
| PinDMs                | –          | –           | –     | –           | –                  | –        |                                  |
| KeepCurrentChannel    | –          | –           | –     | –           | –                  | –        |                                  |
| NewGuildSettings      | –          | –           | –     | –           | –                  | –        |                                  |
| MuteNewGuild          | –          | –           | –     | –           | –                  | –        |                                  |
| NoPendingCount        | –          | –           | –     | –           | –                  | –        |                                  |
| NoBlockedMessages     | –          | –           | –     | –           | –                  | –        |                                  |
| NoTypingAnimation     | –          | –           | –     | –           | –                  | –        |                                  |
| NoFancyStatusDots     | –          | –           | –     | –           | –                  | –        |                                  |
| NoStreamPreview       | –          | –           | –     | –           | –                  | –        |                                  |
| NoScreensharePreview  | –          | –           | –     | –           | –                  | –        |                                  |
| SilentTyping          | –          | –           | –     | –           | –                  | –        |                                  |
| TypingIndicator       | –          | –           | –     | –           | –                  | –        |                                  |
| TypingTricks          | –          | –           | –     | –           | –                  | –        |                                  |
| PlatformIndicators    | –          | –           | –     | –           | –                  | –        |                                  |
| ShowMeYourName        | –          | –           | –     | –           | –                  | –        |                                  |
| UserMessagesPronouns  | –          | –           | –     | –           | –                  | –        |                                  |
| PronounDB             | –          | –           | –     | –           | –                  | –        |                                  |
| CallTimer             | –          | –           | –     | –           | –                  | –        |                                  |
| VolumeBooster         | –          | –           | –     | –           | –                  | –        |                                  |
| VoiceDownload         | –          | –           | –     | –           | –                  | –        |                                  |
| StreamerModeOn        | –          | –           | –     | –           | –                  | –        |                                  |
| GameActivityToggle    | –          | –           | –     | –           | –                  | –        |                                  |
| TimeBarAllActivities  | –          | –           | –     | –           | –                  | –        |                                  |
| SpotifyControls       | –          | –           | –     | –           | –                  | –        |                                  |
| ImageZoom             | –          | –           | –     | –           | –                  | –        |                                  |
| UnlockedAvatarZoom    | –          | –           | –     | –           | –                  | –        |                                  |
| ImageLink             | –          | –           | –     | –           | –                  | –        |                                  |
| BetterGifAltText      | –          | –           | –     | –           | –                  | –        |                                  |
| FavoriteEmojiFirst    | –          | –           | –     | –           | –                  | –        |                                  |
| FavoriteGifSearch     | –          | –           | –     | –           | –                  | –        |                                  |
| GifCollection         | –          | –           | –     | –           | –                  | –        |                                  |
| HideAttachments       | –          | –           | –     | –           | –                  | –        |                                  |
| BlurNSFW              | –          | –           | –     | –           | –                  | –        |                                  |
| OpenInApp             | –          | –           | –     | –           | –                  | –        |                                  |
| WebContextMenus       | –          | –           | –     | –           | –                  | –        |                                  |
| WebKeybinds           | –          | –           | –     | –           | –                  | –        |                                  |
| ClientTheme           | –          | –           | –     | –           | –                  | –        |                                  |
| ThemeAttributes       | –          | –           | –     | –           | –                  | –        |                                  |
| ShowConnections       | –          | –           | –     | –           | –                  | –        |                                  |
| ClickableRoles        | –          | –           | –     | –           | –                  | –        |                                  |

## Tier 4 — Advanced

| Plugin               | Researched | Implemented | Built | Unit tested | Integration tested | Verified | Notes                                  |
| -------------------- | ---------- | ----------- | ----- | ----------- | ------------------ | -------- | -------------------------------------- |
| GhostClient          | –          | –           | –     | –           | –                  | –        | Separate official instances; no tokens |
| VoiceMessages        | –          | –           | –     | –           | –                  | –        |                                        |
| CustomSounds         | –          | –           | –     | –           | –                  | –        |                                        |
| PluginInstaller      | –          | –           | –     | –           | –                  | –        | Source shown, trust warning            |
| AIAssistant          | –          | –           | –     | –           | –                  | –        | OpenAI-compatible and Anthropic        |
| FakeNitro            | –          | –           | –     | –           | –                  | –        | Scope per ASSUMPTIONS.md               |
| Decor                | –          | –           | –     | –           | –                  | –        | Configurable server                    |
| BetterAudioPlayer    | –          | –           | –     | –           | –                  | –        |                                        |
| CustomRPC            | –          | –           | –     | –           | –                  | –        |                                        |
| ReviewDB             | –          | –           | –     | –           | –                  | –        | Configurable server                    |
| RelationshipNotifier | –          | –           | –     | –           | –                  | –        |                                        |
| SupportHelper        | –          | –           | –     | –           | –                  | –        |                                        |
| CrashHandler         | –          | –           | –     | –           | –                  | –        |                                        |
| MoreCommands         | –          | –           | –     | –           | –                  | –        |                                        |
| MoreKaomoji          | –          | –           | –     | –           | –                  | –        |                                        |
| Moyai                | –          | –           | –     | –           | –                  | –        |                                        |
| petpet               | –          | –           | –     | –           | –                  | –        |                                        |

Totals: 12 core items, 15 Tier 2, 51 Tier 3 and 17 Tier 4 plugins, matching specification section 9.
