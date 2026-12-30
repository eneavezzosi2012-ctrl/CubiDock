# CubiDock — Privacy Policy

Date: 2026-12-27. Version: CubiDock 0.1.1. This policy covers both the unsigned GitHub
build and the Microsoft Store package. CubiDock is a pre-release project; this policy
may be updated for later versions.

CubiDock is a free, open-source desktop app for creating and managing Minecraft servers on your own computer. CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.

## Short summary

- **No telemetry.** CubiDock does not collect or send usage data, analytics, crash reports or diagnostics.
- **No advertising.** CubiDock shows no ads, no sponsored content and no affiliate links.
- **No accounts.** CubiDock has no user accounts, sign-in or cloud service.
- **Local storage only.** CubiDock stores its data on your computer. It has no hosted backend.
- **Network connections only for the functions below.** CubiDock contacts the network in main process code only, with no credentials or tokens.

## Data CubiDock stores on your computer

CubiDock stores data in the Electron user data folder (`%APPDATA%\CubiDock` on Windows, `~/.config/CubiDock` on Linux):

- `settings.json`: theme, default server directory, download directory, RAM defaults, notification and log settings, language preference.
- `servers.json`: the list of servers you added (name, edition, version, directory path, Java executable path, server settings, Bedrock license acknowledgement time).
- `activity.json`: the last 50 app activity events (server created/started/stopped/crashed/deleted, backup created/restored/deleted, configuration saved).
- `networking/playit/binary.json`: the path, recorded SHA-256 and optional expected SHA-256 of the Playit daemon you selected.
- `networking/playit/playit.toml` and `networking/playit/playitd.log`: Playit account secret and daemon log. CubiDock does not read, log or send these files to the app interface. The Playit daemon you run writes them locally.

For a Microsoft Store installation, the user data folder is managed by Windows for the
packaged app, under the same CubiDock app data folder.

CubiDock also works with files you choose or create: server directories, worlds, `server.properties`, backups in `<server directory>/backups/`, and console log exports in the download directory. Files can be corrupted-recovery copies such as `*.corrupt-<timestamp>.json` when a data file cannot be parsed.

## Network connections

CubiDock makes these connections from its main process:

1. **Official Mojang metadata and downloads** (only when you create a Java server):
   - `https://piston-meta.mojang.com` for the official version manifest and version metadata.
   - `https://piston-data.mojang.com` and `https://launcher.mojang.com` for `server.jar` downloads listed in that metadata.
   - CubiDock verifies the manifest SHA-1 and file size before use. It does not send your identity or credentials.
2. **Optional manual update check** (only in the unsigned GitHub build, and only when you click "Check for updates" on the About page):
   - `https://api.github.com/repos/eneavezzosi2012-ctrl/CubiDock/releases?per_page=10&page=1` to read public release metadata.
   - No token or account is used. No check runs at startup. GitHub receives your IP address and a `User-Agent: CubiDock/0.1.1` header as part of a normal HTTPS request.
   - When you click "Open release page", CubiDock opens the official GitHub release page in your default browser.
   - In the Microsoft Store package, this check is hidden and not performed: updates are managed by Microsoft Store, and CubiDock does not contact GitHub for updates. The "Open release page" control is not shown there.
3. **User-configured Playit daemon** (only on Windows x64, only after you select the official Playit binary and start it):
   - CubiDock starts the official Playit daemon as a child process. That daemon contacts Playit.gg services to log in and run tunnels.
   - Playit.gg is a third-party service with its own privacy policy and terms. CubiDock does not bundle or download the Playit daemon; you download it from the official Playit source.
4. **Links you open:** official links (Minecraft EULA, Adoptium, Java, Minecraft Bedrock download page, Microsoft Privacy Statement, Playit guides/Terms, CubiDock releases) open only in your default browser after you click them. CubiDock does not send data with these links. In the Microsoft Store package the GitHub release link controls are not shown.

CubiDock does not contact `www.minecraft.net`, Microsoft, Mojang, Playit or GitHub in the background. Local player count uses a local TCP Server List Ping to `127.0.0.1:<port>` of your own running Java server.

## What CubiDock does not do

- No telemetry, analytics, crash reporting or usage tracking.
- No advertising, sponsors or affiliate links.
- No user accounts or cloud storage. CubiDock does not upload your servers, worlds, backups or logs.
- No installation or execution of downloaded scripts. No download of Java automatically.

## Third-party files

Minecraft Java server files (`server.jar`), Bedrock Dedicated Server packages and the Playit daemon are downloaded by you from official sources. Those files are governed by their own licenses and terms. CubiDock never redistributes them.

## Contact

This project is hosted on GitHub at <https://github.com/eneavezzosi2012-ctrl/CubiDock>. No public contact email is published. For security reports, see [SECURITY.md](SECURITY.md). For other questions, use the repository issue tracker.

## Changes

Changes to this policy will be recorded in this file and in `STATUS.md`.
