# CubiDock — Compatibility Matrix

Updated: 2026-12-20 (M5 local backups, monitoring and activity log; M6 security review and test hardening; M7 Windows installer packaging configuration and CI drafts, local preflight only). Every entry records a source and date. External Minecraft/Bedrock/Java compatibility facts are verified against official primary sources with URLs; no URLs or versions are invented here.

## Scope separation
This file separates **OS supported by CubiDock** (the desktop app release target) from **OS supported by the server runtime** (Minecraft Java server / Bedrock Dedicated Server). An OS can run the server runtime without being a CubiDock release target, and vice versa.

## CubiDock application platform

| Item | CubiDock support | Source | Date | Build status | Test status |
| --- | --- | --- | --- | --- | --- |
| Windows 10/11 x64 | P0 release target | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M7](ROADMAP.md) | 2026-12-20 | M7 NSIS x64 packaging config, icon, notices resources, scripts and CI added; **installer NOT BUILT** (no remote/CI, Linux host without Wine) | **NOT VERIFIED** on Windows (no clean Windows run; manual checklist in `docs/WINDOWS_MANUAL_VERIFICATION.md`) |
| macOS | P2 future | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT BUILT | NOT VERIFIED |
| Linux desktop release | P2 future | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT BUILT | NOT VERIFIED |
| Zorin OS 18.2 (Ubuntu noble) x64 — development machine only | Not a release target; dev/test host | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), [BRIEF.md §2](BRIEF.md) | 2026-12-20 | Source builds (`npm run build`); M7 packaging preflight and source verification pass; no Wine/NSIS build | Unit, integration and Electron E2E passed under Xvfb (latest counts in `STATUS.md`); `npm run dev` window ready |

## Minecraft Java Edition server metadata (verified 2026-12-18)

Checked with read-only HTTPS requests from the development host on 2026-12-18.

| Item | Verified value | Source | Date |
| --- | --- | --- | --- |
| Version manifest endpoint | `https://piston-meta.mojang.com/mc/game/version_manifest_v2.json` (HTTP 200) | Mojang piston-meta | 2026-12-18 |
| Manifest fields | `latest {release, snapshot}`; `versions[] {id, type, url, time, releaseTime, sha1, complianceLevel}`; `type` values: `release`, `snapshot`, `old_beta`, `old_alpha` | Mojang piston-meta | 2026-12-18 |
| Latest release at check | `26.4.1` (releaseTime 2026-12-17T14:36:40+00:00) | Mojang piston-meta | 2026-12-18 |
| Version JSON fields | `javaVersion {component, majorVersion}`; `downloads.server {sha1, size, url}`; `downloads.client {sha1, size, url}` | Mojang piston-meta version JSON for `26.4.1` | 2026-12-18 |
| Latest release server download | `url` on `https://piston-data.mojang.com/v1/objects/<sha1>/server.jar`; `sha1` present; `size` 64187408 bytes | Mojang piston-meta version JSON for `26.4.1` | 2026-12-18 |
| All release server download hosts | Checked all 105 `type: "release"` entries in `version_manifest_v2.json` by fetching each version JSON: 67 releases (`1.9` to `26.4.1`) use `https://piston-data.mojang.com/...`; 32 releases (`1.2.5` to `1.8.9`) use `https://launcher.mojang.com/...`; 6 releases (`1.0`, `1.1`, `1.2.1`, `1.2.2`, `1.2.3`, `1.2.4`) have no `downloads.server` field. Both hosts are allowed for server downloads; missing `downloads.server` returns `no_server_download`. | Mojang piston-meta manifest v2 and version JSONs | 2026-12-18 |
| Latest release required Java | `javaVersion.majorVersion = 25` (`component: java-runtime-epsilon`) | Mojang piston-meta version JSON for `26.4.1` | 2026-12-18 |
| Version JSON integrity | Manifest entry `sha1` matches the version JSON file (verified in M3 metadata client) | Mojang piston-meta | 2026-12-18 |
| Java EULA link | `https://aka.ms/MinecraftEULA` redirects (301) to `https://www.minecraft.net/eula`; the target page timed out from `curl` on this host (HTTP/2 and HTTP/1.1) | `aka.ms` redirect header | 2026-12-18 |
| Official Java links | `https://adoptium.net/` (HTTP 200), `https://www.java.com/en/download/` (HTTP 200) | Official sites | 2026-12-18 |

## Minecraft server runtime

| Edition | CubiDock milestone | Runtime OS support (official source URL needed) | Source / date | Status |
| --- | --- | --- | --- | --- |
| Minecraft Java Edition servers | P0 (M3) | Server runtime runs on Windows, Linux and macOS (Mojang server download); CubiDock release target is Windows 10/11 x64 only. Tested in M3 on Linux (Zorin OS 18.2 x64) with OpenJDK 25. Windows runtime behavior NOT VERIFIED. | [BRIEF.md §2](BRIEF.md), Mojang piston-meta (2026-12-18) | IMPLEMENTED AND VERIFIED on Linux/Xvfb (real E2E: install 26.4.1, SHA-1 check, start, port ready, graceful stop, quit stop, zero leftover processes); Windows NOT VERIFIED |

### M3 runtime test matrix (Linux host)

| Server version | Required Java (manifest) | Java host | Runtime result | Source / date |
| --- | --- | --- | --- | --- |
| Minecraft Java 26.4.1 (latest release) | 25 | OpenJDK 25.0.5.1 | IMPLEMENTED AND VERIFIED: downloaded from official manifest, SHA-1 verified, started, ready on port, graceful `stop` exit code 0, quit shutdown, no leftover process | Real E2E `tests/e2e/real-java-server.spec.ts`, 2026-12-18 |
| Older release metadata (e.g., versions requiring Java 21 or lower) | Manifest `javaVersion.majorVersion` | OpenJDK 25 and 21 detected by `java -version`; no Java 8/17 installed | Detection and compatibility rules unit-tested; `detected < required` blocks install, `detected > required` warns; real server run with older versions NOT VERIFIED | Manifest verified 2026-12-18; unit tests |

Windows-specific items: Windows Java vendor folder discovery, Windows process-tree termination (`taskkill /pid <pid> /T /F`), Windows paths and native file picker are implemented as platform logic but **NOT VERIFIED** on this Linux host.
| Bedrock Dedicated Server | P1 (M8; Windows only in scope; Ubuntu mentioned in ROADMAP) | To verify official support and terms in M8 | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M8](ROADMAP.md), 2026-12-16 | NOT IMPLEMENTED |
| Bedrock on Ubuntu | P2 | To verify in P2 | [BRIEF.md §2](BRIEF.md), 2026-12-16 | NOT IMPLEMENTED |

## M6 security review compatibility (2026-12-20)

| Area | Behavior / controls | Linux status (Zorin OS 18.2 x64) | Windows status |
| --- | --- | --- | --- |
| IPC sender and busy gates | 29/29 handlers check sender, frame URL and main-frame identity (`event.senderFrame === trusted.mainFrame`); `backups:delete`, `files:save`, `files:delete` return `busy` while the per-server backup/restore lock is held | IMPLEMENTED AND VERIFIED (unit `ipc` + integration `backup-concurrency` + E2E suite under Xvfb) | NOT VERIFIED |
| Backup source/config/archive reads | `O_RDONLY | O_NOFOLLOW` + `fstat` regular-file check, bounded reads, size consistency; symlinked source/`server.properties`/archive refused | IMPLEMENTED AND VERIFIED (unit `backup-archive`, integration `backup-service`, backup E2E) | NOT VERIFIED (`O_NOFOLLOW` fallback where Node does not expose it) |
| Server jar and process output | Start/restart refuses missing, symlinked or non-regular `server.jar` (`lstat`); console lines capped at 16,384 chars with `[truncated]` marker and overflow flush, 100-line tail | IMPLEMENTED AND VERIFIED (unit `lifecycle`, lifecycle integration/E2E) | NOT VERIFIED |
| Download partial file | `.part` opened with `O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW` (0600), symlink/non-regular refused, stale regular removed, `sync`, handle closed before rename | IMPLEMENTED AND VERIFIED (integration `download` 8/8, real official 26.4.1 download E2E) | NOT VERIFIED |
| Download integrity / SHA-1 | HTTPS, exact host allowlist, `redirect: 'error'`, manifest size/field caps, version JSON + `server.jar` SHA-1/size verified before rename; SHA-1 kept as accepted residual risk (owner Q6) | IMPLEMENTED AND VERIFIED (M3/M5 real official-server E2E; unit/integration hash mismatch/truncation) | NOT VERIFIED |
| Dependency and license audit | `npm audit --omit=dev` and `npm audit --json` exit 0 with 0 vulnerabilities (2026-12-20); 175 lock entries (3 runtime + 172 dev), 148 installed paths + 27 optional platform entries; `THIRD-PARTY-NOTICES` draft; Electron `LICENSES.chromium.html` must ship in M7 | COMPLETED (audit evidence in `docs/SECURITY_AUDIT_M6.md`) | Packaging NOT VERIFIED (M7) |

## M7 installer and CI compatibility (2026-12-20)

| Area | Configuration / behavior | Linux local status (Zorin OS 18.2 x64) | Windows / GitHub Actions status |
| --- | --- | --- | --- |
| NSIS packaging config | `electron-builder@26.18.1` devDependency only; `appId: com.cubidock.app`; `productName: CubiDock`; Windows x64 NSIS; `artifactName: CubiDock-${version}-windows-x64-unsigned-setup.${ext}`; assisted `oneClick:false`; per-user `perMachine:false`, `allowElevation:false`; selectable directory; Start Menu + Desktop shortcuts; `runAfterFinish:false`; `deleteAppDataOnUninstall:false`; `requestedExecutionLevel: asInvoker`; `asar:true`; `extraResources` LICENSE, THIRD-PARTY-NOTICES, Electron `LICENSES.chromium.html` | Config validated by `node scripts/package-windows.mjs --check` (exit 0); no NSIS build attempted | **NOT VERIFIED** — no git remote configured; GitHub Actions not executed; Linux host without Wine |
| Original icon | Node built-ins only (`scripts/generate-icon.mjs`), original geometric cube + dock tile, multi-size 16/24/32/48/64/128/256 ICO, no Minecraft assets | Generated and structurally validated (`file`: 7 icons, 32 bpp, 256 PNG) | **NOT VERIFIED** as Windows installer/app/shortcut icon (packaged artifacts not built) |
| Packaged notices / no server files | `scripts/verify-package.mjs --source` and `--win-unpacked` check required notices, Chromium file byte equality/SHA-256, ASAR contents and forbidden Minecraft server files/JARs | `--source` PASS (238 repo files, no server files/JARs); `--win-unpacked` not runnable | **NOT VERIFIED** — packaged output and Authenticode not available locally |
| Checksums and unsigned release notes | `scripts/generate-checksums.mjs` writes/verifies `SHA256SUMS.txt`; `scripts/generate-release-notes.mjs` writes `CubiDock-<version>-UNSIGNED-RELEASE-NOTES.md` with prominent `UNSIGNED BUILD` | Temp-file checksum + release notes checks PASS (fake installer only) | **NOT VERIFIED** against real NSIS artifact |
| GitHub Actions CI | `.github/workflows/ci.yml`: Ubuntu full suite Node 24.24.0 + Java 25 Temurin (real Mojang network, real official-server E2E); Windows x64 lint/typecheck/unit/build/NSIS package/verify/SHA-256/notes/`NotSigned`/silent install-launch-uninstall smoke; draft release on `v*` using `gh release create --draft`; all 5 actions pinned to verified 40-char SHAs; top-level `permissions: contents: read` | YAML parsed; all `uses:` pinned (0 unpinned) | **NOT VERIFIED** — no git remote configured; GitHub Actions not executed |
| Windows install / signature / uninstall | `scripts/verify-installed-windows.mjs` checks installer and installed exe `NotSigned`, silent per-user install, launches installed app with Playwright, silent uninstall, app-data marker preserved | Script linted; exits 1 on Linux with NOT VERIFIED reason | **NOT VERIFIED** — Linux host without Wine; clean Windows checklist in `docs/WINDOWS_MANUAL_VERIFICATION.md` |
| Code signing docs / P2 drafts | `docs/CODE_SIGNING.md` covers Windows signing options/costs and future macOS notarization; inactive P2 drafts `docs/p2-workflow-drafts/{macos,linux}.yml.draft` start with `P2 — UNTESTED — NOT A RELEASE TARGET` | Docs/drafts written; P2 drafts never executed and not in `.github/workflows/` | **NOT IMPLEMENTED / NOT VERIFIED** — no certificates, secrets, Apple account or P2 builds |
| Dev/build-only advisory status | `npm audit --omit=dev --json` 0 runtime vulnerabilities; full `npm audit --json` 13 dev/build-only findings (1 High `tar@7.5.24`, 12 Moderate via `minimatch`/`glob`/`semver`/build tools) accepted by owner Q1 | Audits run 2026-12-20; no `npm audit fix`, no overrides | Same lockfile expected in CI; advisories are build-tool only, not bundled |

## M4 feature compatibility (2026-12-18)

| Feature | Behavior / limits | Linux status (Zorin OS 18.2 x64) | Windows status |
| --- | --- | --- | --- |
| Console | 2000-line per-server ring buffer in main; ISO timestamps stored, local `HH:mm:ss` shown/exported; `stdout`/`stderr`/`system` streams; command input enabled only when `running`; Clear view is UI-only; export via native Save dialog default `<server>-console-<timestamp>.log` in `settings.downloadDirectory` | IMPLEMENTED AND VERIFIED (unit console-hub 6/6, integration console-routing 1/1 with two real Java fixtures, E2E server-console 1/1, real official-server E2E console history/command `list`); native Save dialog handler unit-tested, dialog clicks NOT VERIFIED automatically | NOT VERIFIED |
| File manager | Browse/read/save allowed text types `.txt .properties .json .yml .yaml .conf .cfg .log .mcfunction .md` (max 256 KiB), max 2000 listed entries; delete single files or empty folders only with confirmation (`confirmed: true`); non-empty folders refused; no create/rename/upload/download/move; `server.jar`, `eula.txt`, `server.properties` protected (`server.properties` points to Configuration tab); symlinks listed but not openable/deletable; traversal/absolute paths rejected | IMPLEMENTED AND VERIFIED (unit path-safety 15/15, integration file-service 12/12, E2E file-manager 1/1 incl. forged IPC and outside files intact, real official-server E2E edit/save/delete) | NOT VERIFIED (Windows device/UNC rules unit-tested only) |
| Configuration editor | 10 known keys (`server-port`, `max-players`, `gamemode`, `difficulty`, `level-name`, `motd`, `online-mode`, `pvp`, `view-distance`, `white-list`); preserves comments, unknown keys, order and CRLF; invalid-configuration banner with line numbers; Save disabled on invalid values, structural errors (malformed line, duplicate key) or missing file; main blocks save unless status is `stopped` or `crashed`; atomic write, 256 KiB limit, symlink/invalid UTF-8 rejected | IMPLEMENTED AND VERIFIED (unit server-properties 11/11, integration 3/3, E2E config-editor 1/1, real official-server E2E load/save and running block) | NOT VERIFIED |
| Safe server deletion | Allowed only when `stopped`/`crashed` (main-enforced); explicit choice remove-only vs delete directory; remove-only one confirmation; delete-files requires exact typed server name and shows full path; strict path safety (registered directory only, non-symlink, `realpath` equality, refuses root/home/ancestors/system/default server, download and userData directories and root children); symlinks unlinked not followed; missing directory removes entry and reports it | IMPLEMENTED AND VERIFIED (unit delete-server 10/10, store 9/9, lifecycle 8/8; integration delete-server 5/5, lifecycle 5/5; E2E delete-server 1/1; real official-server E2E delete dialog cancel) | NOT VERIFIED |
| Open server directory | Validates registered server id and existing directory, then calls `shell.openPath` in main | Handler unit-tested with injected shell; E2E checks button and unknown-id rejection; real OS file-manager opening NOT VERIFIED automatically | NOT VERIFIED |

## M5 feature compatibility (2026-12-20)

| Feature | Behavior / limits | Linux status (Zorin OS 18.2 x64) | Windows status |
| --- | --- | --- | --- |
| Local backups | `.tar.gz` (Node built-ins only) in `<serverDirectory>/backups/backup-YYYYMMDD-HHmmss[-n].tar.gz`; manifest first entry with per-file size/SHA-256; contents = world (`level-name`/fallback `world`) + `server.properties`, `eula.txt`, present `whitelist.json`, `ops.json`, `banned-players.json`, `banned-ips.json`; excludes `server.jar`, `logs/`, `libraries/`, `crash-reports/`, `backups/`; missing world refused; create/restore only when status is `stopped`/`crashed` (main + UI); limits 50k entries, 2 GiB file, 4 GiB total, 16 MiB manifest, 512-byte path; strict reader rejects traversal/absolute paths/symlinks/hardlinks/special/dup entries; restore verifies archive, creates + verifies automatic safety backup, stage-extracts, cleanly replaces world/configs without touching `server.jar`/`logs/`/`backups/`, rolls back on failure; damaged archives rejected; delete requires confirmation | IMPLEMENTED AND VERIFIED (unit backup-archive 4/4, integration backup-service 6/6, E2E backups 2/2 incl. forged IPC and corrupt archive; real official-server E2E create/verify/restore with real world) | NOT VERIFIED |
| Backups folder protection | Top-level `backups/` and contents are protected in the generic File Manager (`protected_directory`, marked protected in listing); managed only through the Backups UI | IMPLEMENTED AND VERIFIED (integration file-service + E2E backups spec forged `files.delete/read/save` rejected and Files tab hint) | NOT VERIFIED |
| System monitoring | Node built-ins `os` CPU deltas, RAM, disk (`fs.statfs`), uptime; 3000 ms poll; pause on `hide`/`minimize`/`closed`, resume at once on `show`/`restore`, no blur pause; unavailable shown as `Unavailable`, never `0` | IMPLEMENTED AND VERIFIED (unit monitoring 11/11 incl. poller pause/resume, integration monitoring 5/5, E2E monitoring 1/1 real system values; real official-server E2E live cards) | NOT VERIFIED |
| Server process metrics | Linux `/proc/<pid>` RSS and CPU ticks (USER_HZ 100) only while `running`; unavailable when stopped/missing; Windows collector returns unavailable | IMPLEMENTED AND VERIFIED on Linux (unit + integration real `/proc` sample of test process; E2E real Java fixture process memory/uptime; real official server) | NOT VERIFIED (Windows process collector intentionally unavailable) |
| Player count | Java Server List Ping TCP to `127.0.0.1:<port>` only while `running`, 1500 ms timeout, strict JSON; `Unavailable` when not running/unreachable/malformed; real `0 / max` allowed for running server with zero players | IMPLEMENTED AND VERIFIED (unit ping parser, integration real local TCP ping, E2E fake ping `3 / 20` + stopped `Unavailable`, real official 26.4.1 server E2E real `0 / 20`) | NOT VERIFIED |
| Activity log | `userData/activity.json` (`schemaVersion: 1`, newest first, max 50): `server_created`, `server_started`, `server_stopped`, `server_crashed`, `server_deleted`, `backup_created`, `backup_restored`, `backup_deleted`, `config_saved`; atomic writes, corrupt file preserved as `activity.corrupt-<stamp>.json`; persists across restarts; shown on Dashboard | IMPLEMENTED AND VERIFIED (unit activity-log 4/4, E2E backups/monitoring activity checks + persistence across app restart, real official-server E2E backup events) | NOT VERIFIED |
| M5 UI placement | Full Backups panel on Backups page and server detail Backups tab; system monitoring + Recent Activity on Dashboard; per-server memory/uptime/players on My Servers cards and ServerDetailPage | IMPLEMENTED AND VERIFIED (E2E app-shell, backups 2/2, monitoring 1/1, real official-server E2E; owner visual check still needed) | NOT VERIFIED |

## Runtime and tooling versions on the development host
| Component | Observed value | Source | Date | Status |
| --- | --- | --- | --- | --- |
| Node (system, unused for CubiDock) | v18.19.1, npm 9.2.0 | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | 2026-12-16 | EOL; not used |
| Node (project-local `.tooling/node`) | v24.24.0, npm 11.21.3; archive SHA-256 verified from nodejs.org | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), `DECISIONS.md` ADR-002 | 2026-12-16 | Used for all M1/M2 checks |
| Java runtimes installed | OpenJDK 25.0.5.1 (default, `/usr/lib/jvm/java-25-openjdk-amd64`) and JDK 21 (`/usr/lib/jvm/java-21-openjdk-amd64`); `javac` 25.0.5.1; `JAVA_HOME` unset; no Java 8 or 17 installed | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), checked 2026-12-18 | 2026-12-18 | Used for M3 detection and real server run (latest release 26.4.1 requires Java 25); Java 8/17 compatibility paths unit-tested only |
| Electron | 45.7.0 | `package.json`, `package-lock.json` | 2026-12-16 | Linux build runs M2 shell and settings; Windows NOT VERIFIED |
| Windows installer (NSIS / electron-builder) | `electron-builder@26.18.1` exact devDependency (MIT); NSIS x64 config, icon, scripts and CI workflow present | `package.json`, `package-lock.json`, [ROADMAP.md M7](ROADMAP.md) | 2026-12-20 | NOT VERIFIED (no remote/CI, Linux without Wine; installer not built) |

## Networking / tunnel providers
| Provider | CubiDock support | Source | Date | Status |
| --- | --- | --- | --- | --- |
| Playit.gg | P1 (M9) | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M9](ROADMAP.md) | 2026-12-16 | NOT IMPLEMENTED; documented integration method to be investigated in M9 |
| Other tunnel providers | P2 | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT IMPLEMENTED |
