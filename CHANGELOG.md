# Changelog

## Unreleased

- **Automatic updates, if you want them.** Turn on "Install new versions automatically" in Settings → Vantacord. Vantacord
  then asks GitHub every few hours, downloads a new version in the background, checks its signature and SHA-256, and
  uses it the next time Discord starts; it never restarts Discord itself. If the new version does not start, the old one
  comes back. Off by default. The injector app still updates with its own button.
- **Fixed: 25 plugin changes that Discord updates had broken.** Working again: ShowAllBadges, PlatformSpoofer, most of
  JunkCleanup, and parts of BetterRoleDot, ClientSideBlock, ClipsEnhancements and MoreUserTags. JunkCleanup lost three
  settings (Merch link, social links, voice gradient) because Discord removed those things. Also fixed: JunkCleanup's
  support link setting and ClientSideBlock's empty role headers changed the wrong part of Discord.
- **40 more plugins** (455 in all) from Vencord and Equicord, the ones that contact other services or act on your
  account, each read first. Among them: CommandPalette, GifMaker, Quoter, SongLink, FontLoader, FavoriteAnything,
  ProfileSets, CustomTimestamps, Timezones, TranslatePlus, MusicRichPresence, ZipPreview, WaitForSlot, Dragify and
  XSOverlay. Each plugin's card lists the outside services it contacts.
- **173 more plugins** from Vencord and Equicord (415 at that point), screened for token use, programs and outside
  requests first. Among them: ClearURLs, TextReplace, ViewRaw, QuickReply, MessageLinkEmbeds, ReplyTimestamp,
  BetterSettings, HideServers, CollapsibleUI, MessagePeek, KeywordNotify, MarkdownTables, Remix and Snowfall.
- **8 new plugins from the community,** each checked for malware, token use and outside requests first:
  MessageScheduler (`/schedule` a message for later), ShowMeYourTime (a friend's local time by their messages),
  ShowAllBadges (every profile badge, no "+3"), JunkCleanup (hide Discord clutter), AntiRickroll (warns before known
  rickroll links), VoiceLeveler (everyone in voice at about the same volume), VoiceBuffer (smoother voice on a bad
  connection) and YouTubeMusicControls (a player for the YouTube Music desktop app).

## 0.1.5

- **Update from the injector:** the Dashboard has "Check for updates". It asks GitHub for the latest release only when
  you click, checks its signature and every file's SHA-256, installs the new Vantacord and, on Windows, runs the new
  setup so the injector updates itself too. Your settings are kept.
- **Fixed: a Discord update could put an older Vantacord back.** Repairing after a Discord update used the injector's
  own copy even when a newer release was installed. It now keeps the newer one.

- **Health tab:** lists turned-on plugins that broke, usually after a Discord update: ones that failed to start,
  patches that broke Discord's code, and, after "Check every patch", patches whose code Discord no longer has. One
  button turns the broken ones off. A toast says so when new ones break.
- **Safe mode:** "Reload in safe mode" in the Health tab, or hold Shift while Discord starts, runs Discord once with only
  the plugins Vantacord needs. Your choices stay as they were.
- **Share codes:** "Copy share code" in the Profiles tab makes a short code of your plugins and their switches, numbers
  and choices. A friend pastes it under Import settings and sees what changes first. Text settings (keys, webhooks,
  messages) never go in a code, and a code cannot set them.
- **Settings backups:** the last 10 versions of your settings are kept, at most one an hour. Restore one from the
  Vantacord tab; what you had is backed up first.
- **New-version notice, off by default:** turn on "Tell me when a new version is out" and Vantacord asks GitHub at
  start-up. A toast opens the download page; nothing is installed for you.

## 0.1.4

- **New GitHub home:** the injector's GitHub button opens github.com/vantacord-dev/vantacord, and the site moved to
  vantacord-dev.github.io/vantacord.
- **No other mods' names in plugin text:** CustomProfile's examples and a DiscordHardened warning named other mods.

## 0.1.3

- **Discord button in the injector:** the button next to GitHub now opens the Vantacord server, discord.gg/vantacord,
  in your browser.

## 0.1.2

- **Tags on every plugin:** each plugin card shows what it's about (Voice, Privacy, Chat…) and the slash commands it
  adds, such as `/fakemute`, under its authors. Search finds plugins by tag and command too.
- **Plugin options in the quick panel:** plugins with on/off settings get an Options button in the toolbar's quick
  toggles, so you can flip them without opening Settings.

## 0.1.1

- **Profiles:** save which plugins are on as a profile (say Gaming or Work) and switch in one click from the new
  Profiles tab. A profile can be tied to servers: opening one switches to its plugins and leaving switches back.
  Server switches only touch plugins that switch without a reload.
- **Move from another mod:** in the Vantacord tab, pick a Vencord or Equicord settings export, or BetterDiscord's
  plugins.json or a CSS file. You see what changes before anything does: plugins turned on and off, their settings
  (only values that fit Vantacord's options) and CSS added after your QuickCSS. Only the picked file is read.
- **Fixed: PlatformSpoofer logged you out.** It faked your whole device and cut Discord's connection every time it
  started, and Discord ended those sessions. It now changes only the platform name when Discord connects, as
  Equicord's version does, and applies when Discord reloads.
- **Fixed:** a plugin that changes Discord's code, turned off and back on before reloading, now starts again
  instead of showing as on while doing nothing.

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
