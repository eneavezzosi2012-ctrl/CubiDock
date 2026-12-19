# CubiDock — Compatibility Matrix

Updated: 2026-12-18 (M4 console, file manager, configuration editor and safe server deletion). Every entry records a source and date. External Minecraft/Bedrock/Java compatibility facts are verified against official primary sources with URLs; no URLs or versions are invented here.

## Scope separation
This file separates **OS supported by CubiDock** (the desktop app release target) from **OS supported by the server runtime** (Minecraft Java server / Bedrock Dedicated Server). An OS can run the server runtime without being a CubiDock release target, and vice versa.

## CubiDock application platform

| Item | CubiDock support | Source | Date | Build status | Test status |
| --- | --- | --- | --- | --- | --- |
| Windows 10/11 x64 | P0 release target | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M7](ROADMAP.md) | 2026-12-16 | NOT BUILT (installer is M7) | NOT VERIFIED on Windows |
| macOS | P2 future | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT BUILT | NOT VERIFIED |
| Linux desktop release | P2 future | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT BUILT | NOT VERIFIED |
| Zorin OS 18.2 (Ubuntu noble) x64 — development machine only | Not a release target; dev/test host | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), [BRIEF.md §2](BRIEF.md) | 2026-12-16 | Source builds (`npm run build`); M4 console/files/config/delete working | Unit, integration and Electron E2E passed under Xvfb (M4 counts in `STATUS.md`); `npm run dev` window ready |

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

## M4 feature compatibility (2026-12-18)

| Feature | Behavior / limits | Linux status (Zorin OS 18.2 x64) | Windows status |
| --- | --- | --- | --- |
| Console | 2000-line per-server ring buffer in main; ISO timestamps stored, local `HH:mm:ss` shown/exported; `stdout`/`stderr`/`system` streams; command input enabled only when `running`; Clear view is UI-only; export via native Save dialog default `<server>-console-<timestamp>.log` in `settings.downloadDirectory` | IMPLEMENTED AND VERIFIED (unit console-hub 6/6, integration console-routing 1/1 with two real Java fixtures, E2E server-console 1/1, real official-server E2E console history/command `list`); native Save dialog handler unit-tested, dialog clicks NOT VERIFIED automatically | NOT VERIFIED |
| File manager | Browse/read/save allowed text types `.txt .properties .json .yml .yaml .conf .cfg .log .mcfunction .md` (max 256 KiB), max 2000 listed entries; delete single files or empty folders only with confirmation (`confirmed: true`); non-empty folders refused; no create/rename/upload/download/move; `server.jar`, `eula.txt`, `server.properties` protected (`server.properties` points to Configuration tab); symlinks listed but not openable/deletable; traversal/absolute paths rejected | IMPLEMENTED AND VERIFIED (unit path-safety 15/15, integration file-service 12/12, E2E file-manager 1/1 incl. forged IPC and outside files intact, real official-server E2E edit/save/delete) | NOT VERIFIED (Windows device/UNC rules unit-tested only) |
| Configuration editor | 10 known keys (`server-port`, `max-players`, `gamemode`, `difficulty`, `level-name`, `motd`, `online-mode`, `pvp`, `view-distance`, `white-list`); preserves comments, unknown keys, order and CRLF; invalid-configuration banner with line numbers; Save disabled on invalid values, structural errors (malformed line, duplicate key) or missing file; main blocks save unless status is `stopped` or `crashed`; atomic write, 256 KiB limit, symlink/invalid UTF-8 rejected | IMPLEMENTED AND VERIFIED (unit server-properties 11/11, integration 3/3, E2E config-editor 1/1, real official-server E2E load/save and running block) | NOT VERIFIED |
| Safe server deletion | Allowed only when `stopped`/`crashed` (main-enforced); explicit choice remove-only vs delete directory; remove-only one confirmation; delete-files requires exact typed server name and shows full path; strict path safety (registered directory only, non-symlink, `realpath` equality, refuses root/home/ancestors/system/default server, download and userData directories and root children); symlinks unlinked not followed; missing directory removes entry and reports it | IMPLEMENTED AND VERIFIED (unit delete-server 10/10, store 9/9, lifecycle 8/8; integration delete-server 5/5, lifecycle 5/5; E2E delete-server 1/1; real official-server E2E delete dialog cancel) | NOT VERIFIED |
| Open server directory | Validates registered server id and existing directory, then calls `shell.openPath` in main | Handler unit-tested with injected shell; E2E checks button and unknown-id rejection; real OS file-manager opening NOT VERIFIED automatically | NOT VERIFIED |

## Runtime and tooling versions on the development host
| Component | Observed value | Source | Date | Status |
| --- | --- | --- | --- | --- |
| Node (system, unused for CubiDock) | v18.19.1, npm 9.2.0 | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | 2026-12-16 | EOL; not used |
| Node (project-local `.tooling/node`) | v24.24.0, npm 11.21.3; archive SHA-256 verified from nodejs.org | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), `DECISIONS.md` ADR-002 | 2026-12-16 | Used for all M1/M2 checks |
| Java runtimes installed | OpenJDK 25.0.5.1 (default, `/usr/lib/jvm/java-25-openjdk-amd64`) and JDK 21 (`/usr/lib/jvm/java-21-openjdk-amd64`); `javac` 25.0.5.1; `JAVA_HOME` unset; no Java 8 or 17 installed | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), checked 2026-12-18 | 2026-12-18 | Used for M3 detection and real server run (latest release 26.4.1 requires Java 25); Java 8/17 compatibility paths unit-tested only |
| Electron | 45.7.0 | `package.json`, `package-lock.json` | 2026-12-16 | Linux build runs M2 shell and settings; Windows NOT VERIFIED |
| Windows installer (NSIS / electron-builder) | Planned for M7; not installed in M1/M2 | [ROADMAP.md M7](ROADMAP.md) | 2026-12-16 | NOT IMPLEMENTED, NOT VERIFIED |

## Networking / tunnel providers
| Provider | CubiDock support | Source | Date | Status |
| --- | --- | --- | --- | --- |
| Playit.gg | P1 (M9) | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M9](ROADMAP.md) | 2026-12-16 | NOT IMPLEMENTED; documented integration method to be investigated in M9 |
| Other tunnel providers | P2 | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT IMPLEMENTED |
