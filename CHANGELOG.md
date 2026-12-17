# Changelog

## 0.1.0 (unreleased)

The first release.

### What's in it

- **Windows setup** (`vantacord-0.1.0-injector-setup.exe`): installs the Vantacord Injector for your user, with a
  Start menu shortcut and an Apps & features entry. No administrator rights needed. See
  [docs/USING.md](docs/USING.md).
- **The injector** installs Vantacord into Discord Stable, PTB or Canary, and repairs, updates and uninstalls it.
  Discord's original files are backed up and put back exactly on uninstall.
- **About 230 plugins**, ported from Vencord, Equicord, Nightcord and Illegalcord after review, plus Vantacord's own.
  All are off until you turn them on, except the few that others depend on.
- **Keeps working after Discord updates:** the loader copies itself into the new Discord version when Discord quits.
- **Safe start:** after three crashed starts in a row Vantacord skips itself once, so Discord always opens.
- **Browser extensions** for Chrome/Edge and Firefox (unsigned by the stores; load them unpacked).

### Plugins that act on your account

NitroSniper, FakeNitro, FakePerm, SilentGroupCall and DmPurger do things Discord does not allow. They are off by
default; turning them on can get your account flagged. See [docs/USING.md](docs/USING.md#plugins).

### Known issues

- Releases are not code-signed: Windows SmartScreen warns "Unknown publisher" (More info → Run anyway).
- Only Windows has a setup. The injector for macOS and Linux must be built on those systems.
- Discord's new "Phoenix" app is not supported yet.
- Many plugin features have not been checked one by one in use. Every plugin's patches apply to Discord Stable
  1.0.9274 (web build 696846).

### Source

Vantacord is free software under the GNU GPL v3 or later; every download includes the licence. The source code for
this release is the repository at the commit named in `release.json`.
