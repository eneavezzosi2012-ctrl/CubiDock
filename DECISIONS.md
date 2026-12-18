# CubiDock — Architectural & Tooling Decisions (ADRs)

## ADR-000: Roadmap scope ordering and repository scope clarifications
- **Problem:** The initial spec listed P1 milestones (Bedrock, Playit.gg) before P0 security review and Windows installer/CI, and referenced a website and pending roadmap edits.
- **Choice:** Reorder M6–M9 so P0 security review (M6) and Windows installer/CI (M7) complete and verify P0 before P1 milestones (M8 Bedrock, M9 Networking/Playit.gg & Update check). Keep the website outside this repository.
- **Reasons:** Satisfies `BRIEF.md` ("P1 — after P0 is verified") and avoids deferring security/packaging until late in the project.
- **Trade-offs:** M8–M9 require a short incremental P1 security/license update after M6.
## ADR-001: Keep the BRIEF §3 technology stack
- **Problem:** M1 allows a one-time challenge of the decided stack (Electron + TypeScript, React + Vite, Vitest, Playwright Electron, electron-builder).
- **Alternatives:** Keep the stack; switch to Tauri; switch test runner/packager.
- **Choice:** Keep the decided stack unchanged.
- **Reasons:** Mature Node `child_process` and filesystem APIs fit server process management; Playwright has direct Electron support for real window tests; electron-builder provides the required NSIS installer in M7; one language across main, preload, renderer and tests.
- **Trade-offs:** Larger installer than Tauri. Tauri would need Rust (not installed) and gives no M1 benefit.
- **Migration notes:** Any later stack change needs owner approval and an ADR entry.

## ADR-002: Project-local Node 24.24.0 toolchain
- **Problem:** System Node is v18.19.1 (EOL) and below the required engines of Electron 45, Vite 8 and ESLint 10.
- **Alternatives:** Upgrade system Node (system-wide change); use nvm/fnm installer scripts; pin old tool versions; project-local verified archive.
- **Choice:** Download official `node-v24.24.0-linux-x64.tar.xz` and `SHASUMS256.txt` from nodejs.org, verify SHA-256 (`e18f625c...6dde17`), extract to gitignored `.tooling/node-v24.24.0-linux-x64`, symlink `.tooling/node`, and prepend `.tooling/node/bin` to PATH.
- **Reasons:** No system-wide change, no downloaded install scripts, reproducible and removable, meets all package engines.
- **Trade-offs:** Commands must use the documented PATH prefix; `.tooling/` is machine-local and not committed.
- **Migration notes:** On a new machine or Node update, repeat the download, checksum verification and extraction, then update this ADR, `STATUS.md` and `docs/ENVIRONMENT.md`.

## ADR-003: M1 toolchain, build flow and Electron security baseline
- **Problem:** Need working install/dev/lint/typecheck/test/build scripts and a minimal secure Electron window without feature code.
- **Choice:** Strict TypeScript with separate configs (`tsconfig.node.json` for main/preload/shared, `tsconfig.web.json` for renderer, `tsconfig.test.json` for tests); main/preload compiled by `tsc` to CommonJS in `dist/`; preload has no external imports (standalone CJS for `sandbox: true`); renderer built by Vite to `dist/renderer` with relative asset base; minimal dev launcher (`scripts/dev.mjs`) starts Vite on 127.0.0.1:5173 and Electron; `npm run build` outputs `dist/` bundles only (installer is M7); install = `npm ci`.
- **Security baseline:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; strict CSP in built page (`default-src 'none'; script-src 'self'; ...`); relaxed CSP only for Vite dev server; local content only; no IPC or feature UI in M1.
- **Trade-offs:** Two-step build (tsc + Vite) and a small custom dev launcher instead of extra tooling packages. No HMR yet for main/preload; dev rebuilds main/preload at start.

## ADR-004: M1 direct dependencies, versions and licenses
Recorded 2026-12-16 from installed `node_modules` package metadata. Full dependency/license audit is M6.
- Dependencies: `react@19.3.1` MIT, `react-dom@19.3.1` MIT.
- Dev dependencies: `@eslint/js@10.0.1` MIT; `@playwright/test@1.66.0` Apache-2.0; `@types/node@26.6.12` MIT; `@types/react@19.3.4` MIT; `@types/react-dom@19.3.0` MIT; `@vitejs/plugin-react@6.3.1` MIT; `electron@45.7.0` MIT; `eslint@10.17.0` MIT; `typescript@5.9.3` Apache-2.0; `typescript-eslint@8.76.0` MIT; `vite@8.4.4` MIT; `vitest@5.1.2` MIT.
- `electron-builder` is not installed in M1 (used in M7).

## ADR-005: M1 test strategy and verification boundary
- **Problem:** M1 needs proof that the minimal Electron window opens and closes, using real execution rather than mocks, on a Linux development machine.
- **Choice:** Unit test with Vitest on pure app-info constants (version matches `package.json`, disclaimer exact). Real E2E smoke test with Playwright `_electron.launch` on the built app under Xvfb, with `chromiumSandbox: true`; it asserts the window title, heading, skeleton text, exact disclaimer, absence of `window.require`/`window.process`/`window.cubidock`, and clean window close. `npm run test:e2e` builds first, then runs Playwright.
- **Trade-offs:** E2E runs on Linux Xvfb only. Windows-specific behavior and packaging stay NOT VERIFIED until real Windows (M7). Physical-display visual check is not automated.

## ADR-006: M2 app shell, routing, themes and i18n without new dependencies
- **Problem:** M2 needs working navigation across 8 pages, Light/Dark themes, English strings externalized in resource files, and no extra runtime dependencies.
- **Alternatives:** Add a router library (react-router), an i18n library (i18next), a schema library (zod), a CSS framework.
- **Choice:** Small hand-written hash router (`src/renderer/src/routes.ts`, `router.ts`) using `#/route` hashes so it works with `file://`; CSS variables on `html[data-theme="light"|"dark"]`; English strings in `src/renderer/src/i18n/en.json` with a typed `t(key, params)` helper (simple `{param}` interpolation, `'en'` fallback); no icon library, original inline CSS and text-only navigation.
- **Reasons:** Works offline under `file://` and strict CSP, no dependency/license expansion, easy to test. Hash navigation avoids server-side rewrites.
- **Trade-offs:** Hand-written router has fewer features than a library; only flat client-side routes are supported.

## ADR-007: M2 settings schema and settings store
- **Problem:** Settings must be schema-validated, written atomically, use safe defaults, and recover from corrupted files without silently deleting user data.
- **Choice:** Settings file `settings.json` in Electron `app.getPath('userData')` (on Linux `~/.config/CubiDock/settings.json`; on Windows `%APPDATA%\CubiDock\settings.json`). Schema v1 fields: `schemaVersion: 1`, `theme` (`light` default | `dark`), `defaultServerDirectory` (default `Documents/CubiDock/servers`), `downloadDirectory` (default `Downloads/CubiDock`), `ram: { minRamMb: 512, maxRamMb: 2048 }` (integers 256–65536, min <= max), `notifications: true` (boolean), `logRetentionDays: 14` (integer 1–365), `language: 'en'`. Hand-written strict validators in `src/shared/settings.ts` (unknown keys rejected, POSIX/Windows absolute-path rule, no NUL/control characters). Store in `src/modules/configuration/settings-store.ts`: serialized write queue; atomic write via same-directory temp file (`wx`), `fsync`, then `rename`; on invalid JSON/schema the original is first copied to a unique `settings.corrupt-<timestamp>.json` (using `COPYFILE_EXCL`; `-1`, `-2`, ... suffix on collision) and removed only after the backup succeeds, then safe defaults are loaded with a recovery notice. Directories are validated only; they are not created in M2.
- **Reasons:** No new dependencies, deterministic tests with real temporary directories, no silent data loss.
- **Trade-offs:** Settings are stored in one JSON file; concurrent external edits are not merged (app is the only writer). Windows path rules are unit-tested as pure logic, but real Windows behavior is NOT VERIFIED until M7.

## ADR-008: M2 typed IPC, preload bridge and navigation restriction
- **Problem:** The renderer is untrusted and must use a narrow typed API; production builds must not navigate to arbitrary `file://` URLs.
- **Choice:** Channels in `src/shared/ipc.ts`: `settings:get`, `settings:update`, `dialog:select-directory`. `src/main/ipc.ts` injects dependencies (no runtime electron import), checks the sender (`event.sender` equals the main window webContents and `senderFrame.url` passes the navigation allowlist), validates all payloads in main, and returns safe result unions (`ok`/error code) without raw stack traces or paths. Preload (`src/preload/index.ts`) exposes only `window.cubidock = { settings: { get, update }, dialog: { selectDirectory } }` through `contextBridge`; sandboxed preload cannot require local shared modules, so channel strings are inline and shared imports are type-only. Navigation predicate in `src/main/navigation.ts`: production allows only the exact bundled `renderer/index.html` `file://` URL (same path, empty host, hash allowed); other `file://` paths and other schemes are rejected; dev allows only the Vite dev server origin.
- **Reasons:** Defense in depth: narrow bridge, sender check, strict validation, restrictive navigation, strict CSP unchanged.
- **Trade-offs:** Channel name drift is prevented by a contract unit test plus E2E tests; full audit deferred to M6.
- **Implementation notes (M2):** Settings auto-save controls (theme, notifications, language) update the UI optimistically and revert on save failure; path/numeric fields save on blur or Enter with inline validation errors. Unknown hash routes fall back to Dashboard. Navigation blocking is E2E-tested through main-process `webContents` state and direct DOM checks because Playwright locators wait for a cancelled navigation to finish.

## ADR-009: Installed skill `playwright-best-practices` (dev-only guidance)
- **Problem:** M2 adds substantial real Playwright Electron tests (routing, persistence across restarts, corrupted files, IPC validation, navigation blocking).
- **Choice:** Owner installed the skill locally in `.agents/skills/playwright-best-practices` (no global install, no `-y`). Source: `currents-dev/playwright-best-practices-skill`, pinned commit `0b75b5835a87de1fdd202ba965f3bc5a27738fdf`, SKILL.md v1.2, MIT license (Currents Software Inc., 2026). Inspected: 59 files, all Markdown (SKILL.md + reference docs), no scripts or binaries. Committed `.agents/skills/playwright-best-practices/` and `skills-lock.json` (pins source commit and computed hash) on the milestone branch. Recorded as dev-only test guidance; not bundled in the app and not a runtime dependency.
- **Reasons:** High-popularity, audited Playwright guidance (51.1K installs, skills.sh audits Gen Agent Trust Hub/Socket/Snyk all Pass) with Electron, security and i18n testing references; no executable code.
- **Trade-offs:** Reference docs add repository size; ESLint ignores Markdown, and Vite only builds `src/renderer`, so the skill is never included in `dist/`.

## ADR-010: M3 server registry and storage layout
- **Problem:** CubiDock must remember created Java servers across restarts without overwriting user data, and must never show a server as running unless its process is verified.
- **Choice:** Store the server list in `servers.json` under Electron `userData` (schema v1, serialized atomic writes, corrupt-file backup and recovery like the settings store). Each server keeps its files in its own absolute directory. Server names are unique (case-insensitive for Windows compatibility). Default directory is `<defaultServerDirectory>/<safe-name>`. Each entry stores the validated `javaExecutablePath` so restarts use the intended runtime. Runtime status is never persisted as running; it comes from the live process only.
- **Reasons:** One small validated registry, no hidden metadata inside user server folders, no silent overwrite, deterministic tests with real temporary directories.
- **Trade-offs:** Moving a server folder outside CubiDock is not supported in M3. Windows case-insensitive uniqueness is unit-tested as pure logic; real Windows behavior is NOT VERIFIED until M7.

## ADR-011: M3 Mojang metadata and verified download
- **Problem:** Versions and server jars must come only from official sources and must be verified before use.
- **Choice:** Fetch `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json` in the main process. Allowlist HTTPS hosts: `piston-meta.mojang.com` for manifest/version JSON and `piston-data.mojang.com` plus `launcher.mojang.com` for the server jar. Verify the version JSON bytes against the manifest entry `sha1`. Use `downloads.server {url, sha1, size}` and `javaVersion.majorVersion`. If a release has no `downloads.server` field, return the distinct error `no_server_download` (not `invalid_data`). Download to a `.part` file with progress, enforce the manifest size, verify SHA-1, then rename atomically to `server.jar`. On error, mismatch or cancel, delete `.part`; retry starts cleanly from zero (ROADMAP allows "resumable or cleanly restartable"). No new runtime dependencies; Node built-ins only.
- **Reasons:** Matches the official manifest fields verified on 2026-12-18, avoids invented URLs or versions, keeps the renderer CSP `connect-src 'none'`.
- **Trade-offs:** SHA-1 is weak but is the manifest-provided hash; HTTPS, host allowlist, version JSON hash check and size check add defense in depth. No download resume in M3.

## ADR-012: M3 Java runtime detection and compatibility
- **Problem:** A Minecraft version needs a compatible Java runtime; automatic runtime download is P1.
- **Choice:** Detect candidates from `JAVA_HOME`, `PATH`, Linux `/usr/lib/jvm/*/bin/java`, and Windows common install folders (pure logic; Windows NOT VERIFIED). Run `<java> -version` with an argument array, `shell: false`, and a timeout; parse the version. Also allow manual selection via Browse… for a `java` executable, validated by running `<chosen> -version` before accepting. Auto-select a detected runtime whose major matches `requiredMajor` when available. `detectedMajor < requiredMajor` is incompatible (block install, show guided instructions with official links). `detectedMajor > requiredMajor` is allowed with a clear warning. Store the chosen `javaExecutablePath` per server in `servers.json`.
- **Reasons:** Uses the version metadata's required Java version, avoids guessing, keeps the runtime choice explicit and reproducible.
- **Trade-offs:** Java 8/17 compatibility paths are unit-tested only on this host (only Java 25 and 21 are installed).

## ADR-013: M3 server lifecycle and quit behavior
- **Problem:** Servers must run as real OS processes with verified status, graceful stop, crash detection and cleanup.
- **Choice:** Spawn Java with an argument array (`-Xms… -Xmx… -jar server.jar nogui`), `shell: false`, `cwd` = server directory, and a separate process group on POSIX for tree termination. Status is "running" only after spawn succeeds and the process is alive. Stop writes `stop\n` to stdin, waits 30 seconds (configurable/injectable for tests), then terminates the process tree. Restart = stop then start. Unexpected exit is reported as crashed. Spawn errors are reported as startup errors. On app quit, stop all running/starting servers gracefully before exiting, with a guard against recursive quit events. Windows tree termination uses `taskkill /pid <pid> /T /F` with an argument array; Windows behavior is NOT VERIFIED on this Linux host.
- **Reasons:** Real process state, graceful Minecraft shutdown first, bounded wait, no shell injection, no orphan processes.
- **Trade-offs:** Quit can wait up to the stop timeout per server. Windows process-tree behavior needs real Windows verification in M7.

## ADR-014: M3 wizard, version filter, EULA gate and external links
- **Problem:** The creation wizard must validate all inputs, require explicit EULA acceptance, and open only official links safely.
- **Choice:** Show only `type: "release"` versions from the manifest, with the latest stable highlighted. RAM uses one "Max RAM (MB)" field (pre-filled from `settings.ram.maxRamMb`; `-Xms` from `settings.ram.minRamMb` capped at the server max; validated 256–65536). Extra `server.properties` fields: `motd`, `online-mode`, `pvp`, `view-distance`, `white-list` with strict validation and defaults. Target directory must be an absolute path and must not be an existing non-empty directory. `servers:install` in main IPC rejects requests unless `eulaAccepted === true`; `eula.txt` with `eula=true` is written only after that. External links (`https://aka.ms/MinecraftEULA`, `https://adoptium.net/`, `https://www.java.com/en/download/`) open through `shell.openExternal` only after a strict HTTPS allowlist check in the main process; the renderer never passes arbitrary URLs.
- **Reasons:** Explicit user action for the EULA, no overwrite of user data, no arbitrary URL opening from the renderer.
- **Trade-offs:** The EULA page itself timed out from `curl` on this host on 2026-12-18; only the redirect target was verified. The app shows the official link.

## ADR-015: M4 scope extension — safe server deletion (owner-approved)
- **Problem:** Users need a way to remove a server from CubiDock. Deleting server folders without controls could destroy user worlds and files, and removing only the list entry could surprise users who expect files to be deleted.
- **Owner decision (2026-12-18):** Add safe server deletion as a controlled M4 scope extension, in addition to all `ROADMAP.md` M4 acceptance criteria.
- **Choice:**
  - Allowed only when the server status is `stopped` or `crashed`. Blocked while `starting`, `running` or `stopping`. Enforced in main, not only in the UI.
  - The user must choose explicitly: (a) remove the server from CubiDock's list only (disk files stay intact) or (b) remove it and delete the server directory from disk.
  - Both choices need explicit confirmation. Choice (b) also requires typing the exact server name in the UI; the main handler requires `confirmed === true` and `deleteFiles === true` for disk deletion.
  - Disk deletion uses strict path safety: only the registered server directory from `servers.json`; absolute and canonical path; the directory must not be a symlink and its `realpath` must equal the resolved path; refuse filesystem root, home directory, any ancestor of home, well-known system directories, the default server/download/userData directories and direct children of the filesystem root. Recursive deletion uses a custom walker that unlinks symlinks without following them, so external targets are never touched.
  - If the registered directory is already missing, disk deletion removes the registry entry and reports that the folder was already missing.
  - The runtime marks the server as deleting so a concurrent start cannot spawn a process during deletion.
- **Reasons:** Never silently delete user files; predictable choice for the user; defense in depth against a compromised renderer or a forged path; satisfies the owner's scope extension and `BRIEF.md` non-negotiable 7.
- **Trade-offs:** Extra UI and IPC surface; Windows delete/symlink behavior is unit-tested as pure logic only and remains NOT VERIFIED until M7 (Linux host).

## ADR-016: M4 path-safety model, file manager limits and critical files
- **Problem:** The file manager must not give access outside the server directory, and destructive edits must be controlled.
- **Owner answers (2026-12-18):** Critical files `server.jar`, `eula.txt` and `server.properties` are protected from edit and delete in the generic file manager (`server.properties` shows a message that points to the Configuration tab). Editable types: `.txt`, `.properties`, `.json`, `.yml`, `.yaml`, `.conf`, `.cfg`, `.log`, `.mcfunction`, `.md`. Max read/edit size 256 KiB; max 2000 listed entries. File manager scope: browse, view/edit/save allowed text files, delete single files or empty folders only (non-empty folders refused). Normal text Save has no extra confirmation; deletion requires an explicit confirmation dialog and `confirmed === true` in main. No create, rename, upload, download or move.
- **Choice:** All paths are relative to the registered server directory. Main rejects NUL/control characters, `..` segments, absolute paths, drive paths, UNC paths and Windows device names before filesystem access, resolves existing parents/targets with `realpath` and checks containment, refuses symlinks in the path, enforces the extension allowlist and size limit, and writes files atomically with a same-directory temp file, `fsync` and rename without overwriting through symlinks. Listings never follow symlinks and mark them as symlinks.
- **Reasons:** Defense in depth, no new dependencies (Node built-ins only), deterministic tests with real temp files and symlinks.
- **Trade-offs:** Windows device names, UNC and drive rules are pure logic and unit-tested only; real Windows filesystem behavior is NOT VERIFIED.

## ADR-017: M4 console, config editor and open-directory design
- **Problem:** Each server needs a real-time console with timestamped output, correct command routing and log export; `server.properties` needs a validated editor; the OS file manager must open the server directory safely.
- **Owner answers (2026-12-18):** 2000-line ring buffer per server; main records ISO timestamps, UI and export show local `HH:mm:ss`; `stderr` lines styled as errors; system lines for start/stop/crash/command errors; command input enabled only when status is `running`; log export uses a native Save dialog with default `<server>-console-<timestamp>.log` in the download directory; Clear view clears only the UI view. Config editor: structured fields for the 10 known keys, preserve unknown keys/comments, invalid-configuration banner with line numbers, Save disabled while values are invalid, structural errors exist, or `server.properties` is missing, and saving is blocked unless the server is `stopped` or `crashed`. UI: route `#/servers/<id>` with tabs Console / Files / Configuration, Open server directory and Delete actions, links from My Servers cards, sidebar keeps its 8 items and highlights My Servers.
- **Choice:** `src/modules/logging/console-hub.ts` keeps the bounded per-server buffer in main and broadcasts new lines on `servers:console-line`; commands go through the runtime to the target server's stdin with single-line validation; output is tagged `stdout`/`stderr` in `lifecycle.ts`. `server.properties` is parsed and validated in a dedicated module using the existing validators, preserving comments and unknown keys. `servers:open-directory` validates a registered server id and calls Electron `shell.openPath` on its directory after an existence check.
- **Reasons:** Real data only, clear error display, no shell string concatenation, no new dependencies.
- **Trade-offs:** Native Save dialog and real OS file-manager opening cannot be automated in headless E2E (handlers are unit-tested with injected dependencies; owner manual check needed). Windows behavior is NOT VERIFIED.

## M3 implementation notes
- Owner answers Q1–Q9 and the extra constraints were applied as written in `STATUS.md` ("Owner answers applied (M3)").
- Verified endpoints and fields (2026-12-18): `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json` (manifest `latest` and `versions[]` with `sha1`), version JSON `downloads.server {url, sha1, size}` and `javaVersion.majorVersion`. Latest release at test time: 26.4.1 requiring Java 25; real E2E installed and ran it with OpenJDK 25.0.5.1 on Linux/Xvfb.
- No new runtime or dev dependencies were added in M3. `test:integration` uses a new Vitest config (`vitest.integration.config.mts`) and real local files/processes/network.
- External links use a link id (`eula`, `adoptium`, `java`) mapped in main to exact allowlisted HTTPS URLs (`src/main/external-links.ts`); the renderer never sends URLs.
- Real Java fixture (small Java program compiled with `javac` into a jar in test temp dirs) covers lifecycle integration and My Servers E2E without network; the official-server E2E is separate in `tests/e2e/real-java-server.spec.ts`.
- Owner manual testing on 2026-12-18 found that older releases fail metadata validation because their `downloads.server.url` uses `launcher.mojang.com`. A read-only check of all 105 release entries in `version_manifest_v2.json` on 2026-12-18 found 67 on `piston-data.mojang.com`, 32 on `launcher.mojang.com` (`1.2.5`–`1.8.9`), and 6 without `downloads.server` (`1.0`, `1.1`, `1.2.1`–`1.2.4`); recorded in `COMPATIBILITY.md`. `ALLOWED_DOWNLOAD_HOSTS` now includes both verified hosts, missing `downloads.server` returns `no_server_download`, and Step 4 shows separate messages for `no_server_download`, `unsupported_host`, `invalid_data` and `hash_mismatch` instead of blaming the internet connection. My Servers cards and the wizard completion summary show the local connection address `localhost:<port> (Port <port>)` from the server record; no public/remote IP is shown (M9). The Online mode checkbox keeps default `true` and shows helper text about official account verification and `online-mode=false` (offline/local play).
- Windows paths, Windows Java folders and `taskkill` process-tree termination remain explicitly NOT VERIFIED on this Linux host.
