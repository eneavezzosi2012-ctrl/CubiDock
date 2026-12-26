# CubiDock {{VERSION}} — UNSIGNED BUILD (pre-release)

> **UNSIGNED BUILD.** This Windows installer is not code-signed. Windows
> SmartScreen may show a warning. Windows 11 Smart App Control may block the
> installer; do not disable Windows security features to bypass it. Verify the
> SHA-256 checksum before you run the installer.

This is an unsigned **pre-release** build of CubiDock. It is **not production-ready**
and has not been verified by code signing. See `STATUS.md` in the repository for the
current verification scope and the exact items marked `NOT VERIFIED`.

## Files

- Installer: `{{INSTALLER_NAME}}`
- Checksums: `{{CHECKSUM_FILE}}`
- Release notes: `CubiDock-{{VERSION}}-UNSIGNED-RELEASE-NOTES.md`

## Requirements

- Windows 11 x64 is the verified release target (`IMPLEMENTED AND VERIFIED` on
  Windows 11 x64 and Windows CI, 2026-12-20, for P0 Java workflows only).
  Windows 10 is **NOT VERIFIED**.
- A compatible Java runtime for the Minecraft version you choose. CubiDock
  detects Java and guides you to official download pages; automatic Java
  download is not included.
- Internet access to the official Mojang metadata and download hosts when you
  create a Java server.
- Optional: a Playit.gg account and the official Playit daemon you download
  yourself for the managed networking feature on Windows x64.

## Installation

1. Verify the installer SHA-256 checksum. In PowerShell:

   ```powershell
   Get-FileHash .\{{INSTALLER_NAME}} -Algorithm SHA256
   ```

   Compare the result with the hash in `{{CHECKSUM_FILE}}`.
2. Confirm the Authenticode status is `NotSigned` (expected for this build):

   ```powershell
   Get-AuthenticodeSignature .\{{INSTALLER_NAME}} | Select-Object Status
   ```

3. Run the installer. It installs for the current user without administrator
   rights and lets you choose the install directory. If Smart App Control blocks
   it, wait for a signed release. Do not weaken your system security.
4. Start CubiDock from the Start Menu or the Desktop shortcut.

## What is included (P0 and P1)

- **Java servers (P0):** 5-step creation wizard with the official Mojang version
  list and SHA-1 verification, explicit EULA acceptance, Java detection and
  compatibility checks.
- **Lifecycle (P0):** start, stop, restart, crash detection and clean shutdown of
  running servers when CubiDock exits. A console `stop` or `/stop` command with
  a clean exit (code 0, no signal) is shown as `Stopped`; any other exit is shown
  as `Crashed`.
- **Console, files, configuration (P0):** live console with command input and
  log export, restricted file manager and `server.properties` editor with
  validation.
- **Backups (P0):** local create/list/restore/delete with integrity verification
  and automatic pre-restore safety backup (stopped or crashed servers only).
- **Monitoring and Dashboard (P0):** real system and server data, recent
  activity, honest `Unavailable` states.
- **Settings (P0):** Light/Dark themes, validated settings, English UI and an
  i18n-ready structure.
- **Bedrock Dedicated Server on Windows x64 (P1):** guided official import of a
  ZIP you download yourself, explicit license acknowledgement, optional SHA-256
  comparison, Bedrock configuration, console, files, backups and monitoring.
- **Networking with Playit.gg (P1):** on Windows x64, manage a Playit daemon you
  download yourself from the official source (SHA-256 recorded and re-verified
  before each start); guided setup on other platforms; Java TCP and Bedrock
  WaterdogPE/NetherNet guidance only. Download **`playitd-windows-x86_64-signed.exe`**
  (the daemon) from the official Playit releases page; do not select
  `playit-windows-x86_64-signed.exe` from `playit.gg/download/windows` (that is
  the CLI, and CubiDock rejects it with a clear error). CubiDock never changes
  router/firewall settings and never asks for administrator rights.
- **Update check (P1):** manual "Check for updates" on the About page; compares
  with the latest stable GitHub release and never downloads or installs anything.

## Known limitations

- **Unsigned pre-release:** no code signing certificate is configured;
  SmartScreen warnings and Smart App Control blocks are expected. Not
  production-ready.
- **Windows verification gaps:** Windows 10 is **NOT VERIFIED**; the full
  Windows Bedrock checklist and a real Windows Playit daemon run are
  **NOT VERIFIED** (Windows 11 Bedrock `1.26.71.1` ZIP import, start, console,
  Stop button and Backups were verified on 2026-12-26; see `STATUS.md`); Java
  8/17 runtime runs on Windows are **NOT VERIFIED**.
- **Safe world names with spaces:** Java and Bedrock `level-name` accept safe
  names with spaces (for example `My World`); path separators, `..`, `:`,
  control characters, leading/trailing spaces or dots and reserved Windows
  names are rejected.
- **Bedrock on Linux is planned for P2.** Bedrock Dedicated Server does not
  support macOS. macOS and Linux desktop releases are P2, not built.
- **Update check skips pre-releases.** A GitHub pre-release does not appear as an
  update. The About page check was used on Windows 11 with the `v0.1.0`
  pre-release published and worked, but the exact response text was not
  captured; a stable-release live check is **NOT VERIFIED**.
- **Automatic Java runtime download is not included.**
- **Windows process memory and CPU metrics show `Unavailable`.** Bedrock player
  count also shows `Unavailable` (never `0`).
- **Backups and restores need a stopped or crashed server.**
- **English only.** Partners page is an empty placeholder with no sponsors or
  affiliate links.
- **No Minecraft server files are bundled in the installer.** `server.jar` and
  the Bedrock ZIP are downloaded by you from official sources.

## License and notices

CubiDock is licensed under Apache-2.0 (see `LICENSE`). Third-party notices are
installed in the `resources` folder together with `THIRD-PARTY-NOTICES` and
Electron's `LICENSES.chromium.html`.

CubiDock is an independent project. It is not an official Minecraft product and
is not approved by or associated with Mojang or Microsoft.
