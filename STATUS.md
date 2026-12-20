# CubiDock — Project Status

- **Current milestone:** M7 — Windows installer and CI (P0), **IN PROGRESS** on branch `milestone/m7-windows-installer-ci` (branched from `main` at tag `m6-done`, `262273f`). Local-only: no GitHub remote is configured, no remote was added, nothing was pushed, no GitHub release was created. All GitHub Actions runs, Windows NSIS builds, Authenticode checks and Windows install/launch/uninstall checks are **NOT VERIFIED** ("no git remote configured; GitHub Actions not executed; Linux host without Wine").
- **Current step:** M7 Steps 1–5 complete. Next: Step 6 (Windows install/launch/uninstall smoke script).
- **Next step:** Complete M7 Steps 6–13 on `milestone/m7-windows-installer-ci`; then stop for owner verification and independent review (do not merge to `main`, do not tag `m7-done`).
- **M7:** IN PROGRESS on `milestone/m7-windows-installer-ci` (owner-approved plan and Q1–Q8 answers applied). All Windows/CI execution items remain **NOT VERIFIED**.
- **M6:** CLOSED (owner verified + independent review passed). Branch `milestone/m6-security-hardening` merged into `main` with `git merge --no-ff` and tagged `m6-done` (`262273f`).
- **M5:** CLOSED on `main` (tag `m5-done`, `30b5bb2`, owner verified + independent review passed). Branch `milestone/m5-backups-monitoring` merged into `main` with `git merge --no-ff` and tagged `m5-done`.
- **M4:** CLOSED (owner verified + independent review passed). Branch `milestone/m4-console-files-config` merged into `main` with `git merge --no-ff` and tagged `m4-done`.
- **M4:** CLOSED (owner verified + independent review passed). Owner manual verification on 2026-12-18 and owner visual re-check on 2026-12-19 passed on Zorin OS 18.2 x64; independent review passed after review fixes `fda2c7b`; owner verification polish in `ae5d4e1`. Merged into `main` with `git merge --no-ff` and tagged `m4-done`.
- **M3:** CLOSED (owner verified + independent review passed). Branch `milestone/m3-java-lifecycle` merged into `main` with `git merge --no-ff` and tagged `m3-done`. Independent review passed after review fixes `1b13479` and `e73f38c`.
- **M2:** CLOSED on `main` (tag `m2-done`, owner verified + independent review passed).
- **M1:** CLOSED on `main` (tag `m1-done`, independent review passed). M1 report is in git history.

## M7 approved plan — owner answers applied (2026-12-20)
- Q1: Approved — install exact `electron-builder@26.18.1` as devDependency only (`npm install --save-dev --save-exact electron-builder@26.18.1`). Do NOT run `npm audit fix`, do NOT add overrides, do NOT change any other package version. Record dev/build-only advisories in `RISKS.md` and `STATUS.md`; confirm `npm audit --omit=dev` stays at 0 runtime vulnerabilities.
- Q2: appId = `com.cubidock.app`.
- Q3: Original geometric CubiDock icon (`build/icon.ico`, multi-size), generated with Node built-ins only, no Minecraft logos/textures/pixel-art. Fall back to Electron default icon only if a valid multi-size ICO cannot be produced with built-ins, and document honestly.
- Q4: NSIS Windows x64 only; assisted installer (`oneClick: false`), per-user install without administrator elevation (`perMachine: false`, `allowElevation: false`), selectable install directory, Start Menu and Desktop shortcuts, no auto-run after finish, keep app data on uninstall; minimal custom NSIS include only if strictly needed.
- Q5: Installer `CubiDock-${version}-windows-x64-unsigned-setup.${ext}`; checksums `SHA256SUMS.txt`; release notes `CubiDock-${version}-UNSIGNED-RELEASE-NOTES.md`; label `UNSIGNED BUILD` prominently in filename, release notes and docs (no extra installer popup).
- Q6: LOCAL ONLY for now. No GitHub remote, no push, no GitHub repo creation. Include draft GitHub Release job on `v*` tags in `.github/workflows/ci.yml` using `gh release create --draft` (no third-party release action, no auto-publish). Mark all GitHub Actions, Windows NSIS builds, Authenticode and Windows install/run/uninstall checks `NOT VERIFIED` with reason "no git remote configured; GitHub Actions not executed; Linux host without Wine". Include a real Windows 10/11 manual verification checklist.
- Q7: Ubuntu CI runs the full suite (including real Mojang network tests and real official-server E2E with Java 25). Windows x64 CI runs lint, typecheck, unit tests, build, NSIS package, package/no-server-files/notices verification, SHA-256 checksums, unsigned release notes, Authenticode `NotSigned` check, and silent install/launch/uninstall smoke test.
- Q8: Inactive P2 draft workflows under `docs/p2-workflow-drafts/` (`macos.yml.draft`, `linux.yml.draft`), each starting with `P2 — UNTESTED — NOT A RELEASE TARGET`; never in `.github/workflows/`.
- Strict rules: no new skills (keep only `.agents/skills/playwright-best-practices`, ADR-009); every CI action pinned to a real 40-character commit SHA verified from its official upstream repository; zero secrets, no code signing certificates; no Minecraft server files bundled; package `LICENSE`, `THIRD-PARTY-NOTICES`, Electron `LICENSES.chromium.html` in `extraResources`; update `THIRD-PARTY-NOTICES` Section B from real post-install data; update `STATUS.md` after each step; stop before merge/tag.

## M7 progress (approved plan, 13 steps)
- [x] Step 1: Branch `milestone/m7-windows-installer-ci` from `main` at `m6-done`; owner answers Q1–Q8 recorded; ADR-023 added; `electron-builder@26.18.1` installed exact as devDependency only (no other package version changed, no `npm audit fix`, no overrides); audits run: `npm audit --omit=dev --json` exit 0 with **0 runtime vulnerabilities**; `npm audit --json` exit 1 with **13 dev/build-only findings (1 High, 12 Moderate)** — High `tar@7.5.24` (advisories incl. GHSA-25mm-r35j-6hgm, fixed only in `tar@8.0.0`; npm range `<=8.0.1`), Moderate nested `minimatch@10.2.6` in `app-builder-lib` and `minimatch@9.0.9` in `@electron/universal` (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4), plus moderate `glob@7.2.3` (GHSA-c6wh-w8c3-cv3g), nested `semver@7.7.4` (GHSA-rfgr-cjwv-66j6) and dependents (`@electron/asar`, `@electron/universal`, `app-builder-lib`, `dmg-builder`, `electron-builder`, `electron-builder-squirrel-windows`, `electron-winstaller`, `rimraf`, `temp`); all dev/build-only and not redistributed; no `npm audit fix`, no overrides; `electron-builder@26.18.1` MIT and `app-builder-lib@26.18.1` includes Electron 45 `_wer.dll` rename handling; lock entries 430 (3 runtime + 427 dev), installed Linux paths 403 (350 top-level + 53 nested), 27 optional platform entries not installed; no new skill installed.
- [x] Step 2: Original geometric multi-size `build/icon.ico` generated with Node built-ins only (`scripts/generate-icon.mjs`): transparent-free dark rounded tile with isometric blue cube and warm dock tray; 7 entries 16/24/32/48/64/128/256 (BMP DIB entries, PNG for 256; 105,244 bytes), `file` identifies MS Windows icon resource 7 icons 32 bpp, 256 PNG valid (`256x256 8-bit RGBA non-interlaced`), ESLint exit 0; 256 PNG visually checked in temp.
- [x] Step 3: electron-builder NSIS configuration in `package.json` (`appId: com.cubidock.app`, `productName: CubiDock`, unsigned artifact template, Windows x64 NSIS only, assisted/per-user/no elevation `oneClick:false`/`perMachine:false`/`allowElevation:false`, selectable directory, Start Menu + Desktop shortcuts, `runAfterFinish:false`, `deleteAppDataOnUninstall:false`, `requestedExecutionLevel: asInvoker`, `asar:true`, `files` dist/package.json, `extraResources` LICENSE/THIRD-PARTY-NOTICES/Electron `LICENSES.chromium.html`, no publish config) + `scripts/package-windows.mjs` (`--check` validates config, required files, icon structure, exact `electron-builder@26.18.1`; actual build is Windows-only with `--publish never` and `CSC_IDENTITY_AUTO_DISCOVERY=false`; materializes Electron first). `node scripts/package-windows.mjs --check` → exit 0 (preflight passed); ESLint exit 0.
- [x] Step 4: `scripts/verify-package.mjs`: `--source` checks required files, icon sizes, notices references, git-tracked/untracked non-ignored files for forbidden Minecraft server files/JARs; `--win-unpacked <dir>` checks `CubiDock.exe`, required resources byte-for-byte against source (`LICENSE`, `THIRD-PARTY-NOTICES`, `LICENSES.chromium.html`), `resources/app.asar` required files/no server files/no development folders/package main, and packaged tree no server files/JARs. `node scripts/verify-package.mjs --source` → exit 0 (229 repository files scanned; no server files/JARs); packaged mode NOT VERIFIED (no Windows build).
- [x] Step 5: `scripts/generate-checksums.mjs` (streams SHA-256, requires exact unsigned installer name, writes `SHA256SUMS.txt` `hash  filename`, reads back and re-hashes to verify) + `docs/RELEASE_NOTES_TEMPLATE.md` + `scripts/generate-release-notes.mjs` (prominent `UNSIGNED BUILD`, not-production-ready, checksum verification, requirements, P0 scope, limitations, license/disclaimer). Local temp-file check: checksum generated and `sha256sum -c` OK; release notes `CubiDock-0.1.0-UNSIGNED-RELEASE-NOTES.md` generated with 2 `UNSIGNED BUILD` labels; ESLint exit 0. Windows artifact checksums/notes NOT VERIFIED (no NSIS artifact).
- [ ] Step 6: `scripts/verify-installed-windows.mjs` (Authenticode `NotSigned`, silent install/launch/uninstall, app-data preservation).
- [ ] Step 7: `.github/workflows/ci.yml` with pinned real action SHAs, Node 24.24.0, Java 25, Ubuntu full suite, Windows package/verify/smoke, draft release on `v*` tags.
- [ ] Step 8: Inactive P2 draft workflows under `docs/p2-workflow-drafts/`.
- [ ] Step 9: `docs/CODE_SIGNING.md` (Windows signing and future macOS notarization) + `docs/WINDOWS_MANUAL_VERIFICATION.md`.
- [ ] Step 10: `THIRD-PARTY-NOTICES` Section B regenerated from real post-install lock/node_modules inventory.
- [ ] Step 11: Docs sync (`DECISIONS.md` notes, `RISKS.md`, `COMPATIBILITY.md`, `docs/ARCHITECTURE.md`, `STATUS.md`).
- [ ] Step 12: Release-tool tests + full local verification per owner list.
- [ ] Step 13: M7 final report in `STATUS.md`; commit on `milestone/m7-windows-installer-ci`; STOP for owner verification and independent review (no merge, no tag).

## M6 approved plan — owner answers applied (2026-12-20)
- Q1: Confirmed — block `backups:delete` with error code `busy` while `runtime.isServerBusy(serverId)` is true (same as `config:save`, create, restore), with the existing busy message in UI and tests.
- Q2: Accepted — keep `lightningcss` / `lightningcss-linux-x64-gnu` (MPL-2.0, dev/build-only via Vite, not bundled into the distributed app) and document clearly in `THIRD-PARTY-NOTICES`.
- Q3: File name `THIRD-PARTY-NOTICES` (no extension). Separate production/runtime dependencies from dev/build-only dependencies. List exact versions and licenses. Document Electron's bundled `LICENSES.chromium.html` requirement (reference it; it must ship with M7 packages).
- Q4: Keep current console export behavior (`writeFile`; overwrite confirmation is handled by the native Save dialog) and update `docs/ARCHITECTURE.md` so it matches the real implementation and `RISKS.md` R-018.
- Q5: Never run `npm audit fix`; never upgrade/change any package version without explicit owner approval. Stop and ask if any advisory appears.
- Q6: Accepted — keep Mojang SHA-1 verification and document it as a residual risk in `docs/THREAT_MODEL.md` and `RISKS.md` R-012 (HTTPS, strict host allowlist, `redirect: 'error'`, size checks as compensating controls).
- Skills: do NOT install any new skill in M6. Keep only `.agents/skills/playwright-best-practices` (ADR-009).
- Verification additions: run the `require(` check on BOTH `src/preload/index.ts` and compiled `dist/preload/index.js` (only comment + `require("electron")`). In the Step 9 license audit, explain count differences between installed Linux `node_modules` and total packages in `package-lock.json` (optional platform-specific binaries).

## M6 progress (approved plan, 15 steps)
- [x] Step 1: Branch `milestone/m6-security-hardening` from `main` at `m5-done`; owner answers Q1–Q6 recorded; ADR-022 added; plan and progress recorded.
- [x] Step 2: Threat model written to `docs/THREAT_MODEL.md` (components/trust boundaries, assets, threats T1–T16 and controls, accepted residual risks, out-of-scope/NOT VERIFIED).
- [x] Step 3: IPC/preload/navigation/CSP audit + fixes: 29/29 handlers check sender and now main-frame identity (`event.senderFrame === trusted.mainFrame`, F-03); `backups:delete` busy gate (F-01, owner Q1); `files:save`/`files:delete` busy gate (F-04, `busy` error code + i18n). Preload `src/preload/index.ts` has only comment + `electron` import; no dangerous renderer sinks; production CSP strict, dev CSP adds `'unsafe-inline'` + Vite loopback WebSocket only. Tests: `tests/unit/ipc.test.ts` (non-main-frame rejection, busy assertions), `tests/integration/backup-concurrency.test.ts` (real lock busy assertions).
- [x] Step 4: Filesystem/path-safety audit + fixes: `open(O_RDONLY | O_NOFOLLOW)` + `fstat` regular-file checks and bounded reads in `src/modules/backups/{archive,tar,backup-service}.ts` (F-02); `lstat` regular non-symlink `server.jar` before start in `lifecycle.ts` (F-05); download `.part` opened with `O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW` (0600), symlink refused, stale regular removed, `write`+`sync`, handle closed before rename in `download.ts` (F-06); console output line capped at 16,384 chars with `[truncated]` marker and overflow flush in `lifecycle.ts` (F-07). Tests: symlink cases in `tests/unit/backup-archive.test.ts`, `tests/integration/backup-service.test.ts`, `tests/integration/download.test.ts`, `tests/unit/lifecycle.test.ts`. (`O_NOFOLLOW` fallback 0 where absent; Windows NOT VERIFIED.)
- [x] Step 5: Process execution review: all spawns use argument arrays and no `shell: true` (`lifecycle.ts`, `detection.ts`); fixed Java args, `cwd` server directory, POSIX process group; single-line console commands to stdin only; `server.jar` `lstat` check before spawn; no secrets in args/env. Windows `taskkill` NOT VERIFIED.
- [x] Step 6: Download verification review: HTTPS only, exact host allowlist (`piston-meta.mojang.com`, `piston-data.mojang.com`, `launcher.mojang.com`), `redirect: 'error'`, no credentials/custom ports, manifest size/field caps, version JSON + `server.jar` SHA-1/size verified before copy/rename, `.part` cleanup on failure, exclusive-create/`O_NOFOLLOW` `.part` (F-06). SHA-1 kept (owner Q6) and documented as accepted residual risk in `docs/THREAT_MODEL.md` and `RISKS.md` R-012.
- [x] Step 7: Logging and error review: no secrets/tokens/credentials in P0; main startup-only `console.*`; console export only user-visible server lines; IPC errors return safe codes without stack traces; no findings.
- [x] Step 8: Dependency vulnerability audit: `npm audit --omit=dev --json` exit 0 with 0 vulnerabilities; `npm audit --json` exit 0 with 0 vulnerabilities (2026-12-20); no advisory, no `npm audit fix`; `package.json`/`package-lock.json` unchanged.
- [x] Step 9: License audit + `THIRD-PARTY-NOTICES` draft + `RISKS.md` update: 175 lock entries (3 runtime + 172 dev), 148 installed Linux paths (143 top-level + 5 nested duplicates), 27 optional platform-specific locked entries not installed; license counts MIT 128 total (3 runtime + Electron + 124 dev), Apache-2.0 19, BlueOak-1.0.0 3, BSD-2-Clause 5, BSD-3-Clause 2, ISC 6, MPL-2.0 12; no GPL/AGPL/LGPL/proprietary; Sections A (runtime incl. Electron) and B (dev/build-only), MIT/Electron texts, Chromium `LICENSES.chromium.html` must ship in M7, MPL-2.0 `lightningcss` note (Q2), script-checked against `package-lock.json` (fixed `esutils@2.0.3`). `RISKS.md` updated (R-003, R-004, R-007, R-012, R-016, R-018, R-020, R-021, residual risks).
- [x] Step 10: Findings triaged in `docs/SECURITY_AUDIT_M6.md`: F-01..F-07 fixed (all Medium), F-08 docs fixed (Low, owner Q4), 0 High/critical open; accepted residual risks R-A..R-F documented; R-G carried to M7/M10 (Electron `LICENSES.chromium.html` packaging, unsigned installer).
- [x] Step 11: Unit/integration/E2E test hardening: added non-main-frame rejection and busy-gate tests (`tests/unit/ipc.test.ts`, `tests/integration/backup-concurrency.test.ts`), symlink/`O_NOFOLLOW` tests (`tests/unit/backup-archive.test.ts`, `tests/integration/backup-service.test.ts`, `tests/integration/download.test.ts`), `server.jar` symlink refusal and output-bound tests (`tests/unit/lifecycle.test.ts`); existing E2E suite covers real main-frame IPC, backup/download lifecycle and official-server flow.
- [x] Step 12: Full automated P0 suite passed (2026-12-20, Zorin OS 18.2 x64 under Xvfb, project-local Node v24.24.0 / npm 11.21.3): `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` 22 files **220/220**; `npm run test:integration` 12 files **58/58**; `npm run build` exit 0 (48 modules); `xvfb-run -a npm run test:e2e` **21/21** in 1.2m (`real-java-server` 40.5s); `npm audit --omit=dev --json` exit 0 (0 vulnerabilities); `npm audit --json` exit 0 (0 vulnerabilities); preload `require(` check on `src/preload/index.ts` (only comment line 3) and `dist/preload/index.js` (only comment line 5 + `const electron_1 = require("electron");` line 6); `grep -rn "shell: true" src` none; `ipcMain.handle` 29 = `isTrustedSender(event)` 29; leftover Java check: no test Java processes (only pre-existing user process PID 1671 Fabric server in `/home/enea/Minecraft/Server`, started 2026-12-19 15:16, not started by tests and not touched); `git diff --check` exit 0; `git diff main..HEAD -- package.json package-lock.json` empty.
- [x] Step 13: Documentation synchronized: `docs/THREAT_MODEL.md`, `docs/SECURITY_AUDIT_M6.md`, `THIRD-PARTY-NOTICES` (draft, `esutils@2.0.3` and count wording corrected and script-checked against `package-lock.json`), `RISKS.md` (R-003, R-004, R-007, R-012, R-016, R-018, R-020, R-021, residual risks), `docs/ARCHITECTURE.md` (console export `writeFile` wording per Q4, M6 hardening, updated known limitations), `COMPATIBILITY.md` (M6 compatibility table), `DECISIONS.md` (M6 implementation notes); no new skill installed (only `.agents/skills/playwright-best-practices`, unchanged `skills-lock.json`).
- [x] Step 14: M6 final report written below (AGENT_RULES §11) and committed on `milestone/m6-security-hardening` (commit `368b3c2` plus this final-report commit; code/doc commits `ca0e0cb`, `c328f44`, `6351160`, `0a81c9e`, `ec1dce0`; Step 1 commit `f8bd34a`).
- [x] Step 15: Stopped for owner verification and independent review; both passed on 2026-12-20 (see M6 closure below). **M6 is CLOSED** and ready for merge into `main` and tag `m6-done` (not merged or tagged yet).

## M5 approved plan — owner answers applied
- Q1: `.tar.gz` with Node built-ins only; SHA-256 per-file manifest; archive integrity verified before reporting success and before restoring; strict extraction path-safety (no `..`, absolute paths, symlinks/hardlinks/special files, archive bombs).
- Q2: backups stored in `<serverDirectory>/backups/`; `backups/` excluded from archive contents; `backups/` protected from editing/deletion in M4 `file-service`; `backups/` intact during restore.
- Q3: creating and restoring backups require status `stopped` or `crashed` (main-enforced, clear UI message).
- Q4: archive contains world directory (`level-name`, fallback `world`) + `server.properties` + `eula.txt` + present `whitelist.json`, `ops.json`, `banned-players.json`, `banned-ips.json`; excludes `server.jar`, `logs/`, `libraries/`, `crash-reports/`, `backups/`; missing world refuses backup creation; restore needs explicit confirmation dialog, verifies integrity, creates/verifies automatic pre-restore safety backup, stages safely, cleanly replaces world and backed-up config files without touching `server.jar`, `logs/`, `backups/`.
- Q5: poll every 3000 ms; pause on window `hide`/`minimize`/`closed`; resume immediately on `show`/`restore`; do not pause on blur.
- Q6: no new dependencies; Node built-ins `os`/`fs.statfs` for system metrics; Linux `/proc/<pid>` for server process memory/CPU (Windows process metrics NOT VERIFIED until M7); always `unavailable` (never `0`) when unverified.
- Q7: Java Server List Ping TCP to `127.0.0.1:<port>` only when `running`, short timeout, strict JSON validation; `unavailable` when not running/unreachable/booting/malformed (never `0` when unavailable).
- Q8: up to 50 recent real events in `userData/activity.json` (atomic writes, corrupt-file recovery): server created/started/stopped/crashed/deleted, backup created/restored/deleted, `server.properties` saved; persists across restarts.
- Q9: full Backups UI on Backups page and Backups tab in ServerDetailPage; system monitoring + Recent Activity on Dashboard; per-server process memory, uptime and player count on My Servers cards and ServerDetailPage (`Unavailable` when not running/missing).

## M5 progress (approved plan, 15 steps)
- [x] Step 1: Branch `milestone/m5-backups-monitoring` from `main`; owner answers Q1–Q9 recorded; ADR-018..021 added (backup format/restore/gate, monitoring sources/polling, activity log, UI placement + file manager protection).
- [x] Step 2: Shared backup, monitoring and activity types and helpers (`src/shared/{backups,monitoring,activity}.ts`, `src/shared/file-manager.ts` protected `backups` helpers; typecheck passed).
- [x] Step 3: Archive engine (`src/modules/backups/{tar,archive}.ts`; ustar + PAX path writer/reader, manifest SHA-256, integrity verification, safe extraction with limits; unit 4/4 passed).
- [x] Step 4: Backup service + file-service protection (`src/modules/backups/backup-service.ts`, `src/modules/file-management/file-service.ts`; integration 6/6 passed: create/list/restore/delete, safety backup, clean world replacement, corrupt archive detection, running gate, symlink/unsafe world refusal, backups folder protected from file manager).
- [x] Step 5: Monitoring collectors and ping parser (`src/modules/system-monitoring/{system-metrics,process-metrics,server-ping,monitoring-collector}.ts`; unit 11/11 in monitoring.test.ts, integration 5/5 passed incl. real local TCP ping, real `/proc` sample of test process, unavailable-vs-zero collector behavior).
- [x] Step 6: Monitoring poller with hidden pause (`src/modules/system-monitoring/monitoring-poller.ts`; 3 s interval, pause on hide/minimize/closed, resume on show/restore, no blur pause; unit tests passed).
- [x] Step 7: Activity log store (`src/modules/logging/activity-log.ts`; unit 4/4 passed: persistence, newest first, 50-event cap, corrupt-file recovery, serialized concurrent appends, validation).
- [x] Step 8: M5 IPC handlers and preload bridge (`src/shared/ipc.ts`, `src/preload/index.ts`, `src/main/{ipc,index}.ts`; activity recording wired for install/delete/config/runtime/backup events; monitoring poller wired to window visibility in main; preload requires only `electron`; unit ipc 36/36 + preload 3/3 passed; typecheck/build passed).
- [x] Step 9: Backups UI (`src/renderer/src/components/ServerBackupsPanel.tsx`, `pages/BackupsPage.tsx`, Backups tab in `ServerDetailPage.tsx`, Files tab protection hint, i18n, styles; E2E `backups.spec.ts` 2/2 passed: create/list/restore with confirmation + safety backup, stale files removed, delete with confirmation, damaged-archive error, forged IPC rejection, Files tab protection, running-server gate, activity events and persistence across restart).
- [x] Step 10: Monitoring UI (`src/renderer/src/format.ts`, `useMonitoring.ts`, Dashboard system cards, per-server memory/uptime/players on My Servers cards and ServerDetailPage, i18n, styles; E2E `monitoring.spec.ts` 1/1 passed: real system data, stopped = Unavailable never 0, real fixture process memory/uptime, real local Server List Ping `3 / 20`, back to Unavailable after stop; Dashboard activity start/stop).
- [x] Step 11: Dashboard recent activity (`useActivity.ts`, Dashboard activity list, i18n; E2E `backups.spec.ts` 2/2 + `monitoring.spec.ts` 1/1 passed; updated `app-shell.spec.ts` 1/1 passed (Backups real empty state, new preload namespaces, Networking placeholder unchanged); lint/typecheck/build passed).
- [x] Step 12: Real official-server E2E extended (`tests/e2e/real-java-server.spec.ts`: passes 1/1 in 43.5s — real backup created while stopped and archive verified (`world/level.dat`, `server.properties`, `eula.txt` included; `server.jar` and `logs/` excluded), config changed after backup then restored from the Backups page (motd restored, two backups present incl. safety backup, `server.jar`/`world/level.dat` intact); while running again, real monitoring shows live memory, uptime and real Java Server List Ping `0 / 20` for the official 26.4.1 server; zero leftover processes). First run failed on an ambiguous test locator (`getByLabel('Server')`) after route change; test locator fixed to `#backups-server-select` and rerun passed.
- [x] Step 13: Documentation updated: `docs/ARCHITECTURE.md` (M5 modules, storage, archive/restore/monitoring/activity flows, IPC/security, limits), `RISKS.md` (R-020..R-022 added), `COMPATIBILITY.md` (M5 feature compatibility table, date 2026-12-20), `DECISIONS.md` (M5 implementation notes).
- [x] Step 14: Full verification passed (`npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` 22 files 212/212; `npm run test:integration` 11 files 55/55; `npm run build` exit 0; `xvfb-run -a npm run test:e2e` 21/21 in 1.2m; preload `require(` only comment + `require("electron")`; post-suite zero leftover Java processes; `git diff --check` exit 0; `git diff main..HEAD -- package.json package-lock.json` empty).
- [x] Step 15: M5 final report written below; committed on `milestone/m5-backups-monitoring`; **STOPPED** for owner verification and independent review (no merge, no tag `m5-done`).

## Node PATH prefix (use for all verification commands)
```bash
export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"
```

## M4 progress (approved plan, 15 steps)
- [x] Step 1: Branch `milestone/m4-console-files-config` from `main`; ADR-015 (owner-approved safe server deletion scope extension), ADR-016 (path-safety model, file limits, critical files), ADR-017 (console/config/open-directory design) added; owner answers Q1–Q7 recorded.
- [x] Step 2: Shared file/console/config/delete types and path-safety core (`src/shared/{file-manager,server-console,server-delete}.ts`, `src/modules/file-management/path-safety.ts`, `src/modules/server-management/delete-path-safety.ts`; 15/15 unit tests passed; typecheck passed).
- [x] Step 3: Restricted file service (`src/modules/file-management/file-service.ts`; integration 12/12 passed: listing, size/type limits, atomic save, traversal, file/dir symlink escape, symlinked root, protected files, confirmation-required deletion of files/empty dirs, non-empty dir refusal; typecheck passed).
- [x] Step 4: `server.properties` parser/validator/serializer and invalid-configuration detection (`src/shared/server-properties.ts`, `src/modules/file-management/server-properties-service.ts`; unit 11/11, integration 3/3 passed; preserves comments/unknown keys/CRLF, detects malformed lines, duplicates, invalid/missing keys, refuses structural errors, symlinks and missing files; typecheck passed).
- [x] Step 5: ServerStore remove, runtime sendCommand/delete gate with stdout/stderr stream tagging, safe deletion module (`src/modules/server-management/{delete,lifecycle,server-store,delete-path-safety}.ts`, `src/shared/{server-delete,server-runtime}.ts`; unit 27/27 incl. store/lifecycle/delete, integration 10/10 incl. real Java running block, remove-only, delete-files with nested symlinks unlinked not followed, symlink directory refused, missing directory; typecheck passed).
- [x] Step 6: Console hub, stream tagging, log export writer (`src/modules/logging/console-hub.ts`; unit 6/6, integration 1/1 with two real Java servers: per-server buffers, stderr tag, command isolation, validation, stopped-server error, export content/file; typecheck passed).
- [x] Step 7: M4 IPC handlers and preload bridge (`src/shared/ipc.ts`, `src/main/{ipc,index}.ts`, `src/preload/index.ts`; unit ipc 31/31 + preload 3/3 passed; build OK; preload requires only electron; covers sender/frame checks, validation, console send/export/history, open-directory via injected shell, delete gate/confirm, files/config handlers, main-enforced config save status gate).
- [x] Step 8: Router, server detail page and Console UI (`src/renderer/src/{routes,router,App}.tsx`, `pages/ServerDetailPage.tsx`, `components/ServerConsole.tsx`, `pages/ServersPage.tsx`, i18n, styles; E2E `server-console` 1/1 + updated `app-shell` 1/1 passed: timestamped live output, system lines, scroll follow, command routing to A only, stderr error styling, clear view, stopped input disabled + command error system line; typecheck/build passed; lint errors from earlier M4 files fixed).
- [x] Step 9: File manager UI (`src/renderer/src/components/ServerFilesTab.tsx`, detail tab, i18n, styles; E2E `file-manager` 1/1 passed: browse/breadcrumbs, protected files and symlink hints with no actions, edit/save text files on disk, non-editable types, delete cancel/confirm of file and empty folder, non-empty refusal message, forged IPC traversal/protected/symlink rejected, outside files intact; lint/typecheck/build passed).
- [x] Step 10: Config editor UI (`src/renderer/src/components/ServerConfigTab.tsx`, Configuration tab, i18n; E2E `config-editor` 1/1 passed: loads real file, inline validation, save blocked while invalid, saves preserve comments/unknown keys, invalid-configuration banner with line numbers for duplicate key and invalid value, save disabled for structural errors, missing file notice, restore and save enabled; lint/typecheck/build passed).
- [x] Step 11: Open directory and delete server UI (`src/renderer/src/components/DeleteServerDialog.tsx`, detail actions, i18n, styles; E2E `delete-server` 1/1 passed: Delete disabled while running with hint, main rejects delete while running / unconfirmed / wrong name, Open directory button enabled and unknown id rejected, remove-only cancel then confirm keeps files on disk and removes card, delete-files shows full path, requires exact typed name, removes directory and registry entry; lint/typecheck/build passed).
- [x] Step 12: Real official-server E2E extended (`tests/e2e/real-java-server.spec.ts`): passed 1/1 in 41.1s — real server Console history shows system lines and disabled command input while stopped; Files tab protects critical files, edits/saves `notes.txt` on disk, deletes empty folder; Configuration tab loads and saves real `server.properties`; Delete dialog opens and cancels while stopped; while running, console sends real `list` command and receives `players online` output, and Configuration Save is disabled with running hint; quit while running still stops Java with zero leftover processes.
- [x] Step 13: Documentation updated: `docs/ARCHITECTURE.md` (M4 modules, storage, console/files/config/delete flows, IPC/security, limits), `RISKS.md` (R-016..R-019 added), `COMPATIBILITY.md` (M4 feature compatibility table, date 2026-12-18), `DECISIONS.md` (M4 implementation notes).
- [x] Step 14: Full verification passed (`npm run lint` 0, `npm run typecheck` 0, `npm test` 19 files 188/188, `npm run test:integration` 9 files 44/44, `npm run build` 0, `xvfb-run -a npm run test:e2e` 18/18 in 1.1m, preload requires only `electron`, zero leftover Java processes, `git diff --check` 0).
- [x] Step 15: M4 final report written below; owner verification and independent review passed; merged into `main` with `git merge --no-ff` and tagged `m4-done` (see closure below).
- [x] Review fix (`fda2c7b`): independent review passed on security, lifecycle, path-safety, config validation, IPC and tests; two minor issues fixed: (1) `DeleteServerDialog` now keeps the dialog open with a clear notice and a "Back to My Servers" button when `delete_files` returns `directoryMissing: true` (new i18n strings and E2E coverage in `delete-server.spec.ts`); (2) `RISKS.md` R-018 now states that overwrite confirmation is handled by the native Save dialog. Full verification re-run and passed (lint 0, typecheck 0, unit 188/188, integration 44/44, build 0, E2E 18/18, preload requires only `electron`, zero leftover Java, `git diff --check` 0).
- [x] Owner verification polish (`ae5d4e1`): owner manual verification on Zorin OS 18.2 x64 passed functionally (`Open server directory`, `Export log...` native Save dialog, live console `list` command, `server.properties` save, `Files`, `Dark` theme, `Delete` dialog) and found 5 full-screen layout/usability issues; fixed sticky sidebar and full-width responsive layout, hidden default Electron menu bar, updated active Settings help texts, added Start/Stop/Restart controls on the server detail page. Full verification re-run (lint 0, typecheck 0, unit 188/188, integration 44/44, build 0, E2E 18/18, preload requires only `electron`, zero leftover Java, `git diff --check` 0).
- [x] Owner visual re-check and M4 closure (2026-12-19): owner visual re-check on Zorin OS 18.2 x64 passed across Dashboard, Create Server, Settings and Server Detail; `STATUS.md` updated and committed on `milestone/m4-console-files-config`; branch merged into `main` with `git merge --no-ff` and tagged `m4-done`. Next step: start M5 — Backups and monitoring (P0) in a new session.

## Owner manual verification follow-up (2026-12-18, M4)
Owner manual verification on Zorin OS 18.2 x64 passed functionally: `Open server directory`, `Export log...` native Save dialog (file saved), live console `list` command, `server.properties` save, `Files` tab, `Dark` theme and the `Delete` dialog all worked. The owner found 5 full-screen (`1920x1080`) layout/usability issues, all fixed on `milestone/m4-console-files-config` in commit `ae5d4e1` (no new features, no new dependencies, no redesign):
- `src/renderer/src/styles.css`: desktop sidebar (`> 720px`) is now `position: sticky; top: 0; align-self: flex-start; height: 100vh; overflow-y: auto` and resets to `position: static; height: auto; overflow-y: visible` in the `@media (max-width: 720px)` block. The `.content` cap is removed (`max-width: none; padding: 2rem 2.5rem`). `.stat-grid` has no max-width and uses `repeat(auto-fit, minmax(220px, 1fr))`; `.server-list` has no max-width and is a responsive card grid (`repeat(auto-fill, minmax(min(360px, 100%), 1fr))`, gap `0.9rem`); `.settings` and `.wizard-panel` widen to `1000px`; `.console-lines` uses `min-height: 260px; height: clamp(280px, 45vh, 540px); max-height: none`; `.file-editor-textarea` uses `min-height: clamp(260px, 45vh, 540px)`. Layout at `760x520` remains usable.
- `src/main/index.ts`: `autoHideMenuBar: true` on the main `BrowserWindow`, so the default dark `File Edit View Window` menu strip is hidden (still available with `Alt`). No test depended on it.
- `src/renderer/src/i18n/en.json`: updated the three actively used Settings help texts — `defaultServerDirectory` (default base folder suggested when creating new servers), `downloadDirectory` (default folder for console log exports and future downloads), `ram` (pre-fills minimum and maximum RAM when creating new servers). `notifications` and `logRetentionDays` stay honestly marked as later-milestone features; no test asserted the old wording.
- `src/renderer/src/pages/ServerDetailPage.tsx`: added `Start`, `Stop` and `Restart` buttons that call the existing `window.cubidock.servers.start/stop/restart` IPCs and use the same disabled/busy/error rules as `ServersPage.tsx`, with an inline error message and `applySnapshot` status updates. My Servers cards are unchanged. `tests/e2e/server-console.spec.ts` now checks the detail-page button disabled states and exercises Restart, Stop and Start from the detail page.
- Verification after the polish: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` exit 0 (19 files, 188/188); `npm run test:integration` exit 0 (9 files, 44/44); `npm run build` exit 0 (41 modules); `xvfb-run -a npm run test:e2e` exit 0 (**18/18** in 1.2m; `real-java-server` 44.5s; first E2E run had one strict-mode test assertion failure on a duplicate "A ready" line, fixed in the test to assert the line count, then lint/typecheck/E2E were re-run and passed); preload `require(` check only comment line 5 and `require("electron")` line 6; zero leftover Java processes; `git diff --check` exit 0.

## Owner visual re-check and M4 closure (2026-12-19, M4)
Owner visual re-check on Zorin OS 18.2 x64 passed across Dashboard, Create Server, Settings (sticky sidebar, updated help texts) and Server Detail (full-width layout, hidden default menu bar, Start/Stop/Restart controls, Configuration/Files/Console). Independent review passed earlier (review fixes `fda2c7b`). **Milestone 4 is CLOSED** (owner verified + independent review passed). Branch `milestone/m4-console-files-config` was merged into `main` with `git merge --no-ff` and tagged `m4-done`. Windows visual/OS behavior and automated native Save dialog / OS file-manager shell clicks remain **NOT VERIFIED** / **NOT VERIFIED automatically**. Next step: start **M5 — Backups and monitoring (P0)** in a new session.

## Independent review fixes (2026-12-18, M4)
Independent review passed on M4 security, lifecycle, path-safety, config validation, IPC and tests, and found 2 minor issues. Both were fixed on `milestone/m4-console-files-config` in commit `fda2c7b`; not merged to `main`, not tagged.
- `DeleteServerDialog` (`src/renderer/src/components/DeleteServerDialog.tsx`, `src/renderer/src/i18n/en.json`): when `delete_files` finds the registered directory is already missing on disk, the backend removes the entry and returns `{ ok: true, directoryMissing: true }`. The dialog now stays open and shows a notice that the server was removed from the list and that its directory was already missing on disk (with the path), plus a "Back to My Servers" button that completes `onDeleted()`. Immediate navigation remains for all other successful deletes. New E2E coverage in `tests/e2e/delete-server.spec.ts`: a third server ("Ghost Server") with a non-existent directory is deleted with `delete_files`, the notice is shown with the path, the detail route stays until "Back to My Servers" is clicked, then `#/servers` opens without the server card and the registry is empty.
- `RISKS.md` R-018: replaced the inaccurate "exclusive file creation" wording with "overwrite confirmation is handled by the native Save dialog", matching `writeConsoleExportFile` in `src/modules/logging/console-hub.ts` (standard `writeFile`).

## M3 progress (approved plan, 14 steps)
- [x] Step 1: Branch `milestone/m3-java-lifecycle` from `main`; carried review fixes applied (IPC handlers registered before `openMainWindow()`, `will-redirect` blocked); verified Mojang endpoint/hash fields, Java requirement, EULA and Java links recorded in `COMPATIBILITY.md` (2026-12-18); ADR-010..014 added; E2E redirect-listener check added.
- [x] Step 2: Shared server model, validators, properties builder, Java version logic (`src/shared/java.ts`, `src/shared/servers.ts`, `src/shared/server-registry.ts`; 3 new unit files, 28/28 passed; lint/typecheck passed).
- [x] Step 3: Mojang metadata client (`src/modules/server-management/mojang-metadata.ts`, `hash.ts`; unit 9/9 passed; real-network integration 1/1 passed; `test:integration` script added).
- [x] Step 4: Java runtime detection (`src/modules/java-runtime/detection.ts`; unit 8/8 passed; real-host integration 2/2 passed: detects OpenJDK 25, validates real Java and rejects Node).
- [x] Step 5: Download module (`src/modules/server-management/download.ts`; integration 6/6 passed with local HTTP server: progress, SHA-1, size, truncated retry, no overwrite, cancel cleanup).
- [x] Step 6: Server registry store (`src/modules/server-management/server-store.ts`; unit 9/9 passed: persistence, corrupt recovery, duplicates, atomic failure, serialized adds).
- [x] Step 7: Installer orchestrator (`src/modules/server-management/install.ts`; integration 8/8 passed: EULA gate, files, properties, RAM cap, non-empty dir refusal, Java checks, cleanup, duplicates).
- [x] Step 8: Process lifecycle manager (`src/modules/server-management/lifecycle.ts`; unit 8/8 passed; real Java fixture integration 5/5 passed: graceful stop via stdin, crash detection, timeout tree kill, restart, spawn failure, shutdownAll).
- [x] Step 9: IPC and preload for M3 (`src/shared/{minecraft,server-runtime,ipc}.ts`, `src/main/{ipc,external-links,index}.ts`, `src/preload/index.ts`; unit 27/27 passed for ipc/preload/external-links; E2E 8/8 passed; quit guard stops servers before exit).
- [x] Step 10: Create Server wizard UI (`src/renderer/src/pages/CreateServerPage.tsx`, i18n, styles; E2E wizard 1/1 passed: edition/Bedrock disabled, real version list + latest badge, config validation, Java detection/compatibility, EULA gate, back navigation; unit 132/132; E2E 9/9).
- [x] Step 11: My Servers page and Dashboard real data (`useServers.ts`, `ServersPage.tsx`, `DashboardPage.tsx`; E2E servers-dashboard 2/2 passed: real process start/restart/stop/crash, live counts, pid checks, corrupted registry recovery; app-shell updated; unit 132/132; E2E 11/11).
- [x] Step 12: Real end-to-end test with official server (`tests/e2e/real-java-server.spec.ts`): passed in 57.0s — wizard installed Minecraft Java 26.4.1 (~64 MB) from the official manifest with SHA-1 verification, wrote files, started the real server, waited for stable port-ready state, stopped gracefully via stdin, verified pid exit and zero leftover Java processes, and verified quit while running stops the server. Initial run hit a transient locator wait on the completion link; rerun passed with diagnostics removed.
- [x] Step 13: Documentation updated: `docs/ARCHITECTURE.md` (M3 modules, storage, lifecycle, IPC/security, limits), `COMPATIBILITY.md` (M3 runtime test matrix: real 26.4.1 + OpenJDK 25 verified on Linux; Windows NOT VERIFIED), `RISKS.md` (R-010 updated, R-012..R-015 added), `DECISIONS.md` (M3 implementation notes).
- [x] Step 14: Full verification passed (lint 0, typecheck 0, unit 132/132, integration 22/22, build 0, E2E 12/12, preload requires only electron, zero leftover Java processes, `git diff --check` 0). M3 final report written below; stopped for owner verification and independent review.

## Independent review fixes (2026-12-18)
Independent review passed on security and lifecycle and found 1 medium wizard bug plus 2 minor issues. All were fixed on `milestone/m3-java-lifecycle`; not merged to `main`, not tagged.
- Medium bug (`src/renderer/src/pages/CreateServerPage.tsx`): changing `selectedVersionId` now invalidates cached details/Java/install state (`details`, `detailsStatus`, `javaStatus`, runtimes, selected Java, install status/error/progress) and cancels in-flight installation loads with a request counter, so auto-select runs again for the new required Java major. Entering Step 4 also invalidates stale details (`details.id !== selectedVersionId`) or a previous details error so the new version reloads. New E2E test in `tests/e2e/create-server-wizard.spec.ts`: goes to Step 4 for the latest release (Java 25), Back to Version, selects `1.21.1`, returns to Step 4, and verifies "This Minecraft version requires Java 21." appears and the Java 25 requirement text is gone.
- Minor UX (`src/modules/server-management/install.ts`): pre-checks `serverStore.list()` for duplicate name (case-insensitive) and duplicate directory (via exported `normalizeDirectory`) before metadata fetch, `prepareTargetDirectory` and `downloadServerJar`; the atomic `serverStore.add()` duplicate check stays as the race guard. New integration test verifies duplicate name and duplicate directory return before the target directory is created and with zero download calls; existing invalid-Java test now uses a distinct name.
- Minor cleanups: `goNextFromConfig` derives `platform` from `settings.defaultServerDirectory` when settings are loaded (fallback `form.directory.startsWith('/')`); removed unused `issues` array in `src/main/ipc.ts` (`versions:details`).
- Verification after fixes: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` exit 0 (15 files, 132/132); `npm run test:integration` exit 0 (5 files, **23/23**; install 9); `npm run build` exit 0; `xvfb-run -a npm run test:e2e` exit 0 (**13/13** in 57.4s: wizard test 2/2 incl. new version-change test, real-java-server 1/1 in 43.3s). After the last test-only name fix in `install.test.ts`, `npm run lint`, `npm run typecheck` and `npm run test:integration` were rerun and passed (exit 0, 23/23); source code and E2E files did not change after the passing full run.

## Owner manual testing follow-up (2026-12-18)
Owner live testing on `milestone/m3-java-lifecycle` found older releases failing at Step 4 and asked for local address display and Online mode help. All items were fixed on `milestone/m3-java-lifecycle`; not merged to `main`, not tagged.
- Manifest host check (read-only, 2026-12-18): fetched every `type: "release"` entry in `version_manifest_v2.json` (105 releases). 67 releases use `https://piston-data.mojang.com/...` (`1.9` to `26.4.1`); 32 use `https://launcher.mojang.com/...` (`1.2.5` to `1.8.9`); 6 releases have no `downloads.server` field (`1.0`, `1.1`, `1.2.1`, `1.2.2`, `1.2.3`, `1.2.4`). Recorded in `COMPATIBILITY.md` and `DECISIONS.md` ADR-011.
- `src/modules/server-management/mojang-metadata.ts`: `ALLOWED_DOWNLOAD_HOSTS` now includes `launcher.mojang.com`; a release without `downloads.server` returns the distinct code `no_server_download`; a server URL on another host returns `unsupported_host`; other malformed metadata stays `invalid_data`. `src/shared/minecraft.ts` and `src/shared/ipc.ts` add `no_server_download`; `src/main/ipc.ts` maps `no_server_download` to `invalid_data` for `versions:list` (the manifest path never produces it).
- `src/renderer/src/pages/CreateServerPage.tsx` + `src/renderer/src/i18n/en.json`: Step 4 shows separate messages for `no_server_download`, `unsupported_host`, `invalid_data` and `hash_mismatch`; only `network`/`timeout`/`http` (and unknown) use the internet-connection message.
- Local connection address: My Servers cards show `Local address: localhost:<port> (Port <port>)` from the server record, and the wizard Completion summary shows `Local address` / `localhost:<port> (Port <port>)`. No public/remote IP is shown (Networking is M9).
- Online mode: default stays `true`; helper text explains it verifies official Minecraft accounts and can be unchecked for offline/local play without account verification (`online-mode=false`). Added `.checkbox-field` style.
- Tests: unit `mojang-metadata` expanded 9 → 13 tests (`launcher.mojang.com` allowed and parsed, fetched `launcher.mojang.com` details, `no_server_download`, `unsupported_host`); E2E wizard adds a test that selects `1.2.4` and sees the no-download message with no internet-connection text, plus Online mode default/help assertions; E2E `servers-dashboard` checks `Local address: localhost:25570 (Port 25570)` from a real record; real-server E2E checks `localhost:<port> (Port <port>)` on Completion and My Servers.
- Verification after follow-up fixes: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` exit 0 (15 files, **136/136**); `npm run test:integration` exit 0 (5 files, **23/23**); `npm run build` exit 0; `xvfb-run -a npm run test:e2e` exit 0 (**14/14** in 50.3s; real-java-server 1/1 in 37.5s; create-server-wizard 3/3; servers-dashboard 2/2).

## Owner manual verification results (2026-12-18, Linux)
Owner manual verification on Zorin OS 18.2 x64 is complete and passed ("everything works great"):
1. Visual check of Create Server wizard, My Servers and Dashboard in Light and Dark themes: passed.
2. Real server creation and start/stop: passed.
3. Local address display (`localhost:<port>`): verified live.
4. Step 3 `Online mode` helper text: verified live.
5. Step 4 `1.8.9` version details load (`launcher.mojang.com`): verified live.
6. Step 4 `1.2.4` dedicated `no_server_download` message: verified live.
- Interactive checks requested for the M3 manual pass (native Browse... dialogs and official external link clicks) were approved by the owner.
- Independent review passed on security and lifecycle; its review fixes are committed as `1b13479` and `e73f38c`.
- Windows-specific behavior, paths, Windows Java vendor folders, `taskkill` tree termination, and real Java 8/17 server runs remain **NOT VERIFIED**.
- **Milestone 3 is CLOSED** (owner verified + independent review passed). Merged to `main` with `git merge --no-ff` and tagged `m3-done`. Next milestone: **M4**, to start in a new session.

## Owner answers applied (M3)
- Q1: `userData/servers.json` schema v1 atomic with corrupt recovery; each server in its own directory; names unique case-insensitive; default dir `<defaultServerDirectory>/<safe-name>`.
- Q2: Only `type: "release"` versions, all releases, latest stable highlighted.
- Q3: Auto-select runtime matching `requiredMajor`; `< required` incompatible (block + guided links); `> required` allowed with warning; manual Browse… for `java` executable validated by running `<chosen> -version`; store `javaExecutablePath` per server.
- Q4: One "Max RAM (MB)" field (pre-filled from `settings.ram.maxRamMb`; `-Xms` from `settings.ram.minRamMb` capped at server max); validated 256–65536.
- Q5: On quit, gracefully stop all running/starting servers before exit; guard recursive quit events.
- Q6: Stop timeout 30 s default, configurable/injectable for tests.
- Q7: Refuse existing non-empty target directory; allow any valid absolute path.
- Q8: Cleanly restartable download (delete `.part` on error/mismatch/cancel).
- Q9: Extra `server.properties` fields: `motd`, `online-mode`, `pvp`, `view-distance`, `white-list`.
- Extra constraints: external links via `shell.openExternal` only after strict HTTPS allowlist in main; `servers:install` rejects unless `eulaAccepted === true`; real E2E waits for stable/ready server state and checks zero leftover Java processes; Windows paths and `taskkill` marked NOT VERIFIED.

## M2 progress
- [x] Step 1: Branch `milestone/m2-app-shell` from `main`; skill `.agents/skills/playwright-best-practices/` + `skills-lock.json` committed; ADR-006..009 in `DECISIONS.md`; `STATUS.md` updated.
- [x] Step 2: Settings schema (`src/shared/settings.ts`, `tests/unit/settings-schema.test.ts`): 17/17 passed; typecheck passed.
- [x] Step 3: Settings store (`src/modules/configuration/settings-store.ts`, `tests/unit/settings-store.test.ts`, `tsconfig.node.json` modules include): 10/10 passed; typecheck passed.
- [x] Step 4: Navigation restriction (`src/main/navigation.ts`, `tests/unit/navigation.test.ts`): 8/8 passed; typecheck passed.
- [x] Step 5: Typed IPC + main handlers (`src/shared/ipc.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `tests/unit/ipc.test.ts`): 12/12 passed; typecheck passed.
- [x] Step 6: Preload bridge (`src/preload/index.ts`, `tests/unit/preload-contract.test.ts`): 3/3 passed; build OK; `dist/preload/index.js` only `require("electron")`.
- [x] Step 7: i18n structure (`src/renderer/src/i18n/en.json`, `i18n/index.ts`, `tests/unit/i18n.test.ts`): 5/5 passed; typecheck passed.
- [x] Step 8: Shell, hash router, sidebar, placeholder pages, About, Partners; replaced M1 smoke test with `tests/e2e/app-shell.spec.ts`: 1/1 passed.
- [x] Step 9: Themes + Settings UI (auto-save on change with optimistic update/revert; validate/save on blur/Enter; Browse… via typed IPC).
- [x] Step 10: E2E persistence/security tests (`settings-persistence.spec.ts` 4/4, `ipc-security.spec.ts` 3/3, `app-shell.spec.ts` 1/1 = 8/8 passed); `app-info` unit test updated (3/3).
- [x] Step 11: Docs updated (`docs/ARCHITECTURE.md`, `DECISIONS.md`, `COMPATIBILITY.md`, `RISKS.md`).
- [x] Step 12: Full verification + final M2 report (below); stopped for owner verification and independent review.

## Owner verification follow-up (2026-12-17)
- Independent review passed on the security core, settings store, IPC, preload, and tests. Two non-blocking notes are carried forward to M3/M6: (1) register IPC handlers before `openMainWindow()` in `src/main/index.ts`; (2) also block `will-redirect`.
- Owner manual visual check on Zorin OS found a small layout shift in Settings: `.saved-status` changed height while saving and when "Saved" rendered. Fixed in `src/renderer/src/styles.css`: `.saved-status` now uses `line-height: 1.5` and `min-height: 1.5em` so the empty and filled states have the same height. `scrollbar-gutter: stable` on `.content` was not needed: the document scrolls and the Settings page stays taller than the viewport at the default and minimum window sizes.
- Measured with Playwright Electron under Xvfb: `.saved-status` height is 20.390625 px both when empty and when "Saved" renders (difference 0 px); document `scrollHeight` 1524 px vs viewport `innerHeight` 613 px.
- Re-ran full verification after the fix: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` exit 0 (7 files, 58/58); `npm run build` exit 0; `xvfb-run -a npm run test:e2e` exit 0 (8/8).
- The two non-blocking independent review notes stay carried forward to M3/M6: (1) register IPC handlers before `openMainWindow()` in `src/main/index.ts`; (2) also block `will-redirect`.

## Owner manual verification results (2026-12-17, Linux)
Owner manual verification on Zorin OS 18.2 x64 passed:
1. Visual check in Light and Dark themes, at the default 1024x680 and minimum 760x520 window sizes, and on sidebar pages: OK. No layout issues and no vertical flicker when toggling settings after commit `5acadf4`.
2. Native Browse… directory picker buttons in Settings: tested live with real folder selection; saving confirmed.
- Windows-specific behavior, dialogs, and paths remain **NOT VERIFIED** (Linux host only).
- **Milestone 2 is CLOSED** (owner verified + independent review passed). Next milestone: **M3**, ready to start in a new session after merge/tag per `ROADMAP.md`.

## Owner answers applied (M2)
- Q1: `minRamMb=512`, `maxRamMb=2048` (ints 256–65536, min<=max), `notifications=true`, `logRetentionDays=14` (1–365), `language='en'`.
- Q2: default server dir `Documents/CubiDock/servers`, download dir `Downloads/CubiDock`; absolute-path validation only; no directory creation in M2.
- Q3: native Browse… directory picker buttons via `dialog.selectDirectory`; handler unit-tested; automated dialog clicks NOT VERIFIED.
- Q4: default theme Light (Light/Dark only); auto-save immediately on change for theme/notifications/language; validate and save on commit (blur or Enter) for path/numeric inputs; inline errors; invalid values never persisted.
- Q5: `playwright-best-practices` installed locally by owner into `.agents/skills/playwright-best-practices`; dev-only guidance, not bundled; committed with `skills-lock.json`.

---

# M2 Final Report (AGENT_RULES §11)

Date: 2026-12-16. Branch: `milestone/m2-app-shell`.

## 1. Features and labels
- App shell, sidebar, 8 hash routes in order, active state, unknown-route fallback: **IMPLEMENTED AND VERIFIED** (E2E `app-shell`).
- Light/Dark themes via CSS variables, `html[data-theme]`, saved theme applied before first render, window `backgroundColor` matches theme, preference persists across restarts: **IMPLEMENTED AND VERIFIED** on Linux (functional behavior E2E `settings-persistence`; visual appearance at default and minimum window size owner-verified on Zorin OS 18.2 x64; Windows **NOT VERIFIED**).
- Honest placeholders for Dashboard, My Servers, Create Server, Backups, Networking ("not available yet", no interactive controls): **IMPLEMENTED AND VERIFIED** (E2E).
- Partners neutral empty state ("No partners yet.", no links/images/controls): **IMPLEMENTED AND VERIFIED** (E2E).
- About page with app version and exact required disclaimer: **IMPLEMENTED AND VERIFIED** (E2E + unit).
- Settings schema v1, defaults, strict validation (unknown keys, types, ranges, absolute-path rules): **IMPLEMENTED AND VERIFIED** (unit 17/17; E2E invalid values never persisted).
- Settings store (`userData/settings.json`): serialized atomic writes, corrupt/invalid backup preserved and recovery notice shown: **IMPLEMENTED AND VERIFIED** (unit 10/10; E2E corrupt JSON and schema-invalid recovery).
- Settings UI: theme/notifications/language auto-save on change; paths and numeric fields validate/save on blur or Enter; inline errors; app info shows name/version/settings file path: **IMPLEMENTED AND VERIFIED** (E2E).
- Native Browse… folder buttons via `dialog.selectDirectory`: **IMPLEMENTED AND VERIFIED** on Linux — IPC handler/validation unit-tested and invalid purpose E2E-tested; owner tested live with real folder selection and confirmed saving on Zorin OS 18.2 x64. Automated native dialog clicks are still NOT VERIFIED; Windows dialog behavior is **NOT VERIFIED**.
- Typed IPC with sender/frame checks, main-process validation, narrow preload bridge, exact navigation allowlist, denied new windows, strict CSP: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit + E2E); Windows **NOT VERIFIED**.
- English i18n resource catalog + typed `t()` helper with interpolation/fallback: **IMPLEMENTED AND VERIFIED** (unit 5/5).
- No new runtime dependencies added in M2: verified (`package.json` unchanged).

## 2. Files and commits
Main/preload/shared: `src/main/index.ts`, `src/main/navigation.ts`, `src/main/ipc.ts`, `src/preload/index.ts`, `src/shared/settings.ts`, `src/shared/ipc.ts`, `src/shared/app-info.ts`.
Modules: `src/modules/configuration/settings-store.ts`.
Renderer: `src/renderer/src/{App.tsx,main.tsx,styles.css,global.d.ts,routes.ts,router.ts,theme.ts}`, `components/Sidebar.tsx`, `pages/{NotAvailablePage,PartnersPage,AboutPage,SettingsPage}.tsx`, `i18n/{en.json,index.ts}`.
Tests: unit `tests/unit/{app-info,settings-schema,settings-store,navigation,ipc,preload-contract,i18n}.test.ts`; E2E `tests/e2e/{helpers.ts,app-shell.spec.ts,settings-persistence.spec.ts,ipc-security.spec.ts}` (M1 `window-smoke.spec.ts` removed).
Docs/memory: `docs/ARCHITECTURE.md`, `DECISIONS.md` (ADR-006..009 + implementation notes), `COMPATIBILITY.md`, `RISKS.md`, `STATUS.md`; skill `.agents/skills/playwright-best-practices/` + `skills-lock.json`.

Commits on `milestone/m2-app-shell`:
- `50aa47c` chore(m2): add approved local playwright-best-practices skill and lockfile
- `7ee31d9` docs(m2): record M2 decisions and progress
- `ab0c2cb` feat(m2): add settings schema and validation
- `7ddb8b0` feat(m2): add atomic settings store with corruption recovery
- `5faeeab` feat(m2): restrict main-window navigation
- `0ee32b0` feat(m2): add typed validated IPC handlers and preload bridge
- `703ce1e` feat(m2): add i18n resource structure
- `4b80832` feat(m2): add app shell, themes, settings UI and E2E tests
- `4b967fb` docs(m2): update architecture, compatibility and risk records
- later commits: localize sidebar navigation label (i18n) and this final report.

## 3. Verification commands and results
Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; project-local Node v24.24.0 / npm 11.21.3 via PATH prefix; Electron 45.7.0; Playwright E2E uses `chromiumSandbox: true` and isolated temporary `XDG_CONFIG_HOME`/`APPDATA` (real user config untouched).

- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0 (node, web, test configs).
- `npm test` → exit 0, 7 test files, **58/58 tests passed** (settings-schema 17, ipc 12, settings-store 10, navigation 8, i18n 5, app-info 3, preload-contract 3).
- `npm run build` → exit 0 (`tsc` + Vite, 28 modules; `dist/` has `main`, `modules`, `preload`, `renderer`, `shared`; skill not bundled).
- `xvfb-run -a npm run test:e2e` → exit 0, **8/8 tests passed** (app-shell 1/1, ipc-security 3/3, settings-persistence 4/4; includes real restarts, corrupt-file recovery, invalid IPC payloads, blocked navigation/new windows, strict CSP, bridge shape).
- `timeout --kill-after=3s 15s xvfb-run -a npm run dev` → exit 124 as expected; logs `[cubidock] Vite ready: http://127.0.0.1:5173/` and `[cubidock] main window ready`; non-fatal Wayland/Vulkan and NSS root-cert warnings; no leftover dev processes.
- `grep -nE "require\(" dist/preload/index.js` → only comment line 5 and `const electron_1 = require("electron");` line 6.
- `git diff --check` → exit 0; `git status --short` → clean after final commits.

## 4. Known bugs and limitations; features not implemented
Known bugs: no known critical defects.
Limitations:
- Visual appearance is not covered by headless E2E. Owner visually checked on Zorin OS (Light/Dark, default 1024x680 and minimum 760x520 window sizes, sidebar pages) after the `.saved-status` fix and passed with no layout issues and no vertical flicker. Windows visual checks are **NOT VERIFIED**.
- Native Browse… folder dialog clicks are not automated; owner manually tested live folder selection and confirmed saving on Linux. Windows dialog behavior is **NOT VERIFIED**.
- Playwright locators cannot be used immediately after a cancelled navigation attempt (test harness waits for the cancelled navigation); navigation blocking is verified via main-process `webContents` state and direct renderer DOM/bridge checks.
- Directory settings are validated only; directories are not created in M2.
- Only English (`en`) exists; other languages are not implemented.
- Windows behavior, paths, process handling and packaging are NOT VERIFIED on this Linux host.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7). `npm run dev` rebuilds main/preload once at start (no watch/HMR). Electron binary downloads lazily on first `require('electron')`.

Features not implemented in M2 (by design, later milestones): server creation/management, Java/Bedrock runtime handling, backups, networking/tunnel providers, real Partners content, log management (setting stored only), desktop notifications (setting stored only), downloads handling, P1/P2 features; M3 work not started.

## 5. Questions for owner; proposed next milestone
- No blocking product questions.
- Owner manual checks are complete and passed on Linux (Zorin OS 18.2 x64): visual check in Light/Dark at default and minimum window size (layout shift fix confirmed, no vertical flicker), and native Browse… folder picker with real folder selection and saving confirmed. Windows-specific behavior/dialogs/paths remain **NOT VERIFIED**.
- M2 is CLOSED and merged to `main` with tag `m2-done`. Next milestone, ready to start in a new session: **M3 per `ROADMAP.md`**. Main risks: verifying official Minecraft/Java version and download sources (no invented versions/URLs), Windows-specific paths/processes unverified, safe per-server file operations, and scope creep. P1 milestones (M8 Bedrock, M9 Networking) remain after M6 security review and M7 Windows installer/CI.

---

# M3 Final Report (AGENT_RULES §11)

Date: 2026-12-18. Branch: `milestone/m3-java-lifecycle` merged into `main` with `git merge --no-ff`; tagged `m3-done`. Owner verified on Zorin OS 18.2 x64 and independent review passed (after review fixes `1b13479` and `e73f38c`).

## 1. Features and labels
- Official Mojang version metadata (`piston-meta.mojang.com` manifest v2, release versions only, latest highlighted, strict HTTPS host allowlist, no redirects, version JSON SHA-1 verified against manifest, server download hosts `piston-data.mojang.com` and `launcher.mojang.com` verified across all 105 releases on 2026-12-18, `no_server_download` and `unsupported_host` distinct errors): **IMPLEMENTED AND VERIFIED** (unit mojang-metadata 13/13 with injected fetch; integration 1/1 real network; E2E wizard and real-server flow; owner verified live loading `1.8.9` details and the `1.2.4` `no_server_download` message).
- Java runtime detection (Linux `JAVA_HOME`, `PATH`, `/usr/lib/jvm`; `java -version` via `spawn` argument arrays; manual executable validation by running `<chosen> -version`): **IMPLEMENTED AND VERIFIED** on Linux for OpenJDK 25.0.5.1 and OpenJDK 21 detection, real `java -version` validation, and rejection of a non-Java executable (unit 8/8; integration 2/2). Windows vendor-folder discovery, Windows paths and Windows `java.exe`: **NOT VERIFIED**.
- Java compatibility rules (auto-select exact required major; `< required` blocks with guided official links; `> required` allowed with clear warning; per-server `javaExecutablePath` stored): **IMPLEMENTED, NOT VERIFIED** for real runs of the `< required` and `> required` branches and for the manual Browse… Java flow. Rules and IPC paths are unit-tested (java-version 9/9, ipc 21/21, wizard UI present); the host has only OpenJDK 25 and 21, no Java 8/17, no real older server was run, the warning branch was not exercised in E2E, and native Browse… dialog clicks are not automated. The exact-match path (Java 25 for latest 26.4.1) is **IMPLEMENTED AND VERIFIED** in the real E2E.
- Server download module (streaming to `server.jar.part`, progress events, size and SHA-1 verification, atomic rename, no overwrite, clean restart deleting `.part` on error/mismatch/cancel, timeout/cancel): **IMPLEMENTED AND VERIFIED** (integration 6/6 with local HTTP server; real E2E downloaded ~64 MB official jar and verified SHA-1).
- Installer orchestrator (EULA gate `eulaAccepted === true`, target validation, existing non-empty directory refusal, Java compatibility check, `server.jar` + `server.properties` + `eula.txt` writing only after EULA acceptance, registry add, cleanup of created files on failure, duplicate checks, `-Xms` cap from settings): **IMPLEMENTED AND VERIFIED** (integration 8/8; unit validation/registry; real E2E checked files on disk and properties keys; IPC unit/E2E confirm install rejected without EULA).
- Server registry (`userData/servers.json` schema v1, serialized atomic writes, corrupt-file backup and recovery notice, case-insensitive unique names, duplicate directory checks, per-server `javaExecutablePath`): **IMPLEMENTED AND VERIFIED** (unit 9/9 + registry 7/7; E2E corrupted `servers.json` preserved + notice shown; real E2E checked registry stores chosen `javaExecutablePath`).
- Process lifecycle manager (real Java spawn with `-jar server.jar nogui`, `shell: false`, `-Xms`/`-Xmx`, status `running` only after spawn event and live pid, graceful stdin `stop`, 30 s injectable timeout then process-group termination, crash detection, restart, bounded output tail, `shutdownAll`): **IMPLEMENTED AND VERIFIED** on Linux (unit 8/8 with fake spawn; integration 5/5 with real compiled Java fixture jar; E2E servers-dashboard start/restart/stop/crash with real pid checks; real E2E official 26.4.1 server start, graceful stop, quit stop, zero leftover processes). Windows `taskkill /pid <pid> /T /F` tree kill: **NOT VERIFIED**.
- IPC + preload bridge (16 channels incl. events; sender/frame validation; payload validation; narrow `window.cubidock`; inline channel strings; standalone sandboxed preload): **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit ipc 21/21, preload 3/3; E2E ipc-security 3/3; `dist/preload/index.js` only `require("electron")`; build).
- External link allowlist (renderer sends only link id; main maps `eula`/`adoptium`/`java` to exact allowlisted HTTPS URLs; `shell.openExternal`): **IMPLEMENTED AND VERIFIED** at unit level (3/3: only allowlisted ids/URLs, rejects arbitrary URLs/http/unknown ids); actual click opening the system browser from the UI is **NOT VERIFIED** in automated E2E.
- Create Server wizard (5 steps: Edition with Bedrock disabled, Version release list + latest badge, Configuration with all validators and default directory `<defaultServerDirectory>/<safe-name>`, Installation with Java runtime list/requirement/EULA gate, Completion with Start Server and local address with port; Step 3 Online mode default `true` with helper text; Step 4 distinct messages for `no_server_download`, `unsupported_host`, `invalid_data`, `hash_mismatch` vs network errors): **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (E2E create-server-wizard 3/3; real E2E full install + first start; owner visual and live manual verification on Zorin OS 18.2 x64 passed). Automated native Browse... directory dialog and Browse... Java picker clicks: **NOT VERIFIED** in automation (handlers unit-tested; native dialogs not clicked by E2E); owner approved interactive checks for native dialogs in the manual pass.
- My Servers and Dashboard real data (real cards with local address `localhost:<port> (Port <port>)` from the server record, Start/Stop/Restart, live statuses and counts via `servers:list` + `servers:status-changed`, corrupted-registry recovery notice): **IMPLEMENTED AND VERIFIED** (E2E servers-dashboard 2/2; real E2E Dashboard counts 1/0/1, My Servers status Stopped after stop and local address shown; app-shell updated; owner visual and live manual verification on Zorin OS 18.2 x64 passed).
- Graceful quit of all running/starting servers with recursive-quit guard: **IMPLEMENTED AND VERIFIED** on Linux (unit lifecycle/ipc; E2E fixture and real E2E: quitting while the real server ran stopped Java and left zero processes in the server directory).
- `server.properties` extra fields (`motd`, `online-mode`, `pvp`, `view-distance`, `white-list`) with strict validation and defaults: **IMPLEMENTED AND VERIFIED** (unit validation; integration 8/8; real E2E checked written keys).
- No new runtime dependencies added in M3: verified (`package.json` only adds the `test:integration` script; no dependency changes).
- Windows support (paths, Java vendor folders, `taskkill` tree termination, native dialogs, visible UI): **NOT VERIFIED** (Linux host only). Owner visual verification on Linux passed on Zorin OS 18.2 x64 (Create Server wizard, My Servers and Dashboard in Light and Dark themes); Windows visual verification remains **NOT VERIFIED**.

## 2. Files and commits
Shared: `src/shared/{java,servers,server-registry,minecraft,server-runtime,ipc}.ts`.
Main/preload: `src/main/{ipc,index,external-links}.ts`, `src/preload/index.ts`.
Modules: `src/modules/java-runtime/detection.ts`; `src/modules/server-management/{hash,mojang-metadata,download,server-store,install,lifecycle}.ts`.
Renderer: `src/renderer/src/{App.tsx,useServers.ts,styles.css,i18n/en.json}`, `pages/{CreateServerPage,ServersPage,DashboardPage}.tsx`.
Tests: unit `tests/unit/{java-version,servers-validation,server-registry,mojang-metadata,java-detection,server-store,lifecycle,ipc,preload-contract,external-links}.test.ts` (plus existing M2 tests); integration `tests/integration/{mojang-metadata,java-detection,download,install,lifecycle}.test.ts`; E2E `tests/e2e/{helpers,app-shell,create-server-wizard,ipc-security,settings-persistence,servers-dashboard,real-java-server}.spec.ts`; `vitest.integration.config.mts`; `tsconfig.test.json`; `package.json` (`test:integration` script).
Docs/memory: `docs/ARCHITECTURE.md`, `COMPATIBILITY.md`, `RISKS.md`, `DECISIONS.md` (ADR-010..014 + M3 notes), `STATUS.md`.

Commits on `milestone/m3-java-lifecycle`:
- `1ee21f1` chore(m3): branch setup, carried review fixes and verified sources
- `ab5330d` feat(m3): add shared server model, validators and Java version logic
- `680e66c` feat(m3): add Mojang metadata client with hash verification
- `52b691c` feat(m3): add Java runtime detection and validation
- `75cda8f` feat(m3): add verified restartable server jar download
- `df56919` feat(m3): add atomic server registry store with recovery
- `a393751` feat(m3): add server installer orchestrator with EULA gate
- `dd07adf` feat(m3): add server process lifecycle manager
- `a267157` feat(m3): add M3 IPC handlers, preload bridge and link allowlist
- `055506d` feat(m3): add Create Server wizard UI
- `19f4544` feat(m3): add My Servers and Dashboard with real data
- `d5b62c6` test(m3): add real end-to-end test with official Minecraft server
- `41c87bb` docs(m3): update architecture, compatibility, risks and decisions
- `0ff53df` docs(m3): add M3 final verification report
- `1b13479` fix(m3): apply independent review fixes
- `e73f38c` fix(m3): support older Mojang download hosts and clarify server UI
- closing commit: update `STATUS.md` with owner verification, final verified counts and M3 close.

## 3. Verification commands and results
Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; project-local Node v24.24.0 via PATH prefix `/home/enea/progetti/cubidock/.tooling/node/bin`; Electron 45.7.0; Playwright 1.66; OpenJDK 25.0.5.1 (default `/usr/bin/java`) and OpenJDK 21 (`/usr/lib/jvm/java-21-openjdk-amd64`); real network to `piston-meta.mojang.com`/`piston-data.mojang.com`; latest release at test time 26.4.1 (requires Java 25). E2E uses isolated temporary `XDG_CONFIG_HOME`/`APPDATA` and temp server directories; real user config untouched.

- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0 (node, web, test configs).
- `npm test` → exit 0, 15 files, **136/136 tests passed** (java-version 9, servers-validation 12, server-registry 7, mojang-metadata 13, java-detection 8, server-store 9, lifecycle 8, ipc 21, preload-contract 3, external-links 3, plus M2 files).
- `npm run test:integration` → exit 0, 5 files, **23/23 tests passed** (mojang-metadata 1 real network; java-detection 2 real host; download 6 local HTTP; install 9 incl. early duplicate check; lifecycle 5 real compiled Java fixture jar, incl. timeout process-tree termination).
- `npm run build` → exit 0 (`tsc` node + Vite renderer, 34 modules).
- `xvfb-run -a npm run test:e2e` → exit 0, **14/14 tests passed** in 50.3s: app-shell 1, create-server-wizard 3 (incl. version-change reload and `1.2.4` `no_server_download` message), ipc-security 3, real-java-server 1 (37.5s), servers-dashboard 2, settings-persistence 4. Real E2E passed: official 26.4.1 download (~64 MB) with SHA-1, files/properties/eula checks, registry `javaExecutablePath`, local address on completion and My Servers, start, stable port-ready state, graceful stdin stop, pid exit + zero leftover Java processes for the server directory, Dashboard counts, start again then quit while running → Java stopped and zero leftover processes. (Earlier isolated run before fixes had a transient completion-link wait; later full runs passed; see limitations.)
- `grep -n "require(" dist/preload/index.js` → only comment line 5 and `const electron_1 = require("electron");` line 6.
- Post-suite `ps -eo pid,args | grep -E "java .*server\.jar|fixture-server|lifespan"` → none (zero leftover Java processes).
- `git diff --check` → exit 0; `git status --short` → clean after final commit.
- `git log main..HEAD` → all M3 commits on `milestone/m3-java-lifecycle`; merged into `main` with `git merge --no-ff`; tag `m3-done` created on `main`.

## 4. Known bugs and limitations; features not implemented
Known bugs: no known critical defects. One transient E2E failure occurred on the first run of `real-java-server.spec.ts` (completion link locator timed out after the server became ready); the rerun with diagnostics and the full-suite run both passed. The root cause was not identified; watch for flakiness during owner/reviewer runs.

Limitations:
- Windows paths, Windows Java detection and vendor folders, `taskkill` process-tree termination, Windows dialogs and Windows UI are **NOT VERIFIED** (Linux host only).
- Java 8 and 17 paths are unit-tested only; the `< required` block and `> required` warning were not exercised against real servers/Java versions (host has OpenJDK 25 and 21); **real Java 8/17 server runs are NOT VERIFIED**. Exact-match auto-selection (Java 25 for 26.4.1) is verified in the real E2E; metadata for `1.8.9` was verified live in the wizard, not by running that server.
- Native Browse... directory and Java-executable dialogs were not clicked by automated tests; the manual Java validation logic is unit-tested and executed in main, and native dialog interactive checks were approved by the owner for the manual pass; automated native dialog clicks remain **NOT VERIFIED automatically**.
- Clicking EULA/Java links to open the system browser is unit-tested at the allowlist level; owner approved interactive checks for official external link clicks in the manual pass; automated external browser launch remains **NOT VERIFIED automatically**.
- Visual appearance passed owner manual verification on Zorin OS 18.2 x64 (Light and Dark themes for Create Server wizard, My Servers and Dashboard); Windows visual checks remain **NOT VERIFIED**.
- Real-server E2E depends on network access to Mojang and Java 25; offline runs fail honestly. Only the latest release (26.4.1) was run for real.
- Status is in-memory in the main process; after an app restart with no cleanup, stale running processes are not reconciled (quit path stops servers, and crash detection runs while the app lives). Not required in M3; relevant for later milestones.
- No server delete/rename/edit after creation; no console/log viewer; no player list; no backups/networking (later milestones); Dashboard is counts-only (no recent activity/monitoring; M5). Backups and Networking remain honest placeholders.
- Release-only versions are listed; snapshots/old versions are not. Download retries restart from zero (no resume). SHA-1 is the hash provided by the manifest (weak by modern standards; full audit M6).
- EULA page at `minecraft.net` timed out via `curl` on this host on 2026-12-18; only the `aka.ms` redirect target was verified; the app opens the official link in the user's browser.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7). `npm run dev` rebuilds main/preload once at start (no watch/HMR); Electron binary downloads lazily on first `require('electron')`.

Features not implemented in M3 (by design, later milestones): console, file manager, configuration editor (M4); monitoring/logs/player management (M5); backups, Bedrock edition (wizard shows Bedrock disabled), networking/tunnel providers (M8–M9); delete/rename server flows; packaging/installer (M7).

## 5. Questions for owner; proposed next milestone
- No blocking product questions.
- Owner manual verification on Zorin OS 18.2 x64 is complete and passed; independent review passed after review fixes `1b13479` and `e73f38c`; windows-specific behavior and real Java 8/17 server runs remain **NOT VERIFIED**.
- **M3 is CLOSED** (owner verified + independent review passed), merged into `main` with `git merge --no-ff`, and tagged `m3-done` on `main`.
- Proposed next milestone: **M4 per `ROADMAP.md`** (server console, file manager, configuration editor), to start in a new session. Main risks: per-server filesystem safety and path traversal, log/stream buffering and memory bounds, large output volume, Windows path/process differences, and scope creep.

---

# M4 Final Report (AGENT_RULES §11)

Date: 2026-12-18. Branch: `milestone/m4-console-files-config` (branched from `main` at `361a6e0`), merged into `main` with `git merge --no-ff`; tagged `m4-done`. Implementation complete; independent review passed on security, lifecycle, path-safety, config validation, IPC and tests, and its two minor findings were fixed in `fda2c7b`. Owner manual verification on Zorin OS 18.2 x64 passed functionally (2026-12-18), five full-screen layout/usability polish items were fixed in `ae5d4e1`, and the owner visual re-check of the polished layout passed on 2026-12-19. **Milestone 4 is CLOSED** (owner verified + independent review passed).

## 1. Features and labels
- Server detail route `#/servers/<id>` with tabs Console / Files / Configuration, Start / Stop / Restart controls (same disabled/busy/error rules as My Servers; added in `ae5d4e1`), "Open server directory" and "Delete server" actions, "Console" links from My Servers cards, sidebar unchanged (8 items) with "My Servers" highlighted on `#/servers/<id>`: **IMPLEMENTED AND VERIFIED** (E2E app-shell, server-console incl. Restart, Stop and Start from the detail page, file-manager, config-editor, delete-server; real official-server E2E).
- Full-window layout (sticky desktop sidebar, full-width content, responsive Dashboard stat and My Servers card grids, wider Settings and Create Server panel, taller console pane and file editor), hidden default Electron menu bar (`Alt` shows it) and accurate Settings help texts for active fields (`defaultServerDirectory`, `downloadDirectory`, `ram`): **IMPLEMENTED AND VERIFIED** on Linux (Zorin OS 18.2 x64) — added in `ae5d4e1`, automated tests and checks pass, and the owner visual re-check on 2026-12-19 passed across Dashboard, Create Server, Settings and Server Detail (full-screen layout, sticky sidebar, updated help texts, hidden menu bar, detail-page Start/Stop/Restart controls, Configuration/Files/Console). Windows visual/OS behavior and automated native Save dialog / OS file-manager shell clicks remain **NOT VERIFIED** / **NOT VERIFIED automatically**. `notifications` and `logRetentionDays` keep honest later-milestone help texts.
- Console: 2000-line ring buffer per server in main; main stores ISO timestamps, UI/export show local `HH:mm:ss`; `stdout`/`stderr`/`system` streams with stderr styled as errors; system lines for start/stop/crash/command errors; command input enabled only when status is `running`; log export via native Save dialog defaulting to `<server>-console-<timestamp>.log` in `settings.downloadDirectory`; Clear view clears the UI view only: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit console-hub 6/6; integration console-routing 1/1 with two real Java fixtures; E2E server-console 1/1 for live output, timestamps, scroll follow, detail-page Restart/Stop/Start, command routing to the right server only, stderr styling, clear view, stopped input disabled and command error system line; real official-server E2E console history system lines, disabled input when stopped, real `list` command response while running). Native Save dialog handler (default name/directory, content, write/cancel/error) is unit-tested with injected dialog; **owner manual verification on Linux passed live** (native Save dialog and exported file); automated native Save dialog clicks and export-to-file via the real dialog remain **NOT VERIFIED automatically**.
- File manager: browse folders with breadcrumbs; view/edit/save allowed text types `.txt .properties .json .yml .yaml .conf .cfg .log .mcfunction .md` (max 256 KiB read/edit); max 2000 listed entries with truncation notice; protected files `server.jar`, `eula.txt`, `server.properties` cannot be edited or deleted in the generic file manager (`server.properties` tells the user to use the Configuration tab); symlinks listed but not openable or deletable; delete single files or empty folders only with explicit confirmation dialog and `confirmed: true` in main; non-empty folders refused with a clear message; no create, rename, upload, download or move; traversal, absolute paths, drive/UNC/device paths rejected in main: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit path-safety 15/15; integration file-service 12/12 incl. listing/truncation, atomic save, traversal, file/dir/root symlink refusal, protected files, confirmed deletion, non-empty refusal; E2E file-manager 1/1 incl. forged IPC payloads rejected and outside files intact; real official-server E2E edit/save/delete). Windows device names/UNC/drive rules are pure-logic unit-tested only; Windows filesystem behavior **NOT VERIFIED**.
- Configuration editor: structured fields for the 10 known keys (`server-port`, `max-players`, `gamemode`, `difficulty`, `level-name`, `motd`, `online-mode`, `pvp`, `view-distance`, `white-list`); preserves comments, unknown keys, order and CRLF; invalid-configuration banner with line numbers; Save disabled while values are invalid, structural errors exist, or `server.properties` is missing; main blocks saving unless status is `stopped` or `crashed`; atomic write with `O_NOFOLLOW`, 256 KiB limit; symlink/missing/invalid UTF-8 rejected: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit server-properties 11/11; integration server-properties 3/3; E2E config-editor 1/1 for inline validation, save preserving comments/unknown keys, duplicate-key and invalid-value banners with line numbers, missing-file notice, restore/save; real official-server E2E loads/saves real `server.properties` while stopped and shows disabled Save + running hint while running; unit IPC 31/31 covers main-enforced `server_active` gate). Automated UI check of the running hint uses the real server; the crashed-status UI branch was not exercised in E2E (status gate logic unit/integration tested).
- Safe server deletion (owner-approved scope extension, ADR-015): allowed only when status is `stopped`/`crashed` (main-enforced; blocked for `starting`/`running`/`stopping`); explicit choice "Remove from CubiDock only" (one confirmation) vs "Remove and delete server directory from disk" (shows full path, requires typing exact server name plus confirmation); strict path safety (registered directory only, canonical non-symlink directory, `realpath` equality, refuses root/home/ancestors/system directories, default server/download/userData directories and direct children of root); custom recursive walker unlinks symlinks without following; missing directory removes the registry entry, returns `directoryMissing: true`, and the delete dialog stays open with a clear notice and a "Back to My Servers" button; registry kept on partial error; runtime deleting gate blocks concurrent start: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit delete-server 10/10, server-store 9/9, lifecycle 8/8; integration delete-server 5/5 and lifecycle 5/5 with real Java running block, remove-only, delete-files with nested symlinks unlinked not followed, symlink directory refused, missing directory; E2E delete-server 1/1 with running UI block + main rejection, cancel, remove-only keeping files, delete-files requiring exact name and removing directory/registry, missing-directory notice and return via "Back to My Servers"; real official-server E2E delete dialog cancel). Windows delete/symlink behavior **NOT VERIFIED**.
- "Open server directory": validates registered server id, checks directory existence, calls `shell.openPath` in main; errors shown in UI: **IMPLEMENTED AND VERIFIED** at unit/IPC level (unit with injected shell; E2E button enabled and unknown-id rejection); **owner manual verification on Linux passed live** (OS file manager opened); automated real OS file-manager opening remains **NOT VERIFIED automatically**.
- M4 IPC/preload bridge: new `files` (`list`, `read`, `save`, `delete`) and `config` (`get`, `save`) namespaces; `servers` adds `consoleHistory`, `sendCommand`, `exportConsole`, `openDirectory`, `delete`, `onConsoleLine`; sender/frame/payload validation in main; preload remains standalone: **IMPLEMENTED AND VERIFIED** (unit ipc 31/31 + preload 3/3; E2E ipc-security 3/3 and app-shell bridge shape; build; `dist/preload/index.js` only `require("electron")`).
- No new runtime or dev dependencies added in M4: **VERIFIED** (`git diff main..HEAD -- package.json package-lock.json` is empty).
- Windows behavior (paths, device names, UNC, symlink/delete, `taskkill`, dialogs, visible UI): **NOT VERIFIED** (Linux host only).

## 2. Files created or modified; commits
Shared: `src/shared/{file-manager,server-console,server-properties,server-delete}.ts` (new); modified `src/shared/{ipc,server-runtime,servers}.ts`.
Main/preload: modified `src/main/{index,ipc}.ts`, `src/preload/index.ts`.
Modules: new `src/modules/file-management/{path-safety,file-service,server-properties-service}.ts`, `src/modules/logging/console-hub.ts`, `src/modules/server-management/{delete-path-safety,delete}.ts`; modified `src/modules/server-management/{lifecycle,server-store}.ts`.
Renderer: new `src/renderer/src/pages/ServerDetailPage.tsx`, `components/{ServerConsole,ServerFilesTab,ServerConfigTab,DeleteServerDialog}.tsx`; modified `App.tsx`, `routes.ts`, `router.ts`, `styles.css`, `i18n/en.json`, `pages/ServersPage.tsx` (detail controls in `ae5d4e1`: `ServerDetailPage.tsx`, `styles.css`, `en.json`; menu bar hidden in `src/main/index.ts`).
Tests: new unit `tests/unit/{path-safety,server-properties,console-hub,delete-server}.test.ts`; modified `tests/unit/{ipc,preload-contract}.test.ts`; new integration `tests/integration/{file-service,server-properties,delete-server,console-routing}.test.ts`; new E2E `tests/e2e/{server-console,file-manager,config-editor,delete-server}.spec.ts`; modified `tests/e2e/{app-shell,real-java-server}.spec.ts`; `tests/e2e/server-console.spec.ts` extended with detail-page lifecycle control checks in `ae5d4e1`.
Docs/memory: `docs/ARCHITECTURE.md`, `RISKS.md`, `COMPATIBILITY.md`, `DECISIONS.md` (ADR-015..017 + M4 notes), `STATUS.md`.

Commits on `milestone/m4-console-files-config` (`git log --oneline main..HEAD`):
- `dbf1bfe` chore(m4): branch setup and approved M4 ADRs
- `505948e` feat(m4): add shared M4 types and path-safety core
- `c990e11` feat(m4): add restricted file service
- `6e1895b` feat(m4): add server.properties parser, validator and config service
- `3368e01` feat(m4): add console command routing, stream tagging and safe server deletion
- `b8c16c0` feat(m4): add console hub, export writer and routing test
- `5221978` feat(m4): add M4 IPC handlers and preload bridge
- `ee98a3a` feat(m4): add server detail page and console UI
- `6018007` feat(m4): add file manager and configuration editor UI
- `45e7bf1` feat(m4): add open directory and safe server deletion UI
- `fe4ae2d` test(m4): extend real official-server E2E with console, files, config and delete checks
- `2fb660a` docs(m4): update architecture, risks, compatibility and decisions
- `f5df53f` docs(m4): add M4 final verification report
- `af38fd6` docs(m4): fix final report wording
- `fda2c7b` fix(m4): show notice when deleted server directory is missing
- `ae5d4e1` fix(m4): polish full-screen layout, settings help texts and detail controls
- closing commits: `dc819d3` update `STATUS.md` with owner manual verification results, polish commit and re-run verification counts; final closing commit records the passed owner visual re-check (2026-12-19), M4 closure, merge and tag `m4-done`.

## 3. Verification commands and results
Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; project-local Node v24.24.0 / npm 11.21.3 via PATH prefix `/home/enea/progetti/cubidock/.tooling/node/bin`; Electron 45.7.0; Playwright 1.66; OpenJDK 25.0.5.1 (default `/usr/bin/java`) and OpenJDK 21; real network to Mojang; latest release at test time 26.4.1. E2E uses isolated temporary `XDG_CONFIG_HOME`/`APPDATA` and temp server directories; real user config untouched. All checks were re-run after the review fixes in `fda2c7b` and again after the polish in `ae5d4e1`; the docs-only commit followed the passing run. After the polish, the first E2E run had one test-only strict-mode assertion failure (a duplicate "A ready" line after Restart); the assertion was changed to check the line count, then lint, typecheck and the full E2E suite were re-run and passed; unit, integration and build ran before that test-only change and no source code changed after them.

- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0 (node, web, test configs).
- `npm test` → exit 0, **19 files, 188/188 tests passed** (includes M4: path-safety 15, server-properties 11, console-hub 6, delete-server 10, server-store 9, lifecycle 8, ipc 31, preload-contract 3, plus M2/M3 suites).
- `npm run test:integration` → exit 0, **9 files, 44/44 tests passed** (includes M4: file-service 12, server-properties 3, delete-server 5, console-routing 1 with two real Java fixtures, lifecycle 5 with real Java; plus download 6, mojang-metadata 1 real network, install 9, java-detection 2).
- `npm run build` → exit 0 (`tsc -p tsconfig.node.json` + Vite, 41 modules).
- `xvfb-run -a npm run test:e2e` → exit 0, **18/18 tests passed** in 1.2m after the polish: app-shell 1, config-editor 1, create-server-wizard 3, delete-server 1 (incl. missing-directory notice and return via "Back to My Servers"), file-manager 1, ipc-security 3, real-java-server 1 (44.5s: real install/start/stop plus M4 console history, `list` command, file edit/save/delete, config load/save, running save block, delete cancel, quit while running with zero leftover processes), server-console 1 (incl. detail-page Restart, Stop and Start), servers-dashboard 2, settings-persistence 4.
- `grep -n "require(" dist/preload/index.js` → only comment line 5 and `const electron_1 = require("electron");` line 6.
- Post-suite `ps -eo pid,args | grep -E "java .*server\.jar|fixture-server|lifespan"` → none (zero leftover Java processes).
- `git diff --check` → exit 0.
- `git diff main..HEAD -- package.json package-lock.json` → empty (no dependency changes).
- `git status --short` → clean after final commit.

## 4. Known bugs and limitations; features not implemented
Known bugs: no known critical defects.

Limitations:
- Windows paths, Windows device names/UNC/drive rules, Windows delete/symlink behavior, Windows Java vendor folders, `taskkill` tree termination, Windows dialogs and Windows visual appearance are **NOT VERIFIED** (Linux host only).
- Native console Save dialog and native Open server directory / OS file-manager opening were not exercised in automated E2E: handlers are unit-tested with injected dialog/shell, buttons/error paths are E2E-tested; **owner manual verification on Linux passed** (native Save dialog saved the exported log; Open server directory launched the OS file manager). Automated native dialog/shell interactions remain **NOT VERIFIED automatically**.
- Real E2E depends on network access to Mojang and Java 25; offline runs fail honestly.
- File manager does not support create, rename, upload, download or move; editing is limited to the allowed text extensions and 256 KiB; `server.properties` is edited only through the Configuration tab.
- Console export writes to the path chosen in the native Save dialog; default is in `settings.downloadDirectory`; Clear view does not delete the in-memory buffer or exported files.
- Delete server UI branch for `crashed` status and partial disk-delete failure were not exercised in E2E; status gate/delete logic is covered by unit and integration tests.
- Only English (`en`) exists; other languages are not implemented.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7).

Features not implemented in M4 (by design, later milestones): monitoring, detailed logs browser, player management (M5); backups, Bedrock edition, networking/tunnel providers (M8–M9); file create/rename/upload/download/move; automatic Java runtime download; packaging/installer (M7).

## 5. Questions for owner; proposed next milestone
- No blocking product questions.
- Owner manual verification on Linux passed functionally (native Export Save dialog and exported file, Open server directory, live console command, `server.properties` save, Files, Dark theme, Delete dialog). Five full-screen layout/usability polish items found during that pass were fixed in `ae5d4e1`. The owner visual re-check on 2026-12-19 passed across Dashboard, Create Server, Settings (sticky sidebar, updated help texts) and Server Detail (full-width layout, hidden default menu bar, Start/Stop/Restart controls, Configuration/Files/Console). Windows visual/OS behavior and automated native dialog/shell clicks remain **NOT VERIFIED** / **NOT VERIFIED automatically**.
- Independent review passed on security, lifecycle, path-safety, config validation, IPC and tests; its two minor findings were fixed in `fda2c7b` and the full verification suite passed again after the polish `ae5d4e1`.
- **M4 is CLOSED** (owner verified + independent review passed), merged into `main` with `git merge --no-ff`, and tagged `m4-done` on `main`.
- Next step: start **M5 — Backups and monitoring (P0)** per `ROADMAP.md` in a new session (plan mode first). Main risks: monitoring/log browsing and memory bounds for large logs, player management data accuracy, Windows differences, and scope creep.


---

# M5 Final Report (AGENT_RULES §11)

Date: 2026-12-20. Branch: `milestone/m5-backups-monitoring` (branched from `main` at `6026cab`). Implementation complete; full verification passed after the independent-review fixes and owner UI polish recorded below. **STOPPED for owner visual re-check and independent re-review** — not merged to `main`, not tagged `m5-done`. Windows behavior, real-window hide/minimize behavior and visual layout are **NOT VERIFIED** (see limitations).

## 1. Features and labels
- Local backups in `<serverDirectory>/backups/` (owner answers Q1–Q4): `.tar.gz` written/read with Node built-ins only (`zlib` + minimal ustar/PAX); SHA-256 per-file manifest as first archive entry (`manifest.json`, `formatVersion: 1`); archive verified before reporting success and before restoring; strict extraction path safety (rejects `..`, absolute/drive paths, symlinks/hardlinks/special entries, duplicates, and limits: 50,000 entries, 2 GiB file, 4 GiB total, 16 MiB manifest, 512-byte path); contents = world directory from `server.properties` `level-name` (fallback `world`) + `server.properties` + `eula.txt` + present `whitelist.json`, `ops.json`, `banned-players.json`, `banned-ips.json`; excludes `server.jar`, `logs/`, `libraries/`, `crash-reports/`, `backups/`; missing world refuses creation; source symlinks/special files refused: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit backup-archive 7/7; integration backup-service 6/6; E2E backups 2/2; real official-server E2E create + archive verification + restore with real `world/level.dat`, `server.jar`/`logs/` excluded; no new dependencies: `git diff main..HEAD -- package.json package-lock.json` empty). Windows path/archive behavior **NOT VERIFIED**.
- Backup restore/delete and running gate (owner answers Q3–Q4): create/restore require status `stopped` or `crashed` in main and UI; restore requires explicit confirmation dialog, verifies archive, creates and verifies an automatic pre-restore safety backup, stage-extracts safely (hidden staging dir, removed afterwards), cleanly replaces world folder and backed-up config files without stale files and without touching `server.jar`, `logs/`, `crash-reports/`, `libraries/`, `backups/`, with rollback on failure; damaged archive rejected (`corrupt_archive`) with clear UI error and non-restorable list state; delete requires confirmation; forged IPC payloads (traversal file name, `confirmed: false`, wrong keys, unknown server, running server) rejected in main: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (integration backup-service 6/6; unit ipc 37/37 updated; E2E backups 2/2 incl. cancel/confirm restore, safety backup, stale file removal, damaged archive + live world unchanged, delete cancel/confirm, forged payloads; real official-server E2E real restore + safety backup). `crashed`-status UI branch and rollback-on-mid-restore-failure were not exercised in E2E; status predicate and rollback are covered by unit/integration tests. Windows **NOT VERIFIED**.
- Backups folder protection (owner answer Q2): top-level `backups/` and contents are protected in M4 `file-service` (`list`/`read`/`save`/`delete` return `protected_directory`), marked protected in listing, Files tab shows hint and no delete action; managed only through Backups UI: **IMPLEMENTED AND VERIFIED** (integration file-service updated; unit ipc; E2E backups spec forged `files.delete/read/save` rejected and Files tab protection; real official-server E2E Files tab protects `backups`). Windows **NOT VERIFIED**.
- Backups UI placement (owner answer Q9): full Backups panel on the Backups page (server selector, create, list with size/created date/file count, restore/delete actions, confirmations, notices/errors; honest empty state with link when no servers exist) and the same panel in a new Backups tab on ServerDetailPage: **IMPLEMENTED AND VERIFIED** in E2E (app-shell 1/1, backups 2/2, real official-server E2E) — **visual appearance NOT VERIFIED** (owner visual check needed; E2E checks DOM/visibility, not layout polish).
- Monitoring (owner answers Q5–Q7): 3000 ms poller owned by main pushing `monitoring:snapshot`; system CPU/RAM/disk/uptime from Node built-ins (`os`, `fs.statfs`); per-server process memory/CPU from Linux `/proc/<pid>` only while `running`; player count from Java Server List Ping TCP `127.0.0.1:<port>` only while `running` (1500 ms timeout, strict JSON); unavailable data is always `null`/`Unavailable`, never `0`; real `0 / max` shown for a running server with zero players; poller pauses on `hide`/`minimize`/`closed`, resumes immediately on `show`/`restore`, does not pause on blur: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit monitoring 11/11 incl. poller pause/resume/3 s interval/no blur pause; integration monitoring 5/5 with real local TCP ping, real `/proc` sample and unavailable-vs-zero; E2E monitoring 1/1 real system values, stopped = Unavailable, real fixture memory/uptime, local ping `3 / 20`, back to Unavailable after stop; real official-server E2E live memory/uptime and real ping `0 / 20`). Real OS window hide/minimize/restore events on a live window were not exercised in E2E (unit-tested with fake window events); **Windows process metrics return unavailable by design and are NOT VERIFIED until M7**; real Windows **NOT VERIFIED**.
- Monitoring UI placement (owner answer Q9): system monitoring cards + Recent Activity on Dashboard; per-server memory, uptime and player count (`Unavailable` when not running/missing, never `0`) on My Servers cards and ServerDetailPage: **IMPLEMENTED AND VERIFIED** in E2E (monitoring 1/1, servers-dashboard 2/2, real official-server E2E) — **visual appearance NOT VERIFIED** (owner visual check needed).
- Activity log (owner answer Q8): `userData/activity.json` (`schemaVersion: 1`, newest first, max 50), atomic serialized writes with corrupt-file preservation (`activity.corrupt-<stamp>[-n].json`) and recovery; records `server_created`, `server_started`, `server_stopped`, `server_crashed`, `server_deleted`, `backup_created`, `backup_restored`, `backup_deleted`, `config_saved`; Dashboard Recent Activity list updates live via `activity:changed` and persists across restarts: **IMPLEMENTED AND VERIFIED** in E2E for start/stop/backup created/restored/deleted, restart persistence and on-disk schema (backups 2/2, monitoring 1/1, real official-server E2E); unit activity-log 4/4 covers 50-event cap, corrupt-file recovery and serialized appends; unit ipc covers server_created/config_saved/server_deleted recording. `server_crashed` event recording and corrupted-`activity.json` UI recovery were not exercised in E2E (unit/IPC tested). Windows **NOT VERIFIED**.
- M5 IPC/preload: new channels `backups:{list,create,restore,delete}`, `monitoring:get`, `monitoring:snapshot` (event), `activity:list`, `activity:changed` (event); preload adds `backups`, `monitoring`, `activity` namespaces; strict payload validation and main-enforced gates: **IMPLEMENTED AND VERIFIED** (unit ipc 37/37, preload-contract 3/3, E2E app-shell + ipc-security 3/3; `dist/preload/index.js` only comment + `require("electron")`).
- Backup concurrency lock and archive hardening (independent-review fixes, 2026-12-20): per-server lock blocks start/stop/restart/console commands/delete/config-save and concurrent backup/restore with error code `busy`, always released in `finally`; the archive reader requires `manifest.json` as the first non-PAX entry and caps total decompressed bytes across headers, PAX data, payloads, padding and zero drain; extraction closes file handles on all paths and returns `io` for non-archive filesystem failures: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit lifecycle 9/9, ipc 37/37, backup-archive 7/7, integration backup-concurrency 1/1; full E2E 21/21 re-run after the changes).
- No new runtime or dev dependencies in M5: **VERIFIED** (`git diff main..HEAD -- package.json package-lock.json` empty).

## 2. Files created or modified; commits
Shared: new `src/shared/{backups,monitoring,activity}.ts`; modified `src/shared/{ipc,file-manager}.ts`.
Modules: new `src/modules/backups/{tar,archive,backup-service}.ts`, `src/modules/system-monitoring/{system-metrics,process-metrics,server-ping,monitoring-poller,monitoring-collector}.ts`, `src/modules/logging/activity-log.ts`; modified `src/modules/file-management/file-service.ts`.
Main/preload: modified `src/main/{index,ipc}.ts`, `src/preload/index.ts`.
Renderer: new `src/renderer/src/{format.ts,useMonitoring.ts,useActivity.ts}`, `src/renderer/src/components/ServerBackupsPanel.tsx`, `src/renderer/src/pages/BackupsPage.tsx`; modified `src/renderer/src/{App.tsx,styles.css,i18n/en.json}`, `pages/{ServerDetailPage,ServersPage,DashboardPage}.tsx`, `components/ServerFilesTab.tsx`.
Tests: new unit `tests/unit/{backup-archive,monitoring,activity-log}.test.ts`; modified `tests/unit/{ipc,preload-contract}.test.ts`; new integration `tests/integration/{backup-service,monitoring}.test.ts`; new E2E `tests/e2e/{backups,monitoring}.spec.ts`; modified `tests/e2e/{app-shell,real-java-server}.spec.ts`.
Docs: `docs/ARCHITECTURE.md`, `RISKS.md` (R-020..R-022), `COMPATIBILITY.md` (M5 table), `DECISIONS.md` (ADR-018..021 + M5 implementation notes), `STATUS.md`.

Commits on `milestone/m5-backups-monitoring` (`main..HEAD`):
- `51dad16` docs(m5): record approved M5 plan, owner answers and ADR-018..021
- `553368c` feat(m5): add tar.gz backup engine, manifest verification, restore service and backups folder protection
- `ce2f2c6` feat(m5): add system, process and player monitoring collectors and poller
- `0fc9595` feat(m5): add persistent activity log store
- `cf74f89` docs(m5): record steps 2-7 results in status
- `03ba15c` feat(m5): add backups, monitoring and activity IPC handlers and preload bridge
- `6c88415` feat(m5): add backups page/tab, monitoring UI, dashboard activity and E2E tests
- `2c7ee68` docs(m5): record steps 8-11 results in status
- `c845fd4` test(m5): extend real official-server E2E with backup, restore and live monitoring
- `280fa61` docs(m5): update architecture, risks, compatibility, decisions and status
- `be15f26` fix(m5): resolve lint warnings in collector and monitoring test
- `d7c92e2` docs(m5): add final verification report and stop for owner review
- `e692b7d` fix(m5): harden backup archive limits, manifest order and io errors
- `f2466c2` fix(m5): lock server operations during backups and clean monitoring state
- `db9518c` fix(m5): show server metrics as compact stat tiles
- final docs/status commit records the independent-review fixes, owner UI polish and re-verification results.

## 3. Verification commands and results
Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; project-local Node v24.24.0 / npm 11.21.3 via PATH prefix `/home/enea/progetti/cubidock/.tooling/node/bin`; Electron 45.7.0; Playwright 1.66; OpenJDK 25.0.5.1 (default) and 21; real network to Mojang; latest release at test time 26.4.1. All commands below were re-run after the independent-review fixes and owner UI polish (the final commit only adds docs/status text). E2E uses isolated temporary `XDG_CONFIG_HOME` and temp server directories.

- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0.
- `npm test` → exit 0, **22 files, 218/218 tests passed** (includes M5: backup-archive 7, monitoring 12, activity-log 4, ipc 37, preload-contract 3, lifecycle 9, plus M1–M4 suites).
- `npm run test:integration` → exit 0, **12 files, 56/56 tests passed** (includes M5: backup-service 6, backup-concurrency 1, monitoring 5, plus M1–M4 suites).
- `npm run build` → exit 0 (`tsc -p tsconfig.node.json` + Vite, 47 modules).
- `xvfb-run -a npm run test:e2e` → exit 0, **21/21 tests passed in 1.3m**: app-shell 1, backups 2, config-editor 1, create-server-wizard 3, delete-server 1, file-manager 1, ipc-security 3, monitoring 1, real-java-server 1 (41.6s: official 26.4.1 install/start/stop/quit plus M4 checks and M5 backup create/verify/restore while stopped and live memory/uptime/`0 / 20` ping while running), server-console 1, servers-dashboard 2, settings-persistence 4.
- Preload check: `grep -n "require(" dist/preload/index.js` → only comment line 5 and `const electron_1 = require("electron");` line 6.
- Post-suite `ps -eo pid,args | grep -E "java .*server\.jar|fixture-server|FixtureServer"` → none (zero leftover Java processes).
- `git diff --check` → exit 0.
- `git diff main..HEAD -- package.json package-lock.json` → empty (no dependency changes).
- `git status --short` → clean after final commit.

## 4. Known bugs and limitations; features not implemented
Known bugs: no known critical defects.

Limitations:
- Windows paths, Windows archive/backup behavior, Windows process metrics (intentionally `unavailable`), Windows hidden/minimize events and Windows UI are **NOT VERIFIED** (Linux host only). Process monitoring on Windows stays honest `Unavailable` until M7.
- The implementation agent did not view the new Backups page/tab, Dashboard monitoring/activity sections, server detail metrics, My Servers metrics or metadata header; E2E checks presence, text and behavior only. Owner functional and visual verification on Zorin OS 18.2 x64 on 2026-12-20 passed for Light/Dark themes, metric tiles, edition/version badges, metadata `<dl>` block, path ellipsis/wrapping, Console alignment, and Dashboard/Backups/monitoring checks. Windows-specific visual checks remain **NOT VERIFIED**.
- Poller pause/resume on window `hide`/`minimize`/`closed`/`show`/`restore` is unit-tested with fake window events; real OS window minimize/hide/restore on a live Electron window was not exercised in E2E. Blur does not pause (unit-tested).
- System CPU percentage is unavailable on the first poll after app start (needs two samples); process CPU percentage is unavailable on the first poll after a pid appears (same reason). Linux `/proc` CPU tick parsing assumes USER_HZ 100.
- Player count requires a reachable local Java Server List Ping while `running`; booting/unreachable/malformed responses show `Unavailable` (never `0`). A real running server with zero players shows `0 / max` (verified on official 26.4.1).
- `crashed`-status UI branch for backup create/restore, rollback after a mid-restore failure, `server_crashed` activity recording and corrupt `activity.json` UI recovery were not exercised in E2E; status predicates, rollback and corrupt-file recovery are covered by unit/integration tests (or main code paths shared with the tested `stopped`/running paths).
- Activity log keeps only the newest 50 events; older events are dropped. Backups have no automatic retention policy or size quota; backups accumulate in `<serverDirectory>/backups/` until deleted in the UI.
- Restore when the live world directory is missing on disk stays refused (`safety_backup_failed`): the automatic pre-restore safety backup is mandatory (option A) and cannot be created without a world folder. Backup creation in that state also fails with `world_missing`.
- Archive format is a CubiDock-specific manifest + tar layout; archives are not encrypted and are readable by standard gzip/tar tools only as raw file containers (manifest included as a file). No cloud/offsite backup, no scheduled backups, no progress bar for large backups/restores.
- Only English (`en`) exists; other languages are not implemented.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7).

Features not implemented in M5 (by design, later milestones): automatic/scheduled backups, backup import from external files, monitoring history/charts, log browser, player management (later milestones); Bedrock edition, networking/tunnel providers (M8–M9); packaging/installer (M7).

## 5. Questions for owner; proposed next milestone
- No blocking product questions.
- Owner functional and visual verification passed on Zorin OS 18.2 x64 on 2026-12-20 (Light/Dark themes, metric tiles, edition/version badges, metadata `<dl>` block, path ellipsis/wrapping, Console alignment, and Dashboard/Backups/monitoring checks). Independent review (Prompt C) passed after review fixes `e692b7d`, `f2466c2`, `db9518c`, `d4b0091` and UI polish `011292e`, `43f5863`.
- **M5 is CLOSED and ready for merge into `main` and tag `m5-done`** (not merged or tagged yet). Next milestone: **M6 — Security review and test hardening (P0)** per `ROADMAP.md`, to start in a new session (Plan mode first). Main risks for M6: audit scope, dependency/license findings, and scope creep.
- Minor non-blocking note for M6 security review: `backups:delete` does not check `isServerBusy` during an active restore. If a backup is deleted concurrently during a restore, the restore fails safely with `io`.

## Independent review fixes and owner UI polish (2026-12-20, M5)
All seven requested items were applied on `milestone/m5-backups-monitoring` (not merged, not tagged). Commits: `e692b7d` (archive hardening and `io` errors), `f2466c2` (per-server backup lock, dynamic disk paths, deleted-status cleanup), `db9518c` (compact metric tiles and local address line), plus this docs/status commit.

### Changes
1. Per-server concurrency lock (**IMPLEMENTED AND VERIFIED**): `ServerRuntime.beginServerBackup`/`endServerBackup`/`isServerBusy` in `src/modules/server-management/lifecycle.ts` (same pattern as `beginServerDelete`/`endServerDelete`). While a backup or restore runs on a server, `servers:start`/`stop`/`restart`, console commands, `servers:delete`, `config:save`, `backups:create` and `backups:restore` return `busy`; the lock is always released in `finally` on success or failure. New i18n messages for `backups.errors.busy` and `serverDetail.config.saveErrors.busy`. Tests: unit `lifecycle.test.ts` (lock blocks runtime actions; running server refuses lock), `ipc.test.ts` (all handler paths blocked while locked; lock released after failed backup and failed restore), integration `tests/integration/backup-concurrency.test.ts` (real runtime + real IPC handlers + real backup/restore; start/delete/config-save/second backup blocked while a backup or restore runs and unblocked after success or failure).
2. Anti gzip-bomb cap and manifest-first enforcement (**IMPLEMENTED AND VERIFIED**): `tar.ts` counts every decompressed byte from the gunzip stream (headers, PAX data, file payloads, padding and `drainAllZero`) against `maxDecompressedBytes` (default `MAX_ARCHIVE_DECOMPRESSED_BYTES = MAX_BACKUP_TOTAL_BYTES + 256 MiB`), rejecting with `limit_exceeded`; the first non-PAX entry must be `manifest.json` or the reader throws `invalid_archive` before calling the visitor or scanning later entries. Unit tests in `backup-archive.test.ts` cover a zero-filled gzip bomb (`limit_exceeded`), a valid archive over a small cap (`limit_exceeded`), and `manifest.json` in second position (`invalid_archive` without scanning; verify/extract return `corrupt_archive` and `readBackupManifest` returns `null`).
3. Honest I/O error code and handle cleanup (**IMPLEMENTED AND VERIFIED**): `extractBackupArchive` tracks all open file handles and closes them in `finally` (including after a `write()` or stream error); archive failures (`ArchiveError`) return `corrupt_archive`, other filesystem failures return `io`; `restoreBackup` propagates the extraction code. Unit tests force a filesystem failure during extraction (`io`) and a truncated stream after a handle was opened (`corrupt_archive`; zero open descriptors under the staging directory on Linux).
4. Dashboard disk metric and cleanup (**IMPLEMENTED AND VERIFIED**): `monitoring-collector.ts` accepts a dynamic disk-path resolver; `src/main/index.ts` resolves paths on every poll from `settingsStore` `defaultServerDirectory`, then `userData` and home (no hardcoded Documents path); successful `servers:delete` calls `onServerDeleted`, which removes the server from `previousStatuses`. Unit test verifies disk paths resolve per poll (unavailable first, then real disk values).
5. Server metric tiles UI polish (**IMPLEMENTED, NOT VERIFIED visually**): new shared `ServerMetricTiles` component used by `ServersPage` and `ServerDetailPage`; three compact tiles (Memory | Uptime | Players) with i18n labels, muted styling for `Unavailable`, foreground styling for live values, no middle-dot separators; local address stays on its own line on both pages. DOM/behavior verified by E2E (21/21); layout/theme appearance at 760×520 and in Dark theme not viewed by the implementation agent (owner visual re-check needed).
6. Documentation truthfulness (**VERIFIED**): M5 report `ipc.test.ts` count corrected to the real 37/37 (previously reported as 39/39; real pre-fix count was 36/36); section 5 now names M6 as "Security review and test hardening (P0)" per `ROADMAP.md`; the missing-world restore limitation (option A: mandatory safety backup, restore refused with `safety_backup_failed`) is documented in `STATUS.md` and `DECISIONS.md` ADR-018; ADR-018 and its implementation notes now cover manifest-first and decompression-cap enforcement.

### Verification after these changes
Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; Node v24.24.0 / npm 11.21.3 (PATH prefix `/home/enea/progetti/cubidock/.tooling/node/bin`); Electron 45.7.0; Playwright 1.66; OpenJDK 25.0.5.1 and 21.
- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0.
- `npm test` → exit 0, **22 files, 218/218 tests passed** (`backup-archive` 7, `lifecycle` 9, `ipc` 37, `monitoring` 12, `activity-log` 4, `preload-contract` 3, plus M1–M4 suites).
- `npm run test:integration` → exit 0, **12 files, 56/56 tests passed** (`backup-service` 6, `backup-concurrency` 1, `monitoring` 5, plus M1–M4 suites).
- `npm run build` → exit 0 (47 modules).
- `xvfb-run -a npm run test:e2e` → exit 0, **21/21 passed in 1.3m** (`real-java-server` 41.6s).
- Preload check: `grep -n "require(" dist/preload/index.js` → only comment line 5 and `const electron_1 = require("electron");` line 6.
- Post-suite Java process check → none.
- `git diff --check` → exit 0; `git diff main..HEAD -- package.json package-lock.json` → empty.

**STOPPED** for owner visual re-check (tiles, local address line, Light/Dark at 760×520) and independent re-review. Not merged to `main`, no `m5-done` tag.

## Server metadata header polish (2026-12-20, M5)
Owner visual feedback on the Light-theme screenshots: the metric tiles look better, but the metadata above them still looks like raw debug text. Applied on `milestone/m5-backups-monitoring` (not merged, not tagged) in commit `011292e`; this STATUS update is a separate docs commit. No backend, IPC, or logic code changed; no new dependencies.

### Changes
1. Edition and version pills (**IMPLEMENTED, NOT VERIFIED visually**): My Servers cards and ServerDetailPage now show two subtle pill badges side by side (`Minecraft Java Edition`, `Version <v>`) with no middle-dot separator, using existing `servers.editionJava` and `servers.version` strings.
2. Local address and directory (**IMPLEMENTED, NOT VERIFIED visually**): new shared `src/renderer/src/components/ServerMetaDetails.tsx` renders a semantic `<dl>` with uppercase muted labels on the left and monospace values on the right. New i18n keys `servers.localAddressLabel`, `servers.localAddressValue` (`localhost:{port} (Port {port})`), `servers.directoryLabel`; existing `servers.localAddress` and `servers.directory` keys are kept. The directory value has a `title` tooltip with the full path. Card paths truncate with ellipsis; detail-page paths wrap cleanly inside the row.
3. Layout and cohesion (**IMPLEMENTED, NOT VERIFIED visually**): badges, `<dl>` and `ServerMetricTiles` sit in one `.server-meta` column (max width 560px) so the three tiles match the metadata box width on both pages; the detail header is bounded to the same width above the action toolbar; the My Servers Console button uses `margin-left: auto`; only existing CSS variables are used for Light and Dark themes.
4. Tests (**VERIFIED**): E2E assertions were updated only for the changed markup. `servers-dashboard` asserts exact pill texts, exact `localhost:25570 (Port 25570)`, and directory text/title; `real-java-server` asserts the exact local-address value and card directory text/title; `monitoring` asserts pill text, exact local-address value and detail directory text/title.

### Verification after this polish (commit `011292e`)
- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0.
- `npm test` → exit 0, **22 files, 218/218 tests passed**.
- `npm run test:integration` → exit 0, **12 files, 56/56 tests passed**.
- `npm run build` → exit 0 (48 modules; the new shared component adds one module).
- `xvfb-run -a npm run test:e2e` → exit 0, **21/21 passed in 1.2m** (`real-java-server` 40.5s).
- `git diff --check` → exit 0; `git diff main..HEAD -- package.json package-lock.json` → empty.

**NOT VERIFIED visually**: the implementation agent did not view the new badges, key-value block, card path truncation, detail path wrapping, Console alignment, or tile alignment in Light/Dark themes at 760×520. **STOPPED** for owner visual check. Not merged to `main`, no `m5-done` tag.

## M5 closure (2026-12-20, M5)
**Milestone 5 is CLOSED.** Owner functional and visual verification passed on Zorin OS 18.2 x64, including the updated metric tiles, edition/version badges, metadata `<dl>` block, path ellipsis/wrapping, Console alignment, Light/Dark themes, and Dashboard/Backups/monitoring checks. Independent review (Prompt C) passed after review fixes `e692b7d`, `f2466c2`, `db9518c`, `d4b0091` and UI polish `011292e`, `43f5863`.
- **Ready for merge into `main` and tag `m5-done`** (not merged or tagged in this session).
- **Minor non-blocking note for M6 security review:** `backups:delete` does not check `isServerBusy` during an active restore. If a backup is deleted concurrently during a restore, the restore fails safely with `io`.
- **Windows-specific behavior remains NOT VERIFIED** on this Linux host: Windows paths, archive/backup behavior, process metrics, window hide/minimize/restore events, and Windows UI.
- **Next milestone:** **M6 — Security review and test hardening (P0)** per `ROADMAP.md`, to start in a new session (Plan mode first).

---

# M6 Final Report (AGENT_RULES §11)

Date: 2026-12-20. Branch: `milestone/m6-security-hardening` (from `main` at tag `m5-done`, `30b5bb2`). Not merged to `main`; not tagged. **STOPPED** for owner verification and independent review.

## 1. Features and labels
- Threat model for the P0 application (`docs/THREAT_MODEL.md`: components/trust boundaries, assets, threats T1–T16, controls, accepted residual risks, out-of-scope/NOT VERIFIED): **IMPLEMENTED AND VERIFIED** (review document; referenced by audit, risks and architecture docs).
- IPC main-frame identity check (`event.senderFrame === trusted.mainFrame`) and busy gates for `backups:delete` (owner Q1), `files:save`, `files:delete` (`busy` error code + i18n): **IMPLEMENTED AND VERIFIED** on Linux (unit `ipc` 38/38, integration `backup-concurrency` 1/1, full E2E 21/21 with real main-frame IPC); Windows **NOT VERIFIED**.
- Backup source/config/archive reads via `open(O_RDONLY | O_NOFOLLOW)` + `fstat` regular-file checks and bounded reads (`archive.ts`, `tar.ts`, `backup-service.ts`): **IMPLEMENTED AND VERIFIED** on Linux (unit `backup-archive` 8/8, integration `backup-service` 6/6, backups E2E); Windows `O_NOFOLLOW` fallback **NOT VERIFIED**.
- `server.jar` regular non-symlink check via `lstat` before start/restart (`lifecycle.ts`): **IMPLEMENTED AND VERIFIED** on Linux (unit `lifecycle` 9/9, lifecycle integration and E2E); Windows **NOT VERIFIED**.
- Download `.part` opened with `O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW` (0600), symlink/non-regular refused, stale regular removed, `write` + `sync`, handle closed before rename (`download.ts`): **IMPLEMENTED AND VERIFIED** on Linux (integration `download` 8/8, real official 26.4.1 server E2E); Windows **NOT VERIFIED**.
- Console output line bound (16,384 chars with `[truncated]` marker and overflow flush for newline-less output; 100-line tail; 2000-line main ring buffer): **IMPLEMENTED AND VERIFIED** on Linux (unit `lifecycle` 9/9, E2E 21/21); Windows **NOT VERIFIED**.
- Dependency vulnerability audit (`npm audit --omit=dev --json` and `npm audit --json`, 2026-12-20): **IMPLEMENTED AND VERIFIED** — both exit 0 with 0 vulnerabilities; `package.json`/`package-lock.json` unchanged; no `npm audit fix` (owner Q5).
- License audit and `THIRD-PARTY-NOTICES` draft (no extension; Sections A runtime/redistributed incl. Electron and B dev/build-only; exact versions/licenses; MIT and Electron texts; Electron `LICENSES.chromium.html` must ship with M7 packages; MPL-2.0 `lightningcss` kept build-only per Q2; installed-vs-lock count explanation): **IMPLEMENTED AND VERIFIED** for the inventory (script-checked against `package-lock.json`); packaged notices/Chromium file **NOT VERIFIED** (M7/M10).
- Documentation sync (`docs/ARCHITECTURE.md` console export `writeFile` wording per Q4 and M6 notes/limitations; `RISKS.md` R-003/R-004/R-007/R-012/R-016/R-018/R-020/R-021 + residual risks; `COMPATIBILITY.md` M6 table; `DECISIONS.md` M6 notes; `docs/SECURITY_AUDIT_M6.md` findings/triage): **IMPLEMENTED AND VERIFIED** (diff-checked).
- Test hardening (regression tests for every fixed finding): **IMPLEMENTED AND VERIFIED** (unit 22 files 220/220, integration 12 files 58/58, E2E 21/21).
- Triage result: 0 High/critical open; F-01..F-07 fixed; F-08 fixed in docs; accepted residual risks documented (SHA-1 per Q6, metadata body read, `userData` reads, install target `stat`, `java:validate`, dev CSP, console export); Electron/Chromium notices packaging and unsigned installer carried to M7/M10.

## 2. Files created or modified and commit hashes
Created: `docs/THREAT_MODEL.md`, `docs/SECURITY_AUDIT_M6.md`, `THIRD-PARTY-NOTICES`.
Modified: `src/main/ipc.ts`, `src/shared/file-manager.ts`, `src/renderer/src/i18n/en.json`, `src/modules/backups/{archive,tar,backup-service}.ts`, `src/modules/server-management/{lifecycle,download}.ts`; tests `tests/unit/{ipc,backup-archive,lifecycle}.test.ts`, `tests/integration/{backup-concurrency,backup-service,download}.test.ts`; docs `docs/ARCHITECTURE.md`, `RISKS.md`, `COMPATIBILITY.md`, `DECISIONS.md`, `STATUS.md`. No new dependencies; no new skills; `.agents/skills/playwright-best-practices` and `skills-lock.json` unchanged.
Commits on `milestone/m6-security-hardening`:
- `f8bd34a` docs(m6): record approved plan, owner answers and ADR-022 (Step 1)
- `ca0e0cb` docs(m6): add P0 threat model (Step 2)
- `c328f44` fix(m6): harden IPC sender check and busy gates (Step 3)
- `6351160` fix(m6): harden backup source and archive reads (Step 4)
- `0a81c9e` fix(m6): harden server start, output bounds and download part file (Steps 5–6)
- `ec1dce0` docs(m6): add third-party notices draft, security audit and status (Steps 7–11 + docs sync)
- `368b3c2` docs(m6): record full verification and documentation sync (Steps 12–13)
- final commit: tick Steps 14–15 and add this M6 final report.

## 3. Exact test commands and results; environment
Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; project-local Node v24.24.0 / npm 11.21.3 (PATH prefix `/home/enea/progetti/cubidock/.tooling/node/bin`); Electron 45.7.0; Playwright 1.66; OpenJDK 25.0.5.1 and 21. E2E runs use isolated temporary `XDG_CONFIG_HOME`/`APPDATA` and `chromiumSandbox: true`.
- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0.
- `npm test` → exit 0, **22 files, 220/220 tests passed** (`backup-archive` 8, `ipc` 38, `lifecycle` 9, `monitoring` 12, `activity-log` 4, `preload-contract` 3, plus M1–M4 suites).
- `npm run test:integration` → exit 0, **12 files, 58/58 tests passed** (`download` 8, `backup-service` 6, `backup-concurrency` 1, `file-service` 12, `lifecycle` 5, plus M1–M5 suites).
- `npm run build` → exit 0 (48 modules).
- `xvfb-run -a npm run test:e2e` → exit 0, **21/21 passed in 1.2m** (`real-java-server` 40.5s).
- `npm audit --omit=dev --json` → exit 0, **0 vulnerabilities** (0 info/low/moderate/high/critical).
- `npm audit --json` → exit 0, **0 vulnerabilities** (0 info/low/moderate/high/critical).
- Preload `require(` check: `src/preload/index.ts` → only comment line 3; `dist/preload/index.js` → only comment line 5 and `const electron_1 = require("electron");` line 6.
- `grep -rn "shell: true" src` → no matches (exit 1).
- IPC count: `ipcMain.handle` 29 = `isTrustedSender(event)` 29.
- Leftover Java check after the suite: no test Java processes. `pgrep -af java` shows only a pre-existing user process (PID 1671, Fabric server in `/home/enea/Minecraft/Server`, started 2026-12-19 15:16), which was not started by the tests and was not touched.
- `git diff --check` → exit 0; `git diff main..HEAD -- package.json package-lock.json` → empty; working tree clean after final commit.

## 4. Known bugs and limitations; features not implemented
- Known bugs: no known critical defects; 0 open High findings.
- **NOT VERIFIED:** Windows-specific behavior (paths, `O_NOFOLLOW` fallback, symlink/device/UNC rules, `taskkill` tree kill, Java vendor folders, process metrics, visibility events, dialogs, screens) on this Linux host; Windows installer packaging and code signing (M7); automated native Save/Open dialog clicks; packaging of `THIRD-PARTY-NOTICES` together with Electron's `LICENSES.chromium.html` (M7/M10).
- Accepted residual risks (documented in `docs/THREAT_MODEL.md` and `RISKS.md`): Mojang SHA-1 verification (owner Q6; HTTPS + exact host allowlist + `redirect: 'error'` + size checks), metadata body read with `arrayBuffer()` after Content-Length check/cap, `userData` files read with `readFile` then strictly validated, install target directory `stat` follows a user-selected directory symlink, `java:validate` runs the user-chosen executable with `-version` (M3 Q3), dev-only CSP `'unsafe-inline'` + Vite loopback WebSocket, console export uses `writeFile` with overwrite confirmation by the native Save dialog (owner Q4).
- `lightningcss` MPL-2.0 kept as dev/build-only dependency (owner Q2); license inventory is a technical record, not legal advice. Full license texts for all packages and final redistribution notices are M7/M10 work.
- Features not implemented in M6 (by design): no new user-facing features, no dependency or version changes, no new skills, no P1 features (Bedrock M8, Networking/update check M9), no installer/CI (M7).

## 5. Questions for owner; proposed next milestone and risks
- No blocking product questions. Owner verification and independent review are requested for `milestone/m6-security-hardening`. Do not merge to `main` and do not tag `m6-done` until both pass.
- Suggested owner check: review `docs/SECURITY_AUDIT_M6.md`, `docs/THREAT_MODEL.md`, `THIRD-PARTY-NOTICES`, `RISKS.md` and the diff; confirm Q1–Q6 are reflected (busy gate for `backups:delete`, MPL-2.0 `lightningcss` note, notices format/Chromium file requirement, console export `writeFile` wording, no package changes, SHA-1 residual risk). No UI changes were made in M6, so no visual re-check is expected; an optional smoke test on Linux can confirm normal create/start/backup/restore flows (E2E already covers them).
- Proposed next milestone after acceptance: **M7 — Windows installer and CI (P0)** per `ROADMAP.md`. Main risks: Windows-specific behavior is still not verified anywhere (needs a real Windows host or explicit NOT VERIFIED marking); unsigned installer (R-008); packaging `THIRD-PARTY-NOTICES` and Electron's `LICENSES.chromium.html` must be verified in the artifact; adding `electron-builder` requires owner-approved dependency/license audit and no `npm audit fix`; CI must not add unpinned dependencies or secrets.

## M6 closure (2026-12-20, M6)
**Milestone 6 is CLOSED.** Owner verification on Zorin OS 18.2 x64 passed (lint 0, typecheck 0, unit 220/220, integration 58/58, build 48 modules, E2E 21/21 in 1.2m, `npm audit` prod+all 0 vulnerabilities, 29/29 `ipcMain.handle` with `isTrustedSender`, preload clean in `src` and `dist`, zero `shell: true`, zero test Java leftovers, empty `package.json`/`package-lock.json` diff). Independent review (Prompt C) passed with no blocking findings; two minor informational notes only:
- Null check on `mainFrame` in `ipc.ts`.
- Missing `[truncated]` suffix on newline-less overflow in `lifecycle.ts`.
- **Ready for merge into `main` and tag `m6-done`** (not merged or tagged in this session). Per `AGENT_RULES.md` §5, merge with `git merge --no-ff` and tag `m6-done` on `main` after this closure.
- **NOT VERIFIED:** Windows-specific behavior, installer packaging, code signing, native dialog clicks, and shipping Electron `LICENSES.chromium.html` with the packages remain explicitly **NOT VERIFIED** (M7/M10).
- **Next milestone:** **M7 — Windows installer and CI (P0)** per `ROADMAP.md`, to start in a new session (Plan mode first).
