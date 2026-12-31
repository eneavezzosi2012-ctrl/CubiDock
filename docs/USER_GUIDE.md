# CubiDock User Guide

Version 0.1.2 pre-release. CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.

CubiDock is a desktop app for Windows that helps you create and manage Minecraft servers on your own computer. This guide describes only features that exist in this version, with their real limits. Checks that were not executed are marked `NOT VERIFIED`.

## 1. Install and start

- **Windows 11 x64** is the verified release target (`IMPLEMENTED AND VERIFIED` on Windows 11 x64 and Windows CI, 2026-12-20, for P0 Java workflows only). **Windows 10 is NOT VERIFIED.**
- **Microsoft Store:** CubiDock 0.1.1 is published on the Microsoft Store at <https://apps.microsoft.com/detail/9N61GGJLJNCK> (Store-signed by Microsoft). Real Windows 11 verification of Store 0.1.1 (2026-12-31): install/start without Smart App Control blocks, About shows "Updates are managed by Microsoft Store" and hides "Check for updates", and Settings keeps the Light/Dark theme after restart. Version 0.1.2 is not yet submitted to the Store.
- **GitHub build (pre-release):** the Windows installer is **unsigned** and named `CubiDock-0.1.2-windows-x64-unsigned-setup.exe`. SmartScreen may show a warning.
- Windows 11 **Smart App Control** may block the unsigned GitHub installer. Do **not** disable Smart App Control or other Windows security features just to install CubiDock. Use the Microsoft Store build or wait for a signed release. CubiDock never asks you to disable security features.
- The installer is per-user and does not need administrator rights. You can select the install folder. Uninstalling keeps your app data in `%APPDATA%\CubiDock`.

## 2. First start and main window

The window has 8 sidebar items: **Dashboard**, **My Servers**, **Create Server**, **Backups**, **Networking**, **Settings**, **Partners**, **About CubiDock**. All data is local. CubiDock has no accounts and no telemetry (see `PRIVACY.md`).

**Dashboard** shows the app version, real counts (total, running, stopped, and crashed when any server has crashed), system monitoring cards (CPU, RAM, disk, uptime) and recent activity. A starting, stopping or crashed server is never counted as stopped.

- Monitoring polls every 3 seconds and pauses when the window is hidden or minimized.
- Missing or unreachable values show `Unavailable`, never `0`.
- System values are real data from the operating system.
- Recent activity keeps the newest 50 events in `activity.json`.

## 3. Create a Minecraft Java Edition server

Open **Create Server**. The wizard has 5 steps: Edition, Version, Configuration, Installation, Completion.

1. **Edition:** choose Minecraft Java Edition. Bedrock Dedicated Server is available on Windows x64 only (see section 7).
2. **Version:** CubiDock loads the official Mojang release list. The latest stable release is highlighted. Snapshots and old versions are not listed.
3. **Configuration:** set name, server directory, RAM, max players, game mode, difficulty, world name, port and other `server.properties` values. CubiDock checks your inputs (RAM 256–65536 MB, port 1–65535, max players 1–1000, view distance 3–32, safe world name, MOTD length).
4. **Installation:**
   - CubiDock checks for an installed Java runtime and compares its major version with the version metadata requirement. You can browse to a Java executable; CubiDock validates it by running `java -version`.
   - If Java is missing or too old, CubiDock shows guided instructions with official links. It does not download Java automatically.
   - You must accept the Minecraft EULA explicitly. `eula.txt` is written with `eula=true` only after you accept.
   - CubiDock downloads `server.jar` from official Mojang hosts, checks its size and SHA-1 from the manifest, and shows progress. On failure, the partial file is deleted and you can retry from the start (downloads are not resumable).
5. **Completion:** start the server or go to **My Servers**.

CubiDock never bundles Minecraft server files. The wizard refuses existing non-empty directories.

## 4. Server lifecycle

Each server card on **My Servers** and the server detail page has **Start**, **Stop** and **Restart**. Status is `Stopped`, `Starting`, `Running`, `Stopping` or `Crashed`.

- A server shows `Running` only after the process really started and while it is alive.
- **Stop** sends `stop` to the server console, waits up to 30 seconds, then terminates the process tree.
- CubiDock detects a crash or unexpected exit and shows `Crashed` with the exit code and signal in its error message (`lastError`).
- When you quit CubiDock, running servers are stopped gracefully first.
- If `server.jar` is missing or is a symbolic link, start is refused.
- While a backup or restore is running, actions that change server files are blocked with a "busy" message.
- Real Windows forced tree termination and Windows 10 behavior are `NOT VERIFIED`.

## 5. Console

The server detail page has tabs: **Console**, **Files**, **Configuration**, **Backups**.

- The Console shows live output with timestamps and marks system lines.
- Command input is enabled only while the server is `Running`. Enter sends one single-line command to that server only.
- **Clear view** clears only the display. The last 2000 lines stay in memory.
- **Export log…** opens a native Save dialog and writes the console text with local time stamps (`<server>-console-<timestamp>.log` by default in your download directory). Native Save dialog clicks are not automated in tests.
- Console output is bounded: lines longer than 16,384 characters are cut with `[truncated]`. Output that never emits a newline is also cut and marked with `[truncated]`. Multi-byte UTF-8 characters split across output chunks are decoded intact.

## 6. Files and configuration

### Files tab

- You can browse files in the server directory, read and edit approved text files (`.txt`, `.properties`, `.json`, `.yml`, `.yaml`, `.conf`, `.cfg`, `.log`, `.mcfunction`, `.md`), save them, delete a single file or delete an empty folder.
- Limits: 256 KiB per file, 2000 listed entries. There is no create, rename, upload, download or move.
- Protected files cannot be edited or deleted here: `server.jar`, `eula.txt`, `server.properties`, and for Bedrock `bedrock_server.exe`. The top-level `backups/` folder is protected.
- Symbolic links are shown but cannot be opened or deleted. Paths outside the server directory are refused.
- Symlinks are not followed. Delete asks for confirmation. Only empty folders can be deleted.

### Configuration tab

- Edits `server.properties` for Java (10 known keys: server port, max players, game mode, difficulty, world name, MOTD, online mode, PvP, view distance, white list) or for Bedrock (server port, optional UDP ports, max players, game mode, difficulty, world name, server name, online mode, allow list, view distance, legacy IPv6 port when present).
- Comments, unknown keys, key order and CRLF line endings are preserved.
- Invalid values and structural errors (malformed lines, duplicate keys) show line-numbered messages. Save is disabled while errors exist.
- You can save only while the server is `Stopped` or `Crashed`.
- CubiDock writes atomically, keeps the existing file permissions on POSIX systems, and rejects symlinks, missing files and files over 256 KiB.
- Bedrock ports below 1024 show a warning.
- **World name (`level-name`):** safe names with spaces are accepted for Java and Bedrock (for example `My World` or `Bedrock level`), 1–64 characters for Java and 1–128 for Bedrock. Leading or trailing spaces, a trailing dot, path separators, `..`, `:`, control characters and reserved Windows names (for example `CON`) are rejected. See `DECISIONS.md` ADR-030 and ADR-031.

## 7. Minecraft Bedrock Dedicated Server (Windows x64)

Bedrock is available on **Windows x64** only. On Linux the wizard says Bedrock on Linux is planned for P2. On macOS it says Bedrock Dedicated Server does not support macOS.

CubiDock does **not** download Bedrock server files automatically. It uses a transparent guided import:

1. In the wizard's Package step, open the official links (Minecraft Bedrock download page, EULA, Microsoft Privacy Statement) in your browser.
2. Download the official stable `bedrock-server-<version>.zip` yourself. Preview is not supported. CubiDock does not use undocumented download endpoints.
3. Check the license acknowledgement box. CubiDock enforces this in the main process before unpacking.
4. Select the ZIP and, optionally, paste a SHA-256 hash to compare. There is no official vendor hash, so CubiDock checks the ZIP structure, CRC32, entry safety and required files (`bedrock_server.exe`, `server.properties`).
5. Configure `server-port` (default 19132) and optional `server-udp-ports` (single port, range or `public:local` mapping), then import into a new or empty folder.

After import, the server appears in **My Servers**. It runs `bedrock_server.exe` directly without Java. Console, Files, Configuration and Backups work the same way as for Java, with these differences:

- Player count shows `Unavailable` (never `0`). Uptime comes from real running time. Windows process memory/CPU show `Unavailable`.
- Backups include `worlds/<level-name>`, `server.properties`, `allowlist.json`, `config/default/permissions.json` (and root `permissions.json` if present). They exclude `bedrock_server.exe`, behavior/resource packs, definitions, structures, world templates, logs and backups.
- `allowlist.json` and `permissions.json` stay editable JSON files.

**Real Windows `bedrock_server.exe` execution and the Bedrock wizard on Windows are NOT VERIFIED.** The owner must complete `docs/WINDOWS_MANUAL_VERIFICATION.md` §F.

## 8. Backups

Backups are stored in `<server directory>/backups/backup-YYYYMMDD-HHmmss[-n].tar.gz`. Manage them from the **Backups** page or the server **Backups** tab.

- **Create:** allowed only while the server is `Stopped` or `Crashed`. The backup contains the world folder and the relevant config files. `server.jar`/`bedrock_server.exe`, logs, libraries, crash reports and the backups folder are not included. The archive is verified before CubiDock reports success.
- **List:** shows date and size. Damaged archives are marked as not restorable.
- **Restore:** needs explicit confirmation. CubiDock verifies the archive, creates and verifies an automatic safety backup, extracts to a staging folder, then replaces the world and backed-up config files. It does not touch excluded files. On failure it rolls back. Restore also needs a stopped or crashed server and an existing world folder.
- **Delete:** needs confirmation. The `backups/` folder cannot be changed through the Files tab.
- There is no automatic backup schedule or retention policy.

## 9. Monitoring

- Dashboard system cards: CPU, RAM, disk and system uptime.
- Server cards and server detail: memory, uptime and players.
- Server process memory and CPU use Linux `/proc` only. On Windows they show `Unavailable`.
- Player count uses a local Minecraft Server List Ping to `127.0.0.1:<port>` only while the server is `Running` (Java only). A running server with zero players shows `0 / max`. A stopped or unreachable server shows `Unavailable`.
- Polling pauses while the window is hidden or minimized.

## 10. Settings

- **Appearance:** Light or Dark theme. The choice is saved and survives restarts.
- **Directories:** default server directory and download directory (for console exports).
- **Server defaults:** minimum and maximum RAM suggested for new servers.
- **Notifications** and **log management:** not available yet. The page shows honest text with no controls; CubiDock does not send desktop notifications and does not delete or rotate logs in this version. Existing `settings.json` files keep the `notifications` and `logRetentionDays` fields for compatibility (ADR-030).
- **Language:** English only. The UI structure is ready for translations.
- **App information:** app name, version and settings file path.
- Settings are validated, written atomically, and recover to safe defaults if the file is corrupted. The broken file is kept as a recovery copy.

## 11. Networking with Playit.gg

The **Networking** page explains how to share a server with friends through Playit.gg. CubiDock never changes router or firewall settings, never installs a Windows service and never asks for administrator rights.

- **Windows x64 managed setup:** open the official **Playit releases (GitHub)** page (the button on the page), click **"Show all assets"**, and download **`playitd-windows-x86_64-signed.exe`** (with the "d"; the daemon) yourself. Do **not** select `playit-windows-x86_64-signed.exe` (without the "d", also on `playit.gg/download/windows`): that is the Playit CLI, not the daemon. CubiDock does not bundle or download either file. Select the daemon in CubiDock, optionally paste the official release SHA-256, and verify. CubiDock computes and stores the SHA-256 and checks it again before every start. **Verify and save binary** is disabled while the agent is running. Start the agent and read tunnel status, pending tunnels and traffic stats in the page. Known CLI/GUI file names (`playit-windows-*`, `playit-gui-windows-*`, `playitd-tray-windows-*`) are rejected with a clear error before saving anything.
- **Playit login claim flow:** while the agent waits for Playit login, CubiDock shows the state text and a button **Open Playit login link**. The link is an official one-time `https://playit.gg/claim/<code>` address generated by CubiDock. The browser opens **only** when you click that button. Open the link, sign in to Playit and approve the login; in parallel CubiDock polls the official `api.playit.gg` claim endpoints (`claim/setup` and `claim/exchange`) and sends the resulting secret directly to the local daemon over its standard input. You do not need to copy any secret. Errors are shown as clear coded messages (offline, rejected, timeout, unexpected response). The secret is never shown, logged or stored by CubiDock. The claim requests happen only during this pairing flow, never at startup and never as telemetry (see `PRIVACY.md`).
- CubiDock uses the documented Playit `playitd --ipc stdio` IPC v3 workflow. Other IPC versions are rejected with a clear error.
- Login secrets and daemon logs stay in `%APPDATA%\CubiDock\networking\playit\` (`playit.toml`, `playitd.log`). CubiDock never shows them in the app. The `playit.toml` path and any MSIX redirection for the Store build on Windows 11 are **NOT VERIFIED**.
- **Other platforms or no selected binary:** CubiDock shows transparent guided setup with official links.
- **Java servers:** create a Minecraft Java tunnel in your Playit account. Java tunnels use TCP. Players connect with the tunnel address.
- **Bedrock servers:** guided information only. Bedrock Dedicated Server cannot connect to Playit directly. Playit documents an experimental NetherNet tunnel that needs WaterdogPE, Java 17 or newer, a Bedrock `server-port` of 19142 and a tunnel host port of 19132. CubiDock does not install or configure WaterdogPE.
- CubiDock does not verify the vendor Authenticode signature of the Playit binary; the optional expected SHA-256 field lets you compare with the official release digest.

**Real Windows Playit claim/login flow and MSIX data paths are NOT VERIFIED.** On 2026-12-31 the owner reached `Waiting for Playit login` and `Agent version: 2.1.1` on Windows 11 with the unsigned `playitd-windows-x86_64.exe` v2.1.1 (SHA-256 `386ac5b8a10d21fa249f7a5698b14a1770266ef820eed7d84f687f1ea7324ed3`, distinct from the signed `playitd-windows-x86_64-signed.exe`, SHA-256 starting `7b39d362b045b929e93c52a389172...`), but no claim link appeared because real `playitd` v2.1.1 has no login URL in `waiting_for_secret`. The claim flow in this version fixes that; the real Windows run with `playitd` v2.1.1 and the `playit.toml` path/MSIX redirection must still be checked with `docs/WINDOWS_MANUAL_VERIFICATION.md` §G.

## 12. Partners

The **Partners** page is a neutral placeholder: "No partners yet." There are no sponsors, affiliate links or partnerships.

## 13. About and update check

The **About CubiDock** page shows the app version and the required disclaimer. It has a manual **Check for updates** button.

- CubiDock contacts the official GitHub Releases API only after you click the button. It does not check at startup.
- It shows the installed version and, if a newer stable release exists, the available version and an **Open release page** button. It never downloads or installs anything.
- Draft and pre-release entries on GitHub are skipped. While the repository has only a pre-release, the result is "No stable release has been published yet".
- In the Microsoft Store build, the About page hides "Check for updates" and shows "Updates are managed by Microsoft Store" (verified on Windows 11 with Store 0.1.1, 2026-12-31).
- Errors are honest: offline, timeout, rate limit (60 requests per hour per IP without a token), not found or invalid data.
- Opening the release page in a real browser is not clicked in automated tests. A live check against a published GitHub release is **NOT VERIFIED**; the repository had 0 releases on 2026-12-24.

## 14. Delete a server

Open the server detail page and choose **Delete server** (only when the server is stopped or crashed). Choose one mode:

- **Remove from CubiDock only:** the server leaves the list; all files stay on disk.
- **Remove and delete server directory from disk:** you must type the exact server name. This permanently deletes the folder. CubiDock refuses unsafe paths (root, home, system folders, the default server/download/user data folders, symlinks) and never follows symlinks inside the folder.

## 15. Known limitations in this version

- Pre-release and unsigned GitHub installer. Not production-ready. Microsoft Store 0.1.1 is published and Store-signed; 0.1.2 is not yet submitted to the Store. Windows 10, full Windows Bedrock checklist, real Windows Playit v2.1.1 claim flow and `playit.toml`/MSIX path, Java 8/17 runtime runs on Windows, GitHub NSIS code signing and P2 platforms (macOS/Linux) are `NOT VERIFIED` or `NOT BUILT`.
- No automatic Java download, no in-app updates, no automatic backups, no mod/plugin installer.
- No desktop notifications and no log retention management yet; the Settings page says so.
- Console `stop` and `/stop` are treated as intentional stop only when the process exits with code 0 and no signal; any other exit is shown as `Crashed`.
- No cloud backup, no accounts, no telemetry, no ads.
- English only. Partners page stays empty.
- `docs/WINDOWS_MANUAL_VERIFICATION.md` lists every Windows check that still needs to be run by the owner.
