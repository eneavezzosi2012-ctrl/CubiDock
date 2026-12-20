# CubiDock {{VERSION}} — UNSIGNED BUILD

> **UNSIGNED BUILD.** This Windows installer is not code-signed. Windows
> SmartScreen may show a warning. Verify the SHA-256 checksum before you run
> the installer.

This is an unsigned pre-release build of CubiDock. It is **not production-ready**
and has not been verified by code signing. See `STATUS.md` in the repository for
the current verification scope.

## Files

- Installer: `{{INSTALLER_NAME}}`
- Checksums: `{{CHECKSUM_FILE}}`
- Release notes: `CubiDock-{{VERSION}}-UNSIGNED-RELEASE-NOTES.md`

## Requirements

- Windows 10 or Windows 11, x64.
- A compatible Java runtime for the Minecraft version you choose. CubiDock
  detects Java and guides you to official download pages; automatic Java
  download is planned for P1.
- Internet access to the official Mojang metadata and download hosts when you
  create a server.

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
   rights and lets you choose the install directory.
4. Start CubiDock from the Start Menu or the Desktop shortcut.

## What is included (P0)

- Minecraft Java Edition server creation (5-step wizard, official version list,
  SHA-1 verification, explicit EULA acceptance).
- Server start, stop, restart, crash detection and clean shutdown of running
  servers when CubiDock exits.
- Live console, command input, log export, restricted file manager and
  `server.properties` editor with validation.
- Local backups (create, list, restore, delete) with integrity verification and
  automatic pre-restore safety backup.
- System and server monitoring with real data, Dashboard and recent activity.
- Settings, Light/Dark themes, English UI and honest placeholders for features
  not built yet.

## Known limitations

- **Unsigned build:** no code signing certificate is configured; SmartScreen
  warnings are expected.
- Networking is an honest placeholder (P1).
- Bedrock Dedicated Server is not included (P1).
- Application update check is not included (P1).
- Automatic Java runtime download is not included (P1).
- Windows process metrics are shown as `Unavailable` on Windows (Linux `/proc`
  metrics only).
- Only Windows 10/11 x64 is a release target. macOS and Linux builds are P2 and
  untested.
- No Minecraft server files are bundled in the installer. `server.jar` is
  downloaded from official Mojang hosts only after you accept the Minecraft
  EULA.

## License and notices

CubiDock is licensed under Apache-2.0 (see `LICENSE`). Third-party notices are
included in the installed `resources` folder together with `THIRD-PARTY-NOTICES`
and Electron's `LICENSES.chromium.html`.

CubiDock is an independent project. It is not an official Minecraft product and
is not approved by or associated with Mojang or Microsoft.
