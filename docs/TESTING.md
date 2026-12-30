# Testing a release by hand

What to click before a release, in Discord on Windows. Turn each plugin on in **Settings → Vantacord → Plugins**,
check it, then turn it off again. Tick a box only after you have seen it work. Note anything odd, with the time, and
look in `%APPDATA%\Vantacord\logs\vantacord.log` around that time.

Before starting: run `pnpm check-patches` (needs nothing but the internet). For the full picture inside Discord, set
`"patchReportOnStart": true` under `"core"` in `%APPDATA%\Vantacord\settings\settings.json` with Discord closed,
start Discord, and wait a minute: `vantacord.log` gets a "Patch report" line and one line per problem.

## Install and update

- [ ] The setup .exe installs, opens the injector, and shows in Start menu and Apps & features with the V icon.
- [ ] Injector → Install on Stable; Discord starts with Vantacord (Settings shows a Vantacord section).
- [ ] Injector → Uninstall; Discord starts without Vantacord. Install again.
- [ ] Apps & features → Vantacord Injector → Uninstall removes the app and its shortcut; Discord keeps Vantacord.
- [ ] After a real Discord update, Vantacord is still there after Discord restarts (or the injector says Repair
      required and Repair fixes it).

- [ ] With "Install new versions automatically" on, a new release shows "Vantacord … is ready"; after quitting Discord
      from the tray and starting it, Settings shows the new version.

## Plugins fixed for 0.1.0

- [ ] **LastSeen / ShowID:** open someone's full profile (click their name, then their avatar): last seen / their ID
      shows under "Member since". Also in the DM side panel.
- [ ] **FakeMuteAndDeafen:** turn on fake mute, join voice: you appear muted to others while they still hear you
      (needs a second account or a friend).
- [ ] **TypingFriends:** Friends → Online: a friend who is typing somewhere shows "Typing in …" under their name.
- [ ] **Lightcord** with "disable Discovery button": the Discover button is gone from the server list and the server
      list still works.
- [ ] **AntiStereo / AudioLimiter:** in voice, change someone's volume (right-click → User volume); their audio keeps
      playing and the plugin applies.
- [ ] **FastGifPicker:** open the GIF picker; favourites load and GIFs play.
- [ ] **FastDiscord** with "still avatars": after a restart, animated avatars show as still images.
- [ ] **LarpCord / CustomProfile:** set a fake name and email: the bottom-left account panel shows the fake name; in
      Settings → My Account, Reveal shows the fake email and phone.
- [ ] **ValidSearch:** Ctrl+K and paste a user ID: the user appears in the results and opens.

## Plugins that act on your account

Test these on a throwaway account.

- [ ] **NitroSniper:** post a used or fake gift link from another account; the log shows it tried once and did not
      crash.
- [ ] **FakeNitro:** send an emoji from a server you are not in; it arrives as a link.
- [ ] **FakePerm:** moderation controls show in a server where you have none; nothing changes for others.
- [ ] **SilentGroupCall:** start a group call; the others are not rung but can join. Right-click the call button to
      ring chosen people.
- [ ] **DmPurger:** pick your data package; it lists your own messages and deletes nothing until you confirm.

## Always

- [ ] `vantacord.log` has no ERROR lines after a normal start and a few minutes of use.
- [ ] Discord feels as fast as without Vantacord (switch servers, open DMs, scroll a busy channel).
