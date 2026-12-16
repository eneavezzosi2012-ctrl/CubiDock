# CubiDock — Roadmap and Acceptance Criteria

Rules for every milestone are in `AGENT_RULES.md`. Scope levels (P0/P1/P2) are defined in `BRIEF.md`.
Work on **one milestone at a time**. Never start the next one without owner approval.

Confirmed by owner versus the original spec (§18):
- Console/files/config moved before Bedrock, because a Java server is not usable without a console.
- Backups and monitoring moved before Bedrock, for the same reason (P0 before P1).
- Security review and Windows installer/CI placed in M6–M7 so all P0 deliverables are audited, built, and verified before starting P1 milestones (M8–M9).
- Partners empty state placed in M2 (sidebar completeness) and Update check placed in M9 (P1).

---

## M1 — Architecture, environment, project skeleton (P0)

- Read-only inspection of the environment (OS, Node, npm, git, Java, available tools). Record it in `docs/ENVIRONMENT.md`.
- Git repository verified (already initialized on `main` with `m0-done` baseline); `.gitignore`, `LICENSE` (Apache-2.0), `README.md` stub, and folder structure matching the module list in `BRIEF.md` (including `file management`) created on `milestone/m1-skeleton`.
- `STATUS.md` and `DECISIONS.md` updated; `RISKS.md` and `COMPATIBILITY.md` created (skeletons, with real content where already known).
- Feature classification P0/P1/P2 confirmed against `BRIEF.md`.
- Working scripts: `install`, `dev`, `lint`, `typecheck`, `test`, `build`. A minimal Electron window opens. At least one Vitest unit test and one Playwright Electron smoke test (opening and closing the minimal window) pass.
- **No feature code.** Final output: architecture summary, known limitations, open questions. Stop and wait for owner approval.

## M2 — App shell, navigation, themes, settings (P0)

- Sidebar with the 8 items (Dashboard, My Servers, Create Server, Backups, Networking, Settings, Partners, About CubiDock); routing works.
- Pages for features not built yet show an honest "not available yet" state with no dummy controls. Partners page shows a neutral empty state (sidebar placeholder only; actual Partners feature remains P1).
- Light and Dark themes, selectable, persisted across restarts.
- Settings store: schema-validated, atomic writes, safe defaults, corrupted-file recovery. Settings page: theme, default server directory, download directory, RAM preferences, notifications, log management, language preference (architecture only), app info.
- Secure Electron baseline from `BRIEF.md` verified and documented. Typed IPC layer with input validation.
- i18n structure with English strings externalized. About page with disclaimer and version.
- Tests: settings persistence, theme persistence, IPC validation.

## M3 — Java server creation and lifecycle (P0)

- Version list from the official Mojang version manifest (verify the current official endpoints and hash fields from primary sources; record them with date in `COMPATIBILITY.md`). Latest stable highlighted. No invented versions or URLs.
- Download with progress, SHA-1 verification against the manifest, clear errors, resumable or cleanly restartable on failure.
- Java runtime detection (parse `java -version`), compatibility check per Minecraft version (use the version metadata's required Java version if present). If missing or incompatible: guided instructions with official links. Automatic runtime download is P1, not required.
- 5-step wizard: Edition (Bedrock disabled with a clear explanation for now), Version, Configuration (name, directory, RAM, max players, game mode, difficulty, world name, port, other server.properties), Installation, Completion. All inputs validated (ports, RAM, paths, names).
- EULA: explicit user action required before `eula.txt` is written with `eula=true`.
- Lifecycle: start, stop (graceful `stop` command to stdin, timeout, then terminate the process tree), restart, crash/unexpected-exit detection, resource cleanup, startup error handling. Status is only "running" when the process is verified.
- My Servers page and server cards with real data; Dashboard shows real counts (total, running, stopped).
- Tests: unit tests for validation and version/hash logic; **at least one real end-to-end test** that installs and starts a real Java server in a controlled directory and stops it gracefully. If this cannot be run in the environment, report "not verified" and say why.

## M4 — Console, file manager, configuration (P0)

- Real-time console per server: timestamped lines, scrolling, error display, command input delivered to the correct process, log export.
- File manager restricted to the server directory: canonicalized paths, blocked traversal (`..`, symlinks, absolute paths, UNC paths, Windows device names), allowlist of editable text types, size limits, confirmation for destructive actions, protection for critical files.
- Config editor for `server.properties` with validation and invalid-configuration detection. Open server directory in the OS file manager.
- Tests: path traversal and symlink attack cases, edit/save, validation, console command routing between two servers.

## M5 — Backups and monitoring (P0)

- Backups: create (world + relevant config; handle running servers safely, e.g. save-off/save-all flush or require stopped server, documented), list with date and size, restore with explicit confirmation and automatic pre-restore safety backup, delete with confirmation. Integrity verified before reporting success.
- Monitoring: CPU, RAM, disk, server process memory, uptime, player count when available. Unavailable shows as unavailable. Conservative polling interval, paused when the window is hidden.
- Dashboard recent activity from real events.
- Tests: backup/restore round-trip with real files, corrupted-archive detection, monitoring unavailable-vs-zero behavior.

## M6 — Security review and test hardening (P0)

- Threat model (short) covering the P0 application.
- IPC and filesystem audit. Process execution review (no shell injection). Download verification review. Logging review for secrets.
- Dependency vulnerability audit and license audit; results in `THIRD-PARTY-NOTICES` draft and `RISKS.md`.
- Full automated P0 suite (unit, integration, E2E) run and reported with exact commands. Fix all critical findings before packaging P0.

## M7 — Windows installer and CI (P0)

- NSIS installer via electron-builder for P0, tested by actually installing and running it in a clean Windows location where possible (otherwise mark Windows-specific execution/installer test as NOT VERIFIED and explain why).
- GitHub Actions: tests, Windows build, SHA-256 checksums, release notes. Builds are labeled **unsigned** until signing exists. Document code signing and (for later) macOS notarization.
- macOS/Linux workflows may be drafted but are P2 and must be labeled untested.
- Completing M7 verifies the P0 feature set before any P1 milestone begins.

## M8 — Bedrock on Windows (P1)

- Edition check against OS support (Bedrock Dedicated Server officially supports Windows and Ubuntu, not macOS). Unsupported systems get a clear explanation.
- Investigate the current official download source and terms. There may be no stable official API: if reliable automatic download is not possible, implement a transparent guided import (user downloads the official package, CubiDock verifies and unpacks it) and document why.
- Show the applicable license terms and require acknowledgement. UDP port handling and validation. Lifecycle, console, backups reuse M3–M5 modules.
- Security/IPC/path validation checks for Bedrock inputs and files.
- Tests as in M3, with a real Bedrock server run if feasible, otherwise reported as not verified.

## M9 — Networking, Playit.gg, and update check (P1)

- Provider interface (start, stop, status, connection info, error model).
- Investigate currently documented and permitted Playit.gg integration methods; record sources and dates. No reverse engineering, no embedded tokens.
- If a reliable integration is possible: official helper handling with verification, guided authentication, status monitoring, disconnect detection, connection instructions (Java=TCP, Bedrock=UDP, verified per provider). Otherwise: a transparent guided setup, clearly labeled.
- Never change router or firewall settings silently.
- Update check against the official CubiDock repository releases: shows installed and available version, links to the release, verifies checksums for any downloaded file, never installs unverified binaries or replaces application files silently.
- P1 security and dependency/license audit update covering M8–M9 additions.

## M10 — Documentation and final release preparation (P0/P1)

- LICENSE, README, THIRD-PARTY-NOTICES, PRIVACY POLICY draft, CONTRIBUTING, SECURITY.md (reporting instructions), user guide, architecture docs, release instructions.
- Documentation matches the real implementation. Final `COMPATIBILITY.md`, `RISKS.md`, known limitations.
- "Production-ready" may be claimed only if all conditions in `AGENT_RULES.md` §9 are met. Otherwise say "pre-release" and list what is missing.