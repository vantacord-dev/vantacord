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
| 2     | Desktop injector            | Not started |             |
| 3     | Main-process integration    | Not started |             |
| 4     | Renderer core               | Not started |             |
| 5     | Settings UI                 | Not started |             |
| 6     | Initial Tier 2 plugins      | Not started |             |
| 7     | Remaining Tier 2 and Tier 3 | Not started |             |
| 8     | Advanced features (Tier 4)  | Not started |             |
| 9     | Web build                   | Not started |             |
| 10    | Production readiness        | Not started |             |

## Resume point

Phase 1 is complete. Next: **Phase 2 — Desktop injector**, starting with `packages/injector/src/detect.ts`.

## Unfinished work

Items that belong to the current or a finished phase and are not done. Later-phase work is tracked in the tables below.

- None for Phase 1.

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
