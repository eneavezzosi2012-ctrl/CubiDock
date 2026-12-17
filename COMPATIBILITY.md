# CubiDock — Compatibility Matrix

Updated: 2026-12-16 (M2 app shell and settings). Every entry records a source and date. External Minecraft/Bedrock/Java compatibility facts will be verified against official primary sources with URLs in M3 and M8; no URLs or versions are invented here.

## Scope separation
This file separates **OS supported by CubiDock** (the desktop app release target) from **OS supported by the server runtime** (Minecraft Java server / Bedrock Dedicated Server). An OS can run the server runtime without being a CubiDock release target, and vice versa.

## CubiDock application platform

| Item | CubiDock support | Source | Date | Build status | Test status |
| --- | --- | --- | --- | --- | --- |
| Windows 10/11 x64 | P0 release target | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M7](ROADMAP.md) | 2026-12-16 | NOT BUILT (installer is M7) | NOT VERIFIED on Windows |
| macOS | P2 future | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT BUILT | NOT VERIFIED |
| Linux desktop release | P2 future | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT BUILT | NOT VERIFIED |
| Zorin OS 18.2 (Ubuntu noble) x64 — development machine only | Not a release target; dev/test host | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), [BRIEF.md §2](BRIEF.md) | 2026-12-16 | Source builds (`npm run build`); M2 shell/settings working | Unit 58/58 passed; Electron E2E 8/8 passed under Xvfb (M2); `npm run dev` window ready |

## Minecraft server runtime (deferred details)

| Edition | CubiDock milestone | Runtime OS support (official source URL needed) | Source / date | Status |
| --- | --- | --- | --- | --- |
| Minecraft Java Edition servers | P0 (M3) | To verify from official Mojang/Minecraft sources in M3 | [BRIEF.md §2](BRIEF.md), 2026-12-16 | NOT IMPLEMENTED |
| Bedrock Dedicated Server | P1 (M8; Windows only in scope; Ubuntu mentioned in ROADMAP) | To verify official support and terms in M8 | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M8](ROADMAP.md), 2026-12-16 | NOT IMPLEMENTED |
| Bedrock on Ubuntu | P2 | To verify in P2 | [BRIEF.md §2](BRIEF.md), 2026-12-16 | NOT IMPLEMENTED |

## Runtime and tooling versions on the development host
| Component | Observed value | Source | Date | Status |
| --- | --- | --- | --- | --- |
| Node (system, unused for CubiDock) | v18.19.1, npm 9.2.0 | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | 2026-12-16 | EOL; not used |
| Node (project-local `.tooling/node`) | v24.24.0, npm 11.21.3; archive SHA-256 verified from nodejs.org | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md), `DECISIONS.md` ADR-002 | 2026-12-16 | Used for all M1/M2 checks |
| Java runtimes installed | OpenJDK 25.0.5.1 (default) and JDK 21 under `/usr/lib/jvm`; `JAVA_HOME` unset | [docs/ENVIRONMENT.md](docs/ENVIRONMENT.md) | 2026-12-16 | Detection only; Minecraft Java version compatibility to verify in M3 |
| Electron | 45.7.0 | `package.json`, `package-lock.json` | 2026-12-16 | Linux build runs M2 shell and settings; Windows NOT VERIFIED |
| Windows installer (NSIS / electron-builder) | Planned for M7; not installed in M1/M2 | [ROADMAP.md M7](ROADMAP.md) | 2026-12-16 | NOT IMPLEMENTED, NOT VERIFIED |

## Networking / tunnel providers
| Provider | CubiDock support | Source | Date | Status |
| --- | --- | --- | --- | --- |
| Playit.gg | P1 (M9) | [BRIEF.md §2](BRIEF.md), [ROADMAP.md M9](ROADMAP.md) | 2026-12-16 | NOT IMPLEMENTED; documented integration method to be investigated in M9 |
| Other tunnel providers | P2 | [BRIEF.md §2](BRIEF.md) | 2026-12-16 | NOT IMPLEMENTED |
