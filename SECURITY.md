# Security

Vantacord runs inside Discord with access to your session, so its security rules are part of the design (see
[ASSUMPTIONS.md](ASSUMPTIONS.md), "Security rules"). This file records how they are enforced and what the Phase 10
review found.

## Reporting a problem

The project has no public issue tracker or contact address yet. Until it does, report problems to the project owner
directly and do not publish details of an unfixed problem.

## How the rules are enforced

| Rule                                           | Enforcement                                                                                                                                                    |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No tokens, other apps' storage or cookies      | `pnpm validate` ("Security rules") fails on paths to `Local Storage`, `leveldb`, `.ldb`, `Cookies`, `Login Data`.                                              |
| No processes from code the page can reach      | The same check allows `child_process` only in three injector files (build manager, Discord process control, plugin-review hints).                              |
| Generated code only from Discord's own modules | `eval`/`new Function` allowed only in the source patcher, its capability probe and Vencord's DevTools `extract()`.                                             |
| Electron isolation                             | The check fails on `nodeIntegration: true`, `contextIsolation: false`, `sandbox: false`, `webSecurity: false`.                                                 |
| TLS never disabled                             | The check fails on `NODE_TLS_REJECT_UNAUTHORIZED` and `rejectUnauthorized: false`.                                                                             |
| Validated IPC                                  | Every channel is listed in `IPC_CHANNELS`; handlers check the sender frame and validate every argument (unit tested).                                          |
| Signed updates                                 | `release.json` is signed with Ed25519; the injector and automatic updates check it against built-in keys, then sizes, SHA-256 and archive paths (unit tested). |
| Untrusted user plugins                         | Shown in full with a warning before install; never get main-process helpers.                                                                                   |

The check scans every package's source, including the copied Vencord and Equicord code.

## Phase 10 review (2026-12-12)

Scope: every IPC surface (patcher, preload, injector main and preload, web bridge), the main-process plugin helpers,
file operations in the injector, the release and update path, the copied plugin code (by pattern scan), and the
dependencies.

Findings and what was done:

- **Fixed: plugin names could carry build flags.** A plugin name excluded from the build was passed to the build
  command. The name pattern allowed a leading dash, so a name like `--production` would have changed the build mode.
  Names now must start with a letter, digit or underscore, and are passed as one `--exclude=` argument.
- **Fixed: the packaged injector's command line treated `app.asar` as a folder.** Under Electron, `fs` reads asar
  archives as folders, so the CLI found no installations. It now turns that off, as the window already did.
- **Checked, no change: ReviewDB's `getToken`.** It returns ReviewDB's own login token, which the user obtains through
  Discord's OAuth screen (scope `identify`), stored by the plugin. It is not the Discord token.
- **Checked, no change: AIAssistant's `safeStorage.decryptString`.** It decrypts the plugin's own API key, which the
  user entered, in the main process; the key never returns to the page.
- **Dependencies.** `pnpm audit` (2026-12-12): no known vulnerabilities, runtime or development.

Known limits, accepted for now:

- **The runtime lives in a user-writable folder.** Discord's loader runs `patcher.js` from the Vantacord data folder.
  Anything that can write there can already change Discord's own files, which are just as writable by the user, so a
  check inside the loader would not add protection.
- **Electron fuses are not changed.** The packaged injector uses Electron's prebuilt binary as it is. Turning off
  `RunAsNode` would also break its command line, which uses it; the injector is a tool the user starts, not a
  long-running service.
- **No code-signing certificates** (decision 12). Operating systems warn on first start; compare `SHA256SUMS`.
- **Discord's web content security policy is kept**, so plugins that fetch from other sites do not work on the web.
- **Not reviewed in depth:** each copied plugin's own logic beyond the pattern scan and the host declarations. The
  copied code is Vencord's and Equicord's, at the commits listed in ASSUMPTIONS.md.
