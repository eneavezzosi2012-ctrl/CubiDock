# CubiDock — Architecture Summary (M3)

Date: 2026-12-18. M3 adds official Minecraft Java version metadata, verified server download, Java runtime detection, a 5-step creation wizard, a persistent server registry, real process lifecycle management, and real My Servers and Dashboard views. Console, file manager, configuration editor, backups and monitoring remain future milestones (honest "not available yet" placeholders for Backups and Networking).

## Stack
- Electron 45.7.0 + TypeScript 5.9.3 (strict mode)
- Renderer: React 19 + Vite 8
- Unit tests: Vitest 5; integration tests: Vitest 5 (`vitest.integration.config.mts`)
- End-to-end tests: Playwright 1.66 Electron driver
- Packaging: electron-builder NSIS installer planned for M7 (not installed yet)
- No new runtime dependencies in M2 or M3 (no router, schema, i18n or icon library; Node built-ins only for network, crypto and processes)

## Source layout
- `src/main/`: Electron main process. `index.ts` creates the settings store, server store and server runtime, registers IPC handlers before opening the main window, blocks `will-navigate`, `will-redirect` and new windows, and stops running servers gracefully on quit (with a recursive-quit guard). `ipc.ts` registers all typed IPC handlers with injectable dependencies; `navigation.ts` holds the pure navigation allowlist; `external-links.ts` holds the strict HTTPS allowlist for official links.
- `src/preload/`: standalone CommonJS preload exposing only `window.cubidock` through `contextBridge`. Namespaces: `settings`, `dialog` (`selectDirectory`, `selectFile`), `versions` (`list`, `details`), `java` (`detect`, `validate`), `servers` (`list`, `install`, `start`, `stop`, `restart`, `onInstallProgress`, `onStatusChanged`), `links` (`open`). Channel names are inline and shared imports are type-only, so the sandboxed preload has no local `require()` calls.
- `src/renderer/`: React + Vite UI. Hash router (`routes.ts`, `router.ts`), sidebar with 8 routes. Pages: `DashboardPage` (real total/running/stopped counts), `ServersPage` (real cards with Start/Stop/Restart and live status), `CreateServerPage` (5-step wizard: Edition, Version, Configuration, Installation, Completion), `SettingsPage`, `AboutPage`, `PartnersPage`, honest placeholders for `BackupsPage` and `NetworkingPage` (via `NotAvailablePage`). `useServers.ts` loads `servers:list` and subscribes to `servers:status-changed`. `i18n/en.json` holds all user-facing strings.
- `src/shared/`: `app-info.ts`, `settings.ts`, `ipc.ts`, `java.ts` (Java version parsing, compatibility, official link IDs), `servers.ts` (input validation, safe directory slug, `server.properties` serialization), `server-registry.ts` (registry schema and validation), `minecraft.ts` (version/summary/details types), `server-runtime.ts` (runtime status, lifecycle result, install progress and error types).
- `src/modules/configuration/settings-store.ts`: serialized atomic settings store (M2).
- `src/modules/java-runtime/detection.ts`: Java candidate discovery (`JAVA_HOME`, `PATH`, `/usr/lib/jvm`, Windows vendor folders as pure logic), `java -version` parsing via `spawn` argument arrays (`shell: false`, timeout), and manual executable validation by running `<chosen> -version`.
- `src/modules/server-management/`:
  - `mojang-metadata.ts`: fetches `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json`, validates shape, host allowlist (`piston-meta.mojang.com`; server downloads on `piston-data.mojang.com` and `launcher.mojang.com`), HTTPS, no credentials/custom ports, and verifies version JSON SHA-1 against the manifest entry. Returns release-only version list, latest release flag, server download `{url, sha1, size}`, and `javaVersion.majorVersion`. A release without `downloads.server` returns `no_server_download`; a non-allowlisted server URL returns `unsupported_host`.
  - `hash.ts`: SHA-1 helper.
  - `download.ts`: streaming download to `server.jar.part` with progress, size enforcement, SHA-1 verification, atomic rename to `server.jar`, clean restart on failure/cancel (partial file deleted), never overwrites an existing `server.jar`.
  - `server-store.ts`: `servers.json` in Electron `userData` (schema v1, serialized atomic writes, corrupt-file backup and recovery, unique ids, case-insensitive names, duplicate directory checks). Runtime status is never stored.
  - `install.ts`: validates inputs and EULA flag (`eulaAccepted === true`), verifies Java compatibility, refuses existing non-empty directories, creates directories, downloads and verifies `server.jar`, writes `server.properties` and `eula.txt` (`eula=true` only after explicit acceptance), registers the server, and cleans up only files/directories it created on failure.
  - `lifecycle.ts`: spawns Java with `-Xms<min>M -Xmx<max>M -jar server.jar nogui`, `shell: false`, `cwd` = server directory, separate process group on POSIX. Status is `running` only after the `spawn` event and while the process is alive. Stop writes `stop\n` to stdin, waits the stop timeout (30 s default, injectable), then terminates the process tree (POSIX process group SIGTERM then SIGKILL; Windows `taskkill /pid <pid> /T /F` as pure logic, NOT VERIFIED). Detects crashed/unexpected exits, startup errors, collects a bounded output tail, and supports `shutdownAll()` on quit.
- `tests/unit/`: Vitest unit tests (validation, Java parsing/compatibility, metadata parsing/fetch with injected fetch, registry store, lifecycle state machine with fake spawn, IPC handlers, preload contract, external-link allowlist, i18n, navigation, settings, app-info).
- `tests/integration/`: Vitest integration tests with real files/processes/network: official Mojang metadata fetch, real Java detection, local HTTP download success/hash mismatch/truncation/cancel, installer with temp dirs and EULA gate, real Java fixture jar process lifecycle (graceful stop, crash, timeout tree kill, restart, shutdownAll).
- `tests/e2e/`: Playwright Electron tests under Xvfb: app shell, wizard UI, servers/dashboard with a real Java fixture process, real official Minecraft 26.4.1 server install/start/stop/quit, IPC security, settings persistence.
- `scripts/dev.mjs`: dev launcher that builds main/preload with `tsc`, starts Vite on `127.0.0.1:5173`, and spawns Electron.

## Server storage and flow
- Server registry: `servers.json` under Electron `userData` (`~/.config/CubiDock/servers.json` on Linux, `%APPDATA%\CubiDock\servers.json` on Windows). Each record stores id, name, edition (`java`), release version id, absolute directory, validated `javaExecutablePath`, RAM min/max, max players, game mode, difficulty, world name, port, MOTD, online mode, PvP, view distance, white list, and creation time. Duplicate names are rejected case-insensitively; duplicate directories are rejected case-insensitively on Windows and exactly on POSIX.
- Each server keeps `server.jar`, `server.properties`, `eula.txt` and game files in its own directory. The wizard default directory is `<settings.defaultServerDirectory>/<safe-name>`. Existing non-empty directories are refused.
- Wizard Configuration validates all fields with shared validators (`256–65536` MB RAM, port `1–65535`, max players `1–1000`, view distance `3–32`, safe world name, absolute path, MOTD limits, strict booleans). Max RAM pre-fills from `settings.ram.maxRamMb`; `-Xms` is `min(settings.ram.minRamMb, serverMaxRamMb)`.
- Installation step fetches version details (`javaVersion.majorVersion`) and detected Java runtimes. Auto-select prefers a runtime with the exact required major; `detected < required` blocks install with guided official links; `detected > required` allows with a clear warning. Manual Browse… selects a `java` executable validated by running `<chosen> -version`. The chosen `javaExecutablePath` is stored per server.
- Install progress is sent from main to the trusted window on `servers:install-progress`; `servers:install` rejects requests unless `eulaAccepted === true`.
- Lifecycle actions (`servers:start`, `servers:stop`, `servers:restart`) validate the server id and run against the real process manager. Status changes are pushed on `servers:status-changed`; My Servers and Dashboard update live.
- On app quit (`before-quit`), all running/starting servers are stopped gracefully (stdin `stop`, timeout, tree termination) before the app exits; a guard prevents recursive quit handling.

## IPC and security baseline
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- Strict production CSP unchanged: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`. All network access happens in the main process.
- New windows are denied; `will-navigate` and `will-redirect` block everything except the exact bundled `file://` renderer URL (or the Vite dev origin in dev).
- IPC checks sender identity, frame URL against the navigation allowlist, argument count and payload shape in main, and returns safe `ok`/error unions without paths or stack traces.
- `versions:list`/`versions:details` only fetch official Mojang hosts over HTTPS without redirects; version JSON is hash-checked against the manifest.
- `links:open` accepts only a link id (`eula`, `adoptium`, `java`), maps it to an official HTTPS URL, re-checks a strict exact-match allowlist, and calls `shell.openExternal`. The renderer cannot pass arbitrary URLs.
- Preload stays standalone (only `require("electron")`) and contract-tested; event subscriptions use inline channel strings.

## Build and run flow
- `npm ci`: installs pinned dependencies from `package-lock.json` (use the project-local Node 24.24.0 PATH prefix).
- `npm run dev`: builds main/preload, starts Vite dev server, opens Electron window.
- `npm run build`: `tsc -p tsconfig.node.json` emits `dist/main`, `dist/preload`, `dist/shared`, `dist/modules`; `vite build` emits `dist/renderer`. No installer in M3 (M7).
- `npm run typecheck`: strict checks for node, web and test/config TypeScript configs.
- `npm run lint`: ESLint 10 flat config with typescript-eslint recommended.
- `npm test`: Vitest unit tests (`tests/unit`).
- `npm run test:integration`: Vitest integration tests (`tests/integration`, real files/processes/network; requires Java/javac on the host).
- `npm run test:e2e`: builds and runs Playwright Electron tests (`tests/e2e`; use `xvfb-run -a` on this headless Linux environment; real-java-server spec needs network and Java 25).

## Known limitations
- Backups and Networking remain honest placeholders. Dashboard has real counts only (no recent activity or monitoring yet; M5).
- No console, file manager or configuration editor yet (M4).
- No server delete/rename/edit after creation in M3.
- Windows paths, Windows Java vendor detection, Windows `taskkill` tree termination and Windows dialogs/screens are NOT VERIFIED (Linux host only).
- Java 8 and 17 compatibility paths are unit-tested only; the host has OpenJDK 25 and 21 only.
- Only release versions from the manifest are shown; snapshots/old versions are not listed.
- Download failure recovery is cleanly restartable (partial `.part` deleted, retry starts over); resumable downloads are not implemented.
- The EULA page at `minecraft.net` timed out from `curl` on this host on 2026-12-18; only the `aka.ms` redirect target was verified. The app opens it in the user's browser via the allowlisted link.
- The real-server E2E test depends on the internet and on Java 25 being installed; offline runs report failure rather than passing.
- Linux/Xvfb test results do not verify Windows behavior or packaging; Windows is NOT VERIFIED.
- `npm run dev` rebuilds main/preload at start only (no main/preload watch/HMR).
- Electron binary download happens lazily on first `require('electron')`, not during `npm ci`.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7).

## Open questions
- None blocking M3. Future product decisions follow the "Questions for owner" process in `STATUS.md`.
