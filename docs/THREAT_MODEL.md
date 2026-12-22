# CubiDock — Threat Model (P0 application + M8 Bedrock imports)

Date: 2026-12-20, updated 2026-12-21 for M8 Bedrock on Windows. Scope: Milestone 6 security review of the P0 application (M1–M5 implemented: Electron shell, settings, Java server install/lifecycle, console, file manager, configuration editor, delete, backups, monitoring, activity log), extended in M8 for Bedrock Dedicated Server on Windows x64 (guided official ZIP import, safe ZIP reader/extractor, Bedrock configuration, registry v2, backups and monitoring reuse). Target platform: Windows 10/11 x64; development and automated verification on Zorin OS 18.2 x64 (Linux/Xvfb). Windows-specific behavior, including Windows Bedrock execution/UI, is **NOT VERIFIED** on this host (M8 Q9).

This is a short working threat model, not a formal security certification. Findings and their triage are in `docs/SECURITY_AUDIT_M6.md`.

## Components and trust boundaries

```
Mojang HTTPS endpoints (untrusted network)
        │  metadata, server.jar
        ▼
Main process (Node.js, full OS access)
  ├── IPC handlers (validation, sender/main-frame check, busy gates)
  ├── filesystem modules (settings, registry, activity, files, config, backups)
  ├── process manager (Java spawn, stdin/stdout/stderr, stop/kill)
  └── network (Mojang metadata/download, local Server List Ping)
        ▲  narrow typed bridge: window.cubidock (preload, sandboxed)
        │
Renderer (React UI in BrowserWindow, sandboxed, no Node)
  └── loads only bundled local assets; strict CSP; no network access
        │
Local OS (filesystem, Java runtime, user's selected paths)
```

- **Renderer** is treated as potentially compromised (for example by a future XSS bug). It has `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`, a strict production CSP (`default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`), no Node globals and no direct network access.
- **Preload** exposes only `window.cubidock`, a narrow typed API. It is standalone and only calls `require("electron")`; channel names are inline strings, shared imports are type-only.
- **Main IPC** is the only path from the renderer to privileged actions. Every handler checks sender identity, main-frame identity (`event.senderFrame === trusted.mainFrame`), frame URL against the navigation allowlist, argument count and strict payload shape; unknown keys are rejected and responses are safe `ok`/error unions without paths or stack traces. 31 `ipcMain.handle` registrations (29 P0 + `bedrock:availability` + `bedrock:import`), 31 `isTrustedSender(event)` calls.
- **External network** is contacted only by main, only over HTTPS to exact allowlisted Mojang hosts (`piston-meta.mojang.com`, `piston-data.mojang.com`, `launcher.mojang.com`) with `redirect: 'error'`, no credentials and no custom ports. Player count uses a local TCP Server List Ping to `127.0.0.1:<port>` only while the server is `running`.
- **Local filesystem** data: server directories (worlds, `server.properties`, `eula.txt`, `server.jar`, logs, backups) and Electron `userData` (`settings.json`, `servers.json`, `activity.json`). File/config/backup operations are restricted to the registered server directory with `realpath` containment, relative-path validation and `O_NOFOLLOW`; deletion requires status `stopped`/`crashed`, an explicit mode, `confirmed === true` and (for disk deletion) the exact typed server name plus strict path-safety checks.
- **Process execution**: Java is spawned from main with an argument array and `shell: false`, fixed arguments (`-Xms`, `-Xmx`, `-jar server.jar nogui`), `cwd` set to the server directory and a separate POSIX process group. M8 adds Bedrock launch: `bedrock_server.exe` (regular non-symlink file in the registered server directory) is spawned directly with an empty argument array, `shell: false` and `cwd` = server directory, only on Windows x64; missing/symlink executable is refused (`missing_bedrock_executable`). Console commands are single-line text sent to stdin of the selected running server only (`stop\n` for Bedrock stop). Java detection runs `<java> -version` with an argument array and a timeout (a user-chosen executable path is required by M3 Q3). Windows `taskkill`/Bedrock execution is NOT VERIFIED on this host.
- **Bedrock official import (M8)**: only main reads the user-selected local ZIP; the renderer never supplies network URLs for BDS. `links:open` allowlists the official Bedrock download page, EULA and Microsoft Privacy Statement (HTTPS only) as link IDs; CubiDock never calls undocumented download JSON endpoints, scrapes pages or sets custom User-Agents. `bedrock:import` requires a trusted main-frame sender, exact request keys, a Windows platform gate, `licenseAccepted === true`, validated configuration and an absolute ZIP path; the importer re-checks license acceptance, validates ZIP structure/CRC/paths/limits, extracts streaming with Node built-ins into a new/empty directory, verifies required files, writes validated `server.properties`, registers schema v2 with `licenseAcceptedAt`, and removes only what it created on failure. No vendor checksum is published; optional user-supplied SHA-256 comparison is supported (ADR-025).

## Assets

1. User server directories and worlds (confidentiality, integrity, availability).
2. Server backups and their integrity (safety backup before restore, manifest SHA-256).
3. Integrity of the downloaded `server.jar` and version metadata.
4. CubiDock app integrity: no arbitrary code execution, no shell injection, no privilege escalation.
5. User `userData` (settings, registry, activity) and privacy (no telemetry, no accounts, no secrets stored).
6. Availability: bounded memory/disk use from server output, archive decompression and downloads.

## Threats and controls

| ID | Threat | Primary controls | Residual / status |
| --- | --- | --- | --- |
| T1 | Renderer compromise (XSS/forged UI) tries privileged actions through IPC | Sandboxed renderer, no Node, strict CSP, typed validated IPC, exact payload keys, sender + main-frame check, no `dangerouslySetInnerHTML`/`innerHTML`/`eval`, React text nodes only | If renderer is compromised it can still call the exposed `window.cubidock` API within its documented limits; payloads are validated in main |
| T2 | Forged IPC from a subframe, other window or untrusted sender | Sender identity + main-frame identity + frame URL allowlist; new windows denied; navigation/redirect blocked | Main-frame check added in M6 (F-03) |
| T3 | Path traversal, absolute/drive/UNC paths, symlink escape in file manager/config/backups/delete | Relative-path validation, `realpath` containment, symlinks refused/not followed, `O_NOFOLLOW`, atomic temp+fsync+rename, limits (256 KiB file, 2000 entries) | Windows device/UNC/symlink rules unit-tested only, NOT VERIFIED |
| T4 | Malicious or corrupt backup archive (traversal, symlinks/hardlinks/special, duplicates, bombs, manifest order) | Strict tar+gzip reader, manifest first entry, per-file SHA-256/size, entry/size/total/manifest/path limits, decompressed-byte cap, safe staged extraction, rollback | Unit/integration/E2E-verified on Linux |
| T5 | Symlink swap race on backup source/config files during backup or hash scan | `lstat` check, then `open(..., O_NOFOLLOW)` + `fstat` regular-file check, bounded reads, size consistency check | M6 fix F-02; `O_NOFOLLOW` is a no-op fallback where Node does not expose it (Windows NOT VERIFIED) |
| T6 | Start/restart executes a tampered or symlinked `server.jar` | `lstat` regular non-symlink file check before spawn (`missing_jar`); fixed argument array, `shell: false` | M6 fix F-05; Windows NOT VERIFIED |
| T7 | Tampered server jar/metadata in transit (MITM, redirect, DNS, proxy) | HTTPS only, exact host allowlist, `redirect: 'error'`, no credentials/custom ports, manifest size/field validation, version JSON SHA-1 against manifest, `server.jar` size + SHA-1 verified before atomic rename, `.part` deleted on failure | SHA-1 accepted by owner Q6; HTTPS + allowlist + `redirect: 'error'` + size checks as compensating controls (R-012) |
| T8 | Predictable `.part` path abused by a local attacker (symlink/overwrite) | Exclusive create `O_CREAT|O_EXCL|O_NOFOLLOW` (mode 0600), refuse symlink/non-regular existing `.part`, remove only regular stale `.part`, fsync, handle closed before rename | M6 fix F-06 |
| T9 | Unbounded console output or huge single line exhausts memory | 100-line tail in lifecycle, 16,384-char line bound with `[truncated]` marker and overflow flush for output without newline, 2000-line ring buffer per server in main | M6 fix F-07 |
| T10 | Console export overwrites an unintended file | Native Save dialog chooses the path and confirms overwrite; `writeFile` writes the selected UTF-8 path; default name `<server>-console-<timestamp>.log` in `settings.downloadDirectory` | Owner Q4: keep `writeFile`; docs aligned (F-08); native dialog clicks not automated |
| T11 | Secrets leaked in logs, errors, UI or commits | Logging/error review found no secrets, tokens or credentials; IPC returns safe error codes, no stack traces; no telemetry/accounts; export contains only the server console buffer | M6 review (Step 7) |
| T12 | Compromised or vulnerable dependency / tooling | Exact pinned versions, committed `package-lock.json`, no lifecycle install scripts, Electron binary checksum verification, project-local Node 24.24.0 verified by SHA-256; M6 audit: `npm audit --omit=dev` and `npm audit --json` 0 vulnerabilities | No package changes in M6; re-audit in M7/M9 |
| T13 | License non-compliance in distributed app | `THIRD-PARTY-NOTICES` draft with runtime (React/React DOM/Scheduler/Electron) vs dev/build-only split, exact versions/licenses, Apache-2.0 compatibility note; Electron `LICENSES.chromium.html` must ship in M7 | MPL-2.0 `lightningcss` kept build-only (owner Q2); final notices M10 |
| T14 | Electron/Chromium runtime attack surface | Current pinned Electron 45.7.0, sandboxed renderer, strict CSP, denied new windows/navigation, no remote content; renderer runs with `chromiumSandbox: true` in E2E | Electron updates not part of M6; re-audit in M9/M10 and when advisories appear |
| T15 | Local concurrency: backup/restore racing start/delete/config-save/files/backup-delete | Per-server backup lock in runtime (`isServerBusy`); blocked actions return `busy`; lock released in `finally` | M6 adds `backups:delete`, `files:save`, `files:delete` busy gates (F-01, F-04) |
| T16 | Unvalidated user-selected executable (`java:validate`) | User explicitly chooses a local Java executable through the wizard/Browse dialog; main runs `<chosen> -version` with argument array, timeout, no shell; EULA still gates install | Accepted residual risk from M3 Q3 |
| T17 | Malicious/corrupt Bedrock ZIP (traversal, absolute/drive/UNC paths, symlink/reparse/special file, encrypted entry, ZIP64, unsupported method, local/Central Directory mismatch, duplicate entries, CRC mismatch, compression bomb, oversized entries/files) | Strict streaming ZIP reader (`src/modules/bedrock-runtime/zip.ts`): Central Directory trusted but local headers validated; methods 0/8 only; encrypted/ZIP64/symlinks/reparse/special/duplicates rejected; path validation and `lstat` parent checks; caps 20,000 entries, 512 MiB/file, 1 GiB total, ratio 100; CRC32 check before file completion; target must be new/empty and cleanup removes only created target on failure; synthetic unit/integration tests | Implemented and verified on Linux with synthetic ZIPs; Windows filesystem behavior NOT VERIFIED (R-029, R-031); no official BDS hash (R-028, ADR-025) |
| T18 | License/EULA bypass, arbitrary external URL or unauthorized BDS download in Bedrock import | Bedrock official links are allowlisted link IDs (`bedrockDownload`, `bedrockEula`, `bedrockPrivacy`) opened only by main; `bedrock:import` and importer require `licenseAccepted === true` before touching the target directory; main enforces platform gate; no undocumented endpoints/scraping/custom User-Agent; `licenseAcceptedAt` persisted | Unit `ipc`/`bedrock-shared` and integration `bedrock-import` cover rejection paths; Qt/Windows native dialogs and links NOT VERIFIED on Windows (owner manual checklist §F) |
| T19 | Bedrock process tampering or wrong executable/arguments | Launch requires a regular non-symlink `bedrock_server.exe` inside the registered server directory (`lstat`, `missing_bedrock_executable`), empty argument array, `shell: false`, fixed cwd; stop uses `stop\n` then existing timeout/tree kill; console commands validated/single-line and routed only to the running server | Unit `bedrock-lifecycle` with fake spawn; real Windows `bedrock_server.exe` start/stop/tree-kill NOT VERIFIED (R-029) |
| T20 | Bedrock backups/restore damaging files or leaking unselected server files | Bedrock manifest includes `worlds/<level-name>` + `server.properties`, `allowlist.json`, `config/default/permissions.json`, optional root `permissions.json`; rejects other paths; excludes `bedrock_server.exe`, packs, definitions, structures, templates, logs, backups; archive verification, SHA-256, safety backup, staged replacement with parent-symlink checks, rollback; generic File Manager protects `bedrock_server.exe`/`server.properties`/`backups/` while JSON stays editable | Integration `bedrock-backup`, unit `ipc`; Windows paths/restore NOT VERIFIED (R-029) |
| T21 | Registry v2 migration loses or corrupts existing Java servers | `migrateServerRegistry` strictly validates legacy schema v1 (Java-only records) and returns schema v2 with same records; `server-store.ts` validates v2 strictly, migrates on load, persists atomically; corrupt files preserved as before; Bedrock records validated strictly (edition, fields, licenseAcceptedAt) | Unit `server-registry`/`server-store` migration test; Linux verified |
| T22 | False monitoring values for Bedrock servers (invented 0 players, Java ping against Bedrock UDP port, fake metrics) | Monitoring skips Java Server List Ping for `edition: 'bedrock'`; player counts stay `null`/`Unavailable`; uptime derived from real runtime `startedAt` only while `running`; Windows process memory/CPU remains `Unavailable` per ADR-019 | Unit `bedrock-monitoring` and existing monitoring tests; Windows NOT VERIFIED |

## Accepted residual risks (owner decisions and review)

- **Mojang SHA-1 (Q6):** version JSON and `server.jar` integrity rely on the SHA-1 values from Mojang's manifest/version JSON over HTTPS. SHA-1 is weak for collision resistance, but the manifest is delivered over HTTPS from an exact allowlist without redirects, and size + hash are checked before use. Accepted and tracked in `RISKS.md` R-012.
- **`lightningcss` MPL-2.0 (Q2):** kept as a dev/build-only Vite dependency; not bundled in `dist/` or the packaged app; documented in `THIRD-PARTY-NOTICES`.
- **Console export overwrite (Q4):** standard `writeFile`; overwrite confirmation is the native Save dialog's responsibility.
- **Metadata response memory:** Mojang metadata bodies are read with `arrayBuffer()` after a Content-Length check and size cap; a hostile or compromised allowlisted host could still send a larger chunked body. Accepted low risk given the fixed allowlist and HTTPS.
- **`userData` reads:** settings, registry and activity files are read with `readFile` and then strictly parsed/validated, with corrupt-file preservation. Accepted because the path is inside the per-user application data directory.
- **Install target directory:** the installer's target directory check uses `stat`, which follows a directory symlink for the user-selected server directory in the wizard. Accepted because the path is chosen by the user; deletion refuses symlinked directories.
- **Development CSP:** the Vite dev server allows `'unsafe-inline'` scripts/styles and a `ws://127.0.0.1:5173` connection for hot reload. Production builds use the strict CSP above.
- **Electron/Chromium notices:** `node_modules/electron/dist/LICENSES.chromium.html` is not yet packaged; M7 must ship it together with `THIRD-PARTY-NOTICES`.

## M8 Bedrock review notes

- Bedrock import is local-only and transparent: the user downloads the stable official ZIP in their browser from the allowlisted official page and selects it in CubiDock. No BDS files or binaries are bundled, downloaded by CubiDock, or committed for tests (`BRIEF.md §5.6`; `scripts/verify-package.mjs --source` scans for forbidden server files).
- Bedrock ZIP extraction uses Node built-ins only (no new npm dependency), enforces hard caps and rejects unsafe entries before or while writing; failures clean up only the target directory created/emptied for the import. Windows extraction/execution/UI are **NOT VERIFIED** on this Linux host (owner Q9); see `docs/WINDOWS_MANUAL_VERIFICATION.md` §F.
- Test fixtures are synthetic ZIPs; optional real official ZIP testing is only allowed via a user-supplied environment path and never auto-downloaded or committed.

## Out of scope / not verified

- P1 features (Networking/Playit.gg/update check M9) are not implemented and not covered here. M8 Bedrock is implemented but Windows `bedrock_server.exe` execution and Windows UI are NOT VERIFIED on this Linux host (owner Q9).
- Windows installer, code signing, CI and packaged artifacts are M7. Current builds are unsigned.
- Windows-specific behavior (paths, `O_NOFOLLOW` fallback, `taskkill` tree kill, dialogs, Java vendor folders, process metrics, visibility events, Bedrock execution/import UI) is **NOT VERIFIED** on this Linux host.
- No cloud services, accounts, telemetry or hosted components exist in P0 or M8.
