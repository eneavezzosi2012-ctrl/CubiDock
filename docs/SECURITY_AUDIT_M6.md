# CubiDock — Security Audit (Milestone 6)

Date: 2026-12-20. Branch: `milestone/m6-security-hardening` (from `main` at tag `m5-done`). Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; Node v24.24.0 / npm 11.21.3 (project-local `.tooling/node`); Electron 45.7.0; Playwright 1.66; OpenJDK 25.0.5.1 and 21.

Scope: P0 application as implemented through M5 (main process, preload, renderer, shared modules, filesystem/backup/process/network code, tests, dependencies and licenses). Companion documents: `docs/THREAT_MODEL.md`, `THIRD-PARTY-NOTICES`, `RISKS.md`, `docs/ARCHITECTURE.md`. No new dependencies, no package version changes, no new skills, no `npm audit fix` (owner Q5).

## 1. Method and baseline

- Read the main/preload/shared/module sources and the full M6 diff; run static checks (IPC handler coverage, preload `require(`, `shell: true`, dangerous renderer sinks, console calls, CSP).
- Run the automated P0 suite (unit, integration, build, E2E) and the dependency audit; run read-only Node scripts over `package-lock.json` and installed `node_modules` for the license inventory.
- Severity scale: **High** (critical, blocks P0 packaging), **Medium** (should fix in M6), **Low** (document or fix), **Accepted** (residual risk with owner decision or documented compensating controls).

## 2. Area audits

### 2.1 IPC, preload, navigation and CSP (Step 3)

Results:
- 29 `ipcMain.handle` registrations in `src/main/ipc.ts`; 29 `isTrustedSender(event)` checks. Every handler validates sender, frame URL, argument count and strict payload keys; responses are safe `ok`/error unions.
- Sender check gaps found and fixed: it compared only `event.sender` and frame URL, not the frame identity of the trusted window's main frame (F-03). Also `backups:delete` had no busy gate (F-01, owner Q1), and generic `files:save`/`files:delete` could run during an active backup/restore lock (F-04).
- Navigation: `will-navigate`, `will-redirect` and new-window handlers block everything except the exact bundled renderer URL (or Vite dev origin); `frame-src 'none'`, no iframes in the renderer.
- CSP: production `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`; dev adds `'unsafe-inline'` scripts/styles and `ws://127.0.0.1:5173` only (Vite HMR, dev server on loopback). Production CSP is applied to built files.
- Preload `src/preload/index.ts` has only a comment mentioning `require(` and imports `electron` (emitted `require("electron")`); shared imports are type-only; channel names are inline strings. Compiled `dist/preload/index.js` verified after build in Step 12.
- Renderer static search: no `dangerouslySetInnerHTML`, `innerHTML` or `eval(`; UI renders server/console data as React text nodes. BrowserWindow uses `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`; external links go through `links:open` (link id → exact HTTPS allowlist → `shell.openExternal`).
- `window.open`/new windows denied; Electron sandbox enabled in E2E (`chromiumSandbox: true`).

Fixes applied:
- `src/main/ipc.ts`: `isTrustedSender` now also requires `event.senderFrame === trusted.mainFrame` (with a guarded `trusted.mainFrame` read; non-main-frame and destroyed frames rejected). Unit test sends a same-URL event from a different frame object and expects `forbidden`; `tests/unit/ipc.test.ts` harness gives the trusted sender a `mainFrame` and uses it for valid events. E2E suite verifies real Electron main-frame calls still work.
- `src/main/ipc.ts`: `backups:delete` returns `{ ok: false, error: { code: 'busy' } }` while `runtime.isServerBusy(serverId)` is true (F-01, Q1).
- `src/main/ipc.ts`, `src/shared/file-manager.ts`, `src/renderer/src/i18n/en.json`: `files:save` and `files:delete` return `busy` while the per-server lock is held (F-04); `'busy'` added to `FileManagerErrorCode` and `serverDetail.files.errors.busy` added to English strings (existing UI error mapping shows it).
- Tests: `tests/unit/ipc.test.ts` (non-main-frame rejection; busy assertions for backupsDelete/filesSave/filesDelete while locked), `tests/integration/backup-concurrency.test.ts` (real IPC + real runtime lock returns `busy` for those three handlers and releases afterwards).

### 2.2 Filesystem and path safety (Step 4)

Results:
- File manager and config editor already used relative-path validation, `realpath` containment, symlink refusal, `O_NOFOLLOW`, atomic temp+fsync+rename and size/entry limits. The backup subsystem read source files and archives with path-based streams/`readFile` after a separate `lstat`, leaving a check-then-open race (F-02).
- `server.jar` was checked with `access()` before spawn, which follows symlinks (F-05).
- Download `.part` file used `createWriteStream(partPath, { flags: 'w' })`, which follows a pre-existing symlink at the predictable `.part` path (F-06).

Fixes applied:
- `src/modules/backups/archive.ts`: `openSourceFileNoFollow` opens with `O_RDONLY | O_NOFOLLOW` (throws `unsupported_entry` on `ELOOP`, `io` otherwise); `hashFileSha256` and `scanBackupSourceFile` hash/scan through the opened handle with `fstat` regular-file checks, bounded 64 KiB buffer loops and read-size consistency checks; handle closed in `finally`.
- `src/modules/backups/tar.ts`: `tarChunks` reads source files via `open(O_NOFOLLOW)` + `fstat` + bounded read loop (size mismatch → `io`); `readTarGzArchive` opens the archive with `O_NOFOLLOW` and streams from the handle (`autoClose: true`).
- `src/modules/backups/backup-service.ts`: `readWorldDirectoryName` reads `server.properties` via `open(O_NOFOLLOW)` + `fstat` regular-file/size checks + `handle.readFile()` (symlink → `unsupported_file`, missing → fallback `world`, other → `io`).
- `src/modules/server-management/lifecycle.ts`: start/restart uses `lstat` on `server.jar` and refuses missing, symlinked or non-regular files with `missing_jar` before spawning.
- `src/modules/server-management/download.ts`: `server.jar.part` is opened with `O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW` (0600). If it exists, `lstat` refuses symlinks/non-regular files (`io`); a stale regular `.part` is removed and recreated exclusively. Writes use `fileHandle.write` with short-write detection and `fileHandle.sync`; the handle is closed before `rename`; cleanup unlinks the `.part`.
- Limits retained: 256 KiB text edit limit, 2000-entry list, protected files (`server.jar`, `eula.txt`, `server.properties`) and protected `backups/` directory, delete confirmation/status/name gates, strict tar limits and decompression cap.
- Tests added: `tests/unit/backup-archive.test.ts` (symlinked source refused in scan/hash/tar write; `O_NOFOLLOW` tests), `tests/integration/backup-service.test.ts` (symlinked `server.properties` refused), `tests/integration/download.test.ts` (symlinked `.part` refused; stale regular `.part` replaced), `tests/unit/lifecycle.test.ts` (symlinked `server.jar` refused).

Residual: `O_NOFOLLOW` is a fallback no-op where Node does not expose it (Windows); Windows symlink/device/UNC behavior is unit-tested only and **NOT VERIFIED**.

### 2.3 Process execution review (Step 5)

Results:
- All spawns use argument arrays and `shell: false`: `src/modules/server-management/lifecycle.ts` (`spawn(javaExecutablePath, ['-Xms...', '-Xmx...', '-jar', 'server.jar', 'nogui'], ...)`, `cwd` = registered server directory, POSIX detached process group; Windows `taskkill /pid <pid> /T /F` with argument array as pure logic) and `src/modules/java-runtime/detection.ts` (`-version` probes with timeout). Static search: no `shell: true` anywhere in `src/`.
- User input never forms a shell string. Console commands are validated as single-line text and written to stdin of a running server only; server ids are validated against the registry.
- No secrets or tokens are passed in process arguments or environment variables (inherited environment only).
- New control: `server.jar` regular non-symlink check via `lstat` before spawn (F-05).
- New control: console output line length capped at 16,384 characters (F-07). Complete overlong lines get a ` [truncated]` suffix; a newline-less overflow is emitted truncated and the buffer is cleared; tail remains 100 lines; main ring buffer remains 2000 lines.
- Windows `taskkill` tree kill, Windows Java vendor discovery and Windows process behavior remain **NOT VERIFIED**.

### 2.4 Download verification review and SHA-1 (Step 6)

Results:
- `mojang-metadata.ts`: HTTPS only, exact host allowlist (`piston-meta.mojang.com`; server downloads on `piston-data.mojang.com` / `launcher.mojang.com`), no credentials or custom ports, `redirect: 'error'`, shape validation, version JSON SHA-1 verified against the manifest, Content-Length/size caps and timeouts; missing `downloads.server` → `no_server_download`; non-allowlisted server host → `unsupported_host`.
- `download.ts`: size cap during streaming against manifest size (`size_mismatch`), incremental SHA-1 compared with manifest SHA-1 (`hash_mismatch`), no overwrite of an existing `server.jar` (`exists`), `.part` removed on any failure/cancel/timeout, atomic rename after handle close and sync. New `.part` exclusive-create/`O_NOFOLLOW` handling (F-06).
- `hash.ts`: SHA-1 helper used only for Mojang manifest/version/server hashes.
- Owner Q6: SHA-1 is kept and documented as an accepted residual risk in `docs/THREAT_MODEL.md` and updated `RISKS.md` R-012, with compensating controls (HTTPS, strict host allowlist, `redirect: 'error'`, no credentials/custom ports, size checks, hash verified before atomic rename).
- Real official-server E2E (M3/M5) already verifies download + SHA-1 + install of the official 26.4.1 server on this host.

### 2.5 Logging and error review (Step 7)

Results:
- No secrets, tokens, credentials or API keys exist in the P0 app; no telemetry, accounts or cloud services.
- Main-process `console.log`/`console.error` calls are limited to startup messages (`src/main/index.ts`: `[cubidock] main window ready`, `[cubidock] Failed to load main window:`, dev Vite ready message). No server output or user data is logged by the app itself.
- Console buffer/export contains only server stdout/stderr/system lines already visible to the user; no environment dump.
- IPC errors return stable codes/messages without stack traces or arbitrary paths (Save dialog export returns the user-selected path, which the user chose).
- Store files (`settings.json`, `servers.json`, `activity.json`) preserve corrupt files locally and show recovery notices; no upload.
- No changes were needed for logging; no findings.

### 2.6 Dependency vulnerability audit (Step 8)

Commands run 2026-12-20 (project-local npm from `.tooling/node/bin`):

- `npm audit --omit=dev --json` → exit 0, **0 vulnerabilities** (0 info/low/moderate/high/critical).
- `npm audit --json` → exit 0, **0 vulnerabilities** (0 info/low/moderate/high/critical).
- `package.json` and `package-lock.json` are unchanged in M6 (`git diff main..HEAD -- package.json package-lock.json` empty); no `npm audit fix` was run (owner Q5).
- No advisory appeared; no stop-and-ask was triggered.
- Re-audit due in M7 (packaging) and M9 (P1 additions), and whenever an advisory appears.

### 2.7 License audit and `THIRD-PARTY-NOTICES` (Step 9)

Read-only Node scripts over `package-lock.json` and installed `node_modules` (2026-12-20):

- `package-lock.json`: **175** package entries = **3** runtime/prod (`react@19.3.1`, `react-dom@19.3.1`, `scheduler@0.28.0`, all MIT) + **172** dev entries (lockfile `dev` flag).
- Installed Linux `node_modules`: **148** package paths (143 top-level names + 5 nested duplicate installs). The other **27** locked entries are optional platform-specific packages not installed on Linux: 15 `@rolldown/binding-*` binaries, 10 `lightningcss-*` binaries, `fsevents@2.3.3` (macOS) and `napi-windows-process-start-time@0.1.0` (Windows).
- License distribution across the 175 lock entries: MIT 128 (3 runtime + 1 Electron + 124 dev), Apache-2.0 19, BlueOak-1.0.0 3, BSD-2-Clause 5, BSD-3-Clause 2, ISC 6, MPL-2.0 12. No GPL/AGPL/LGPL/proprietary package in the lockfile.
- Electron 45.7.0 is declared in `devDependencies` but is redistributed: classified in Section A (runtime) of `THIRD-PARTY-NOTICES`. Its `LICENSES.chromium.html` (~5.6 MB) is not bundled in this draft and **must ship with M7 packages**; Electron's MIT text and the React/React DOM/Scheduler MIT text are included.
- `lightningcss` / `lightningcss-linux-x64-gnu` (MPL-2.0, 12 lock entries with platform binaries) are a dev/build-only Vite tool; not bundled into `dist/` or the app; kept per owner Q2 and documented in `THIRD-PARTY-NOTICES` with the MPL-2.0 note.
- Deliverable: `THIRD-PARTY-NOTICES` (no extension) draft with Sections A (runtime/redistributed) and B (dev/build-only, grouped by license with exact `name@version`), MIT/Electron license texts, Chromium notice requirement, Apache-2.0 compatibility assessment (technical, not legal advice) and verification notes. A script check compares every Section B entry and version to the lockfile.
- `RISKS.md` R-007 updated with the audit result.

## 3. Findings and triage

| ID | Severity | Finding | Status | Evidence |
| --- | --- | --- | --- | --- |
| F-01 | Medium | `backups:delete` not blocked during an active backup/restore lock | **FIXED** (owner Q1) | `ipc.ts` busy gate; unit `ipc` + integration `backup-concurrency` busy assertions |
| F-02 | Medium | Backup source/config/archive reads used path-based streams after `lstat` (TOCTOU symlink swap) | **FIXED** | `archive.ts`, `tar.ts`, `backup-service.ts` `O_NOFOLLOW` + handle `fstat`; unit/integration symlink tests |
| F-03 | Medium | IPC sender validation did not check main-frame identity | **FIXED** | `ipc.ts` `event.senderFrame === trusted.mainFrame`; unit non-main-frame rejection test; E2E main-frame calls pass |
| F-04 | Medium | `files:save`/`files:delete` allowed during an active backup/restore lock | **FIXED** | `ipc.ts` busy gate; `'busy'` error code + i18n; unit/integration tests |
| F-05 | Medium | Start/restart accepted a symlinked or non-regular `server.jar` (`access`) | **FIXED** | `lifecycle.ts` `lstat` regular non-symlink check; unit test |
| F-06 | Medium | Download `.part` opened with `createWriteStream` followed a pre-existing symlink / non-exclusive write | **FIXED** | `download.ts` `O_CREAT|O_EXCL|O_NOFOLLOW`, `lstat` check, handle write/sync/close before rename; integration tests |
| F-07 | Medium | Unbounded console line buffer (newline-less output) and unbounded line length | **FIXED** | `lifecycle.ts` 16,384-char line cap + overflow flush; unit test |
| F-08 | Low | `docs/ARCHITECTURE.md` said console export used "exclusive create"; implementation uses `writeFile` | **FIXED (docs)** (owner Q4) | `docs/ARCHITECTURE.md` and `RISKS.md` R-018 aligned with `writeFile` + native Save dialog overwrite |
| R-A | Accepted | Mojang SHA-1 (weak hash) for metadata/server jar verification | **ACCEPTED** (owner Q6) | `docs/THREAT_MODEL.md`, `RISKS.md` R-012 |
| R-B | Accepted | Metadata body read via `arrayBuffer()` after Content-Length check/cap | **ACCEPTED** (low) | `docs/THREAT_MODEL.md` residual risks |
| R-C | Accepted | `userData` files read via `readFile` then validated | **ACCEPTED** (low) | `docs/THREAT_MODEL.md` residual risks |
| R-D | Accepted | Install target directory `stat` follows a user-selected directory symlink | **ACCEPTED** (low) | `docs/THREAT_MODEL.md` residual risks |
| R-E | Accepted | Dev CSP allows `'unsafe-inline'` and Vite WebSocket (dev only) | **ACCEPTED** (dev only) | `vite.config.mts`; production CSP strict |
| R-F | Accepted | `java:validate` runs user-chosen executable with `-version` | **ACCEPTED** (M3 Q3) | `detection.ts`; `docs/THREAT_MODEL.md` |
| R-G | Open for M7 | Electron `LICENSES.chromium.html` not yet packaged; unsigned installer | **CARRIED TO M7/M10** | `THIRD-PARTY-NOTICES`, `RISKS.md` R-003/R-008 |

No High finding was found; no critical defect remains open for P0.

## 4. Test hardening (Step 11)

Regression tests added for every fixed finding (see `STATUS.md` M6 report for exact counts):
- `tests/unit/ipc.test.ts`: main-frame rejection; trusted harness main frame; busy assertions for `backups:delete`, `files:save`, `files:delete`.
- `tests/integration/backup-concurrency.test.ts`: real runtime + real IPC busy checks for those handlers during the backup lock; lock release after success/failure.
- `tests/unit/backup-archive.test.ts`: symlinked source refused (`unsupported_entry`) in scan, hash and tar write; archive read via `O_NOFOLLOW`.
- `tests/integration/backup-service.test.ts`: symlinked `server.properties` refused.
- `tests/integration/download.test.ts`: symlinked `.part` refused; stale regular `.part` replaced.
- `tests/unit/lifecycle.test.ts`: symlinked `server.jar` refused; overlong and newline-less output bounded.

## 5. Verification boundary

- All checks ran on Zorin OS 18.2 x64 under Xvfb with isolated temporary `XDG_CONFIG_HOME`/`APPDATA`; the owner's real config was not touched.
- Windows-specific behavior, Windows installer packaging, code signing and native Save/Open dialog clicks remain **NOT VERIFIED**.
- Final exact command results are recorded in `STATUS.md` (M6 final report).
