# CubiDock

CubiDock is a free, open-source desktop app to create and manage Minecraft servers on your own computer.

**Status: pre-release (version 0.1.2, unsigned GitHub installer).** This is not a stable release and it is **not production-ready**. The Windows installer on GitHub Releases is **unsigned**: Windows SmartScreen may show a warning, and Windows 11 **Smart App Control** may block the installer. CubiDock does not ask you to disable Windows security features. If Smart App Control blocks the installer, do not weaken your system security; wait for a signed release instead. CubiDock 0.1.1 is published on the Microsoft Store (Store-signed by Microsoft): <https://apps.microsoft.com/detail/9N61GGJLJNCK>. Version 0.1.2 is not yet submitted to the Store. See [Limitations](#limitations) and [docs/CODE_SIGNING.md](docs/CODE_SIGNING.md).

Repository: <https://github.com/eneavezzosi2012-ctrl/CubiDock>

## Disclaimer

CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.

## What CubiDock does

- **Minecraft Java Edition servers (P0):** 5-step creation wizard with the official Mojang version list and SHA-1 verification, explicit EULA acceptance, Java detection and compatibility checks, start/stop/restart, crash detection, live console with command input and log export, restricted file manager, `server.properties` editor, local backups with integrity checks, and real system/server monitoring.
- **Minecraft Bedrock Dedicated Server on Windows x64 (P1):** guided official import of a ZIP you download from the official Minecraft page, explicit license acknowledgement, optional SHA-256 comparison, safe ZIP extraction, Bedrock configuration, console, files, backups and monitoring.
- **Networking with Playit.gg (P1):** on Windows x64, CubiDock can manage a Playit daemon that you download yourself from the official Playit source and select in the app. CubiDock stores and re-verifies its SHA-256 before each start. When the agent waits for login, CubiDock shows an official `https://playit.gg/claim/<code>` link (the browser opens only when you click "Open Playit login link"), polls the official `api.playit.gg` claim endpoints and passes the resulting secret directly to the local daemon without showing or logging it. Other platforms show a guided setup. Bedrock networking is guided information only (WaterdogPE + experimental NetherNet tunnel). CubiDock never changes router or firewall settings and never asks for administrator rights.
- **Update check (P1):** manual "Check for updates" on the About page. It compares the installed version with the latest stable release on GitHub. It does not download or install anything.
- **App basics:** Dashboard with the app version, real counts (total, running, stopped, crashed) and recent activity, Light/Dark theme, Settings with validation and safe defaults, English UI with an i18n-ready structure, honest "not available yet" states for the deferred Settings items (notifications and log management), and a neutral empty Partners page.

CubiDock does not include telemetry, ads, accounts or cloud services. See [PRIVACY.md](PRIVACY.md).

## Quick start (from source)

Requirements:

- Node.js **22.12 or newer** (Node 24.24.0 used for development and CI).
- A compatible Java runtime for the Minecraft version you choose. CubiDock detects Java and links to official download pages; automatic Java download is not included.
- Internet access to the official Mojang metadata and download hosts when you create a Java server.

```bash
npm ci
npm run dev
```

Other scripts: `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run test:e2e`, `npm run build`.

Windows `npm run dev` from source is **NOT VERIFIED**; the launcher now starts `tsc` through Node with its JS entrypoint instead of a `.cmd` shim, but it was only run on Linux.

Windows x64 installer (unsigned, build on Windows):

```bash
npm run package:win
```

See [docs/RELEASE_INSTRUCTIONS.md](docs/RELEASE_INSTRUCTIONS.md) for the release procedure. CubiDock never bundles Minecraft server files. `server.jar` and Bedrock ZIP files are downloaded by you from official sources.

## Microsoft Store channel

CubiDock 0.1.1 (Submission 1) was approved and published on the Microsoft Store on 2026-12-31: <https://apps.microsoft.com/detail/9N61GGJLJNCK> (Store ID `9N61GGJLJNCK`). The Store package is signed by Microsoft. On real Windows 11, installing and starting the 0.1.1 Store build worked without Smart App Control blocks, the About page hid "Check for updates" and showed "Updates are managed by Microsoft Store", and the Settings Light/Dark theme was saved across restarts (owner verification, 2026-12-31). Version **0.1.2 is not yet submitted** to the Store. The unsigned GitHub NSIS installer stays a separate **pre-release** channel: `npm run package:store` builds the unsigned `appx` package on Windows (`CubiDock-<version>-windows-x64-store.appx`); `npm run package:store:check` is the Linux-safe preflight. In the Store package, the GitHub update check is hidden and replaced by "Updates are managed by Microsoft Store". See [docs/STORE_PUBLICATION.md](docs/STORE_PUBLICATION.md).

## Documentation

- [User Guide](docs/USER_GUIDE.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Compatibility Matrix](COMPATIBILITY.md)
- [Privacy Policy](PRIVACY.md)
- [Security Policy](SECURITY.md)
- [Contributing](CONTRIBUTING.md)
- [Third-Party Notices](THIRD-PARTY-NOTICES)
- [Code Signing Guide](docs/CODE_SIGNING.md)
- [Microsoft Store Publication Checklist](docs/STORE_PUBLICATION.md)
- [Release Instructions](docs/RELEASE_INSTRUCTIONS.md)
- [Risk Register](RISKS.md)
- [Project Status](STATUS.md)

## Limitations

- **Pre-release and unsigned GitHub installer.** No code signing is configured for the GitHub NSIS installer. Windows 11 Smart App Control may block that installer. Do not expect a stable or production-ready app. The Microsoft Store channel is published for **0.1.1** only (Store-signed by Microsoft; real Windows 11 Store install, Store-managed update text and theme persistence verified 2026-12-31). Version **0.1.2 is not yet built or submitted** to the Store, and the `appx` build/CI/submission for 0.1.2 remain `NOT VERIFIED`.
- **Windows verification is incomplete.** The app is built and verified on Windows 11 x64 and Windows CI for the P0 Java workflows only. Windows 10 is NOT VERIFIED. Real Windows `bedrock_server.exe` runs and real Windows `playitd.exe` claim/login runs are NOT VERIFIED (the owner reached `Waiting for Playit login` with `playitd` v2.1.1; the claim flow added in 0.1.2 still needs a real Windows check, and the `playit.toml` path / MSIX redirection is NOT VERIFIED). Java 8/17 runtime runs on Windows are NOT VERIFIED. Windows `npm run dev` from source is NOT VERIFIED.
- **macOS and Linux desktop builds are not release targets (P2).** They are not built and not tested as releases. Linux is used for development and CI only.
- **Bedrock on Linux is planned for P2.** Bedrock Dedicated Server does not support macOS.
- **Automatic Java runtime download is not included.** Detection and guided official links only.
- **The update check does not install updates and skips pre-releases.** A GitHub pre-release does not appear as an update. The check needs internet access and is limited by GitHub's unauthenticated API rate limit (60 requests per hour per IP).
- **Windows process memory and CPU metrics show `Unavailable`.** Linux `/proc` metrics only. Bedrock player count also shows `Unavailable` (never `0`).
- **Running-server backups and restores are not allowed.** Create and restore backups while the server is stopped or crashed.
- **English only.** The UI has an i18n-ready structure, but no other language is available.
- **Deferred Settings items.** Desktop notifications and log management (log retention) are not available yet; the Settings page says so and has no controls for them. Existing `settings.json` files keep the `notifications` and `logRetentionDays` fields for compatibility.
- **Partners page is an empty placeholder.** No sponsors, affiliate links or partnerships exist.
- **Dependency advisories:** `npm audit --omit=dev` reports 0 runtime vulnerabilities. Full `npm audit` reports dev/build-only findings in the build toolchain (`electron-builder` chain); these packages are not bundled in the app. See [RISKS.md](RISKS.md) R-024.

## License

Apache License 2.0. See [LICENSE](LICENSE).

Third-party notices, including Electron and Chromium notices, are in [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES) and, for packaged builds, `LICENSES.chromium.html` in the installed `resources` folder.

Copyright 2026 CubiDock Contributors.
