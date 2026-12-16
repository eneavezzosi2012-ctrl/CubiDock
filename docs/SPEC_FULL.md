# CUBIDOCK — FULL PROJECT SPECIFICATION
## Version 1.1 — MVP (revised)

Detailed reference specification. Precedence if documents conflict:
`AGENT_RULES.md` > `BRIEF.md` > `ROADMAP.md` > this file.
Features are tagged **[P0]** (first functional release), **[P1]** (after P0 is verified) or **[P2]** (future). Untagged items are P0.
Deferred items are deferred, not removed. Any change of scope level needs an entry in `DECISIONS.md` and owner approval.

You are building a real desktop application, not a prototype, mockup or demo. Priorities, in order: working functionality, stability, security, maintainability, polish.
Work incrementally, one milestone at a time, and verify each milestone before reporting it.

---

# 1. Project identity

- **Product:** CubiDock, a Minecraft server management desktop application.
- **Audience:** Minecraft beginners, experienced players, private server admins, communities, people hosting from their own computer.
- **Platforms:** Windows 10/11 x64 **[P0]**. macOS and Linux **[P2]**.
- **Server technologies:** Java Edition **[P0]**. Bedrock Dedicated Server on officially supported systems (Windows, Ubuntu) **[P1]**.
- **Language:** English first, architecture ready for translations.
- **Pricing:** completely free. **License:** Apache-2.0 intended, subject to dependency license checks. Public open source.
- **Themes:** Light and Dark, user-selectable, persisted.
- Independent project: never imply affiliation with Mojang or Microsoft.

# 2. Analysis and environment

Before writing feature code, inspect the environment (OS, SDKs, Node, git, Java, build tools), record it in `docs/ENVIRONMENT.md`, and confirm the stack and structure.
The stack is decided in `BRIEF.md` (Electron + TypeScript, React + Vite, Vitest, Playwright, electron-builder). It may be challenged only in the Milestone 1 plan, with a written justification.

**Development environment note:** development happens on Zorin OS (Ubuntu-based Linux). Anything specific to Windows (process-tree termination, Windows paths, NSIS installer, Windows-only behavior) must be reported as NOT VERIFIED until tested on real Windows. Never claim Windows support from Linux test results alone.

Do not generate the whole application in one operation. Do not assume any dependency is installed.

# 3. User interface and design

Professional, modern, clean, minimalist, intuitive, responsive to window size, consistent across systems. Light and Dark mode.

**Sidebar:** Dashboard, My Servers, Create Server, Backups, Networking, Settings, Partners, About CubiDock. Navigation is functional from Milestone 2.
Pages whose features are not built yet show an honest "not available yet" state with no dummy controls. Never create a button without a real implementation.

**Dashboard:** total configured servers, running servers, stopped servers, aggregate CPU and RAM where available, recent activity, quick server actions, app version. Real data only; no fabricated statistics.

**Server cards:** name, edition, version, running status, player count when available, memory usage where available, Start, Stop, Restart, Console, Settings.

# 4. Server creation wizard

Multi-step wizard.

1. **Edition:** Java **[P0]**, Bedrock **[P1]**. Check OS compatibility before allowing installation. Official Bedrock Dedicated Server supports Windows and Ubuntu, not macOS. Never pretend unsupported configurations work; explain the limitation clearly.
2. **Version:** retrieve versions from official or appropriately licensed sources. For Java, use the official Mojang version manifest; verify current endpoints and hash fields from primary sources and record them with the date in `COMPATIBILITY.md`. Show latest stable, version selection, download progress, hash verification, clear errors. Never invent version numbers or URLs.
3. **Configuration:** server name, installation directory, RAM (where supported), max players, game mode, difficulty, world name, port, additional supported server properties. Validate every input.
4. **Installation:** create the directory, download, verify, install components, generate configuration files, prepare first launch.
   - Java: detect compatible runtimes (parse `java -version`; use the version metadata's required Java version if present). If missing or incompatible, give guided instructions with official links. Automatic runtime download is **[P1]**.
   - Java EULA: explicit user action required before writing `eula=true`.
   - Bedrock **[P1]**: show the applicable official license terms and require acknowledgement. If no stable official download interface exists, implement a transparent guided import (the user downloads the official package; CubiDock verifies and unpacks it) and document why.
   - Never redistribute Minecraft server files in the CubiDock installer.
5. **Completion:** success, location, edition and version, first-start instructions, Start button.

# 5. Server management

Real lifecycle management using real OS processes: start, stop, restart, monitor, open console, view logs, edit configuration, open server directory.
Required: process state detection, graceful shutdown (send `stop`, wait with timeout, then terminate the process tree), startup error handling, unexpected-termination detection, resource cleanup.
Never report a server as online unless its process is verified running.

**Console:** real-time output, timestamped lines, command input delivered to the correct server process, scrolling, error display, log export.

# 6. File management and configuration

Safe file manager: browse server directories, view and edit supported text files, save, detect invalid configuration, confirm destructive actions, protect critical files.
No unrestricted filesystem access. Prevent path traversal: canonicalize paths and block `..`, symlinks escaping the server directory, absolute and UNC paths, and Windows device names. Use an allowlist of editable file types and size limits.

# 7. Backups

Local backups: create, list (date and size), restore, delete with confirmation.
Preserve worlds and relevant configuration. Handle running servers safely (flush with save-off/save-all, or require a stopped server; document the choice). Never overwrite an existing world without explicit confirmation; create an automatic safety backup before restore. Verify integrity before reporting success. Cloud backup is out of the MVP.

# 8. System monitoring

Real-time where available: CPU, RAM, server process memory, disk, uptime, player count.
Unavailable data is shown as unavailable, never as zero, never invented. Avoid excessive polling (conservative interval, paused when the window is hidden).

# 9. Networking and tunneling **[P1]**

A dedicated Networking section with a modular provider interface (start, stop, status, connection info, error model).
First provider: Playit.gg. Investigate the currently supported official integration methods and record sources and dates.
Where permitted: obtain or locate the official helper, verify it, guide authentication, start/stop the tunnel, monitor status, retrieve connection info if supported, show instructions, detect disconnections, show actionable errors.
Do not fabricate an API, do not reverse-engineer private authentication, do not embed tokens. Do not assume support for every protocol or free-plan feature: Java generally uses TCP, Bedrock generally uses UDP; verify per provider.
If a reliable integration is not possible with documented and permitted interfaces, provide a transparent guided setup, clearly labeled, instead of a fake integration.
Never silently modify router settings or disable firewall protections.

# 10. Security

Core requirement. Safe process execution (arguments as arrays, no shell string concatenation), strict input validation, secure filesystem operations, protected credentials, no hardcoded secrets, verified downloads, dependency security checks, clear permission handling, error logging without secrets.
Never execute downloaded scripts. Never request administrator rights unnecessarily. Never disable antivirus or firewall. Treat downloaded files and external responses as untrusted. Do not expose credentials in logs or screenshots.
Electron baseline: contextIsolation on, nodeIntegration off, sandbox where possible, typed preload API, strict CSP, validated IPC.

# 11. Settings

Theme, language preference (architecture), default server directory, download directory, RAM preferences, notification preferences, update checks **[P1]**, log management, app information. Persisted across sessions with schema validation and corrupted-file recovery.

# 12. Updates **[P1]**

Check the official CubiDock repository for new releases. Show installed and available version, link to the official release, verify downloaded files against published checksums. Never install unverified binaries, never replace application files silently. Full automatic updates **[P2]**.

# 13. Partners and monetization **[P1]**

CubiDock stays free. A discreet Partners page prepared for: partner name, logo, short description, official link, sponsorship disclosure.
It shows an empty or neutral state until real agreements exist. No fake sponsors, no intrusive advertising, no personal data collection for advertising, no affiliate links without a real agreement.

# 14. Legal and branding

Original branding. No Minecraft logos, copyrighted textures or proprietary artwork.
Disclaimer (verbatim) in the app and README (and on any future website):
"CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft."
Prepare: LICENSE, README, THIRD-PARTY-NOTICES, PRIVACY POLICY draft, CONTRIBUTING, security reporting instructions. Audit all dependencies and licenses before publishing.

# 15. Project structure

Modular, no monolith. Separate: user interface, application state, server management, file management, Java runtime management, Bedrock runtime management, networking, backup management, system monitoring, configuration, logging, update checking. Reusable components. Important architectural decisions documented in `DECISIONS.md`.

# 16. Automated testing

Critical functionality is tested: server installation, configuration validation, startup, shutdown, restart, process monitoring, backup creation and restoration, file operations (including traversal attacks), error handling, settings persistence, networking status.
Mocks only in isolated unit tests. End-to-end tests verify real behavior (real process, real files) in controlled environments. If a test cannot be run in the current environment, report it as NOT VERIFIED with the reason.
Never claim a test passed unless it was executed and passed.

# 17. Distribution

- Windows installer (NSIS via electron-builder) **[P0]**.
- GitHub Actions: tests, Windows build, checksums (SHA-256), release notes **[P0]**.
- macOS DMG and Linux AppImage **[P2]**; any draft workflow must be labeled untested.
- Do not publish unsigned or unverified builds as fully trusted releases. Label unsigned builds as unsigned. Document signing and, for later, macOS notarization.
- Any future website (tracked outside this repository) must link only to actually published release artifacts. No fake download links.
- If the environment cannot build a target system, do not claim its installer is ready.

# 18. Milestones

Work on one milestone at a time. After each one: run relevant tests, report completed functionality and known limitations, fix critical errors, stop and wait for owner approval. Detailed acceptance criteria are in `ROADMAP.md`.

1. Architecture, environment, project skeleton.
2. App shell, navigation, themes, settings, Partners empty state.
3. Java server creation and lifecycle.
4. Console, file management, configuration.
5. Backups and monitoring.
6. Security review and test hardening **[P0]**.
7. Windows installer and CI **[P0]**.
8. Bedrock on Windows **[P1]**.
9. Networking, Playit.gg, and update check **[P1]**.
10. Documentation and final release preparation.

# 19. Absolute development rules

The full list is in `BRIEF.md` section 5 and `AGENT_RULES.md`. In short: no fake functionality, no static mockups standing in for real behavior, no false platform-support claims, no fabricated test results, no hardcoded credentials, no silent deletion of user data, no unauthorized proprietary files, no non-functional essential buttons, no ignored errors, no security sacrificed for convenience.
If a feature cannot be completed, explain why and document what remains.

# 20. Final objective

A working, tested, maintainable first version: source code, functional Windows desktop app with Java server management, light/dark themes, console, backups, monitoring, automated tests, Windows installer, repository structure, documentation, release instructions. P1 items (Bedrock, networking, updates, Partners) follow once P0 is verified.

Build a real product, not a demonstration. Do not skip milestones and do not present unfinished functionality as complete.