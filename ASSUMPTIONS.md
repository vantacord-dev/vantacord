# Assumptions and decisions

This file records every engineering decision, every deviation from the specification and the reason for it. Entries
are never deleted; superseded entries are marked as such.

## Decisions made by the project owner (2026-12-12)

| #   | Topic             | Decision                                                                                                                                                                                                  |
| --- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | License           | GPL-3.0-or-later. Code from other projects is reused only when its license permits it, with its copyright notice and attribution kept, and listed under "Third-party code" below.                         |
| 2   | Reference code    | Vencord and Equicord are cloned for research into `../vantacord-refs/` (outside this repository, never committed). Nightcord: see "Nightcord" below.                                                      |
| 3   | Test target       | Discord PTB. Discord Stable is never patched (it currently runs Vencord).                                                                                                                                 |
| 4   | Discord internals | Discord's internal modules may be inspected through DevTools in the PTB test client. The owner logs in; tokens and credentials are never accessed or extracted.                                           |
| 5   | pnpm              | Pinned in `packageManager` and run through Corepack.                                                                                                                                                      |
| 6   | Git               | Local repository with one commit per phase. Nothing is pushed without the owner's permission.                                                                                                             |
| 7   | Delivery          | Real files on disk, built and tested; results reported honestly.                                                                                                                                          |
| 8   | Outside services  | ReviewDB and Decor server addresses are configurable; public community servers may reject clients other than Vencord. Translate supports Google's unofficial endpoint and DeepL with a user-provided key. |
| 9   | AIAssistant       | OpenAI-compatible APIs and Anthropic's API directly; provider, model and endpoint are configurable; no API key is ever hardcoded.                                                                         |
| 10  | GhostClient       | Starts with one account per installed Discord channel (Stable, PTB, Canary). More profiles only after they are tested against the current Discord version.                                                |
| 11  | Web build         | Chrome Manifest V3 and Firefox extensions. No userscript in the initial release.                                                                                                                          |
| 12  | Release signing   | No code-signing certificates. Releases are unsigned and the README explains the resulting warnings. Update manifests are still signed with a project key (see Security rules).                            |
| 13  | Pacing            | Work stops after each phase for review.                                                                                                                                                                   |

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

## Technical decisions

- **TypeScript 6.0.3, not 7.x.** typescript-eslint 8.75 supports TypeScript below 6.1 only. Vencord pins 6.0.x for the
  same reason. Revisit when typescript-eslint supports 7.
- **Node.js 22.12+ instead of the specification's 20+.** Node 20 reached end of life in April 2026, and Vitest 5
  requires `^22.12.0 || ^24 || >=26`. This applies to development tooling only; Discord's own Electron runtime is
  unaffected. `@types/node` is pinned to the 22 line so code cannot use APIs newer than the minimum.
- **eslint 10.16.0, not 10.17.0.** pnpm 12 refuses packages younger than its minimum release age (a supply-chain
  safeguard). 10.17.0 was published the day before setup; the older release is used instead of an exclusion. Upgrades
  happen once a release has aged past the gate.
- **Install scripts.** Only esbuild may run an install script (`allowBuilds` in `pnpm-workspace.yaml`).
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
  a unit test and `pnpm validate` enforce it. The release script (Phase 10) updates both.
- **Dependencies pinned exactly** (`.npmrc` `save-exact=true`; `pnpm validate` rejects ranges).
- **`pnpm dev`** watches bundles and declarations but does not rewrite the build manifest; run `pnpm build` for a
  hashed build.
- **`pnpm release`** is not defined until Phase 10, where `scripts/release.ts` is specified.
- **Corepack on Windows.** `corepack enable` needs administrator rights when Node.js is installed in Program Files.
  Without them, `corepack pnpm <command>` works the same way.
- **Discord updates on Windows** install into a new `app-<version>` folder, which drops any injection. The injector
  (Phase 2) must detect this and re-inject.
- **Platform verification.** Development and testing happen on Windows 11. macOS and Linux code paths are written to
  their platform documentation but are marked "not yet verified" until run on those systems.

## Nightcord

The official source repository is `https://source.nightcord.st/nightcord/nightcord`. This is confirmed by the release
API URL hardcoded in Nightcord's own installer (`/api/v1/repos/nightcord/nightcord/releases/latest`). It is not cloned
until the owner confirms. Its published code contains the patterns listed under Security rules, so it would be used
only as a description of features, never as a source of code.

## Third-party code

None yet. Every adapted file will be listed here with its source repository, path, commit, license and copyright
holder.
