# Using Vantacord

This guide is for people who want to use Vantacord in the Discord desktop app on Windows. To build it yourself, see the
[README](../README.md).

## Install

1. Download `vantacord-<version>-injector-setup.exe` from the release page. If you like, compare its SHA-256 with the
   release's `SHA256SUMS` (`Get-FileHash <file>` in PowerShell).
2. Run it. Windows may warn that the publisher is unknown, because releases are not code-signed: choose **More info**,
   then **Run anyway**. Setup needs no administrator rights. It installs the **Vantacord Injector** app to
   `%LOCALAPPDATA%\Programs\Vantacord Injector`, adds it to the Start menu and opens it.
3. In the injector, open **Installations**, pick your Discord (Stable, PTB or Canary) and choose **Install**. The
   injector closes Discord if it is running.
4. Start Discord. Vantacord's settings are in Discord's settings, under **Vantacord**.

Start the injector from the Start menu or a normal terminal. Programs started from inside a Microsoft Store app get
their files redirected by Windows into that app's private storage, where Discord cannot see them; the injector
detects this and refuses to install.

## Plugins

Vantacord has about 230 plugins. Apart from a few that the rest depend on, every plugin is off until you turn it on in
**Settings → Vantacord → Plugins**.

Some plugins act on your account, or change what other people see, in ways Discord does not allow. They are off by
default; turning them on can get your account flagged or banned:

| Plugin          | What it does                                                             |
| --------------- | ------------------------------------------------------------------------ |
| NitroSniper     | Redeems Nitro gift links posted in chats you can see, automatically.     |
| FakeNitro       | Sends emojis and stickers you have not paid for, as links.               |
| FakePerm        | Shows moderation controls your roles do not give you; simulated locally. |
| SilentGroupCall | Starts DM and group calls without ringing the other members.             |
| DmPurger        | Deletes your own messages in DMs in bulk, after you confirm.             |

## New versions of Vantacord

In the injector, **Dashboard → Check for updates**. Or turn on **Settings → Vantacord → Install new versions
automatically**: Vantacord then looks every few hours, tells you when a new version is ready, and uses it the next time
you start Discord (quit it from the tray icon; closing the window is not enough). If the new version fails to start, the
old one comes back by itself. A build you made yourself is never replaced; you only get a message.

## After a Discord update

Discord installs each update into a new folder. When Discord quits after an update, Vantacord copies itself into the
new version, so it keeps working. If Discord starts without Vantacord anyway, open the injector: it shows
**Repair required**, and **Repair** installs Vantacord again.

## When something goes wrong

- **Discord does not start, or starts without Vantacord.** After three starts in a row that crash, Vantacord skips
  itself once so Discord always opens. To start Discord without Vantacord on purpose, set the environment variable
  `VANTACORD_DISABLE=1`.
- **A plugin misbehaves.** Turn it off in Settings → Vantacord → Plugins. Some plugins need a Discord restart to turn
  off fully; their card says so.
- **Logs.** `%APPDATA%\Vantacord\logs`: `vantacord.log` (Vantacord inside Discord), `loader.log` (why Discord started
  without Vantacord) and `injector.log`. Logs never contain your token. When you report a problem, check the lines you
  share for server or user names you would rather keep private.
- **Antivirus or anti-stealer tools.** Changing Discord's files is also what token stealers do, so such tools may
  block the injector. Check the download's hash, then allow it in that tool.

## Uninstall

1. In the injector, choose **Uninstall** for each Discord you installed Vantacord into. Discord's original files are
   put back exactly.
2. Remove the injector app in **Settings → Apps → Installed apps → Vantacord Injector**.
3. To remove your Vantacord settings, plugin data and backups too, delete `%APPDATA%\Vantacord`.
