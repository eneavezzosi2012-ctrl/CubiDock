# CubiDock — Project Brief

Source of truth for this project. The full original specification is kept in `docs/SPEC_FULL.md` for detail.
Precedence if documents conflict: `AGENT_RULES.md` > `BRIEF.md` > `ROADMAP.md` > `docs/SPEC_FULL.md`.
Any conflict you notice must be written to `STATUS.md` (section "Questions for owner"), not silently resolved.

## 1. What CubiDock is

A free, open-source desktop app that lets anyone create and manage Minecraft servers from their own computer.
Intended license: Apache-2.0, subject to dependency license audit.
It is an independent project. It must never imply affiliation with Mojang or Microsoft.

Required disclaimer (verbatim, shown in the app's About page and README, and on any future website):
"CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft."

## 2. Release scope (decided by the owner)

**P0 — first functional release**
- Windows 10/11 (x64)
- Minecraft Java Edition servers
- Multi-step creation wizard (edition, version, config, install, completion)
- Lifecycle: start, stop, restart, status monitoring, crash detection
- Console (real-time output, timestamps, command input, log export)
- Safe file manager and config editor (including server.properties)
- Local backups (create, list, restore, delete, integrity check)
- System and server monitoring (real data only)
- Settings with persistence, Light/Dark theme, i18n-ready structure
- About page with disclaimer, Dashboard with real data
- Security review and test hardening (P0)
- Windows installer and CI

Note: M2 includes a neutral empty "Partners" page in the sidebar solely for navigation completeness (no sponsors, links, or P1 partner logic).

**P1 — after P0 is verified**
- Bedrock Dedicated Server on Windows
- Playit.gg integration, or a transparent guided setup if no documented/permitted interface exists
- Application update check (with checksum verification)
- Partners page (empty/neutral state until real agreements exist)

All P1 milestones start only after P0 (including security review and Windows installer/CI) is built and verified.

**P2 — future**
- macOS and Linux builds, Bedrock on Ubuntu
- Other tunnel providers, automatic updates, translations
- Cloud backup (explicitly out of MVP)

P1/P2 items are *deferred, not removed*. Moving anything between levels requires an entry in `DECISIONS.md` and owner approval.

## 3. Decided technology stack

- Electron + TypeScript (strict mode)
- Renderer: React + Vite
- Unit tests: Vitest. End-to-end: Playwright (Electron)
- Packaging: electron-builder (NSIS installer for Windows)
- Server processes: Node `child_process`, with a dedicated process-management module

Reason: mature process and filesystem APIs, a large ecosystem, simplest toolchain to keep working across sessions.
Trade-off: larger installer size than Tauri.
You may challenge this stack **only** in the Milestone 1 plan, with a written justification. The owner decides. Do not change stack later without a `DECISIONS.md` entry and owner approval.

Security baseline for Electron: `contextIsolation: true`, `nodeIntegration: false`, `sandbox` enabled where possible, typed preload API, strict Content-Security-Policy, no remote content in privileged windows, every IPC input validated.

## 4. Architecture rules

Separate modules (no monolith): UI, app state, server management, file management, Java runtime management, Bedrock runtime management, networking/tunnel providers, backups, system monitoring, configuration, logging, update checking.
Networking uses a provider interface so providers can be added later.
User-facing strings live in resource files (English first) so translations can be added later.
Document important decisions in `DECISIONS.md` (short ADR format).

## 5. Non-negotiables

1. No fake functionality. No static mockups standing in for real behavior. No button without a real implementation: if a feature is not built yet, the page shows an honest "not available yet" state with no dummy controls.
2. A server is shown as running only if its process is verified running.
3. Unavailable data is shown as "unavailable", never as 0 and never invented.
4. No hardcoded credentials or secrets; logs never contain credentials.
5. Downloads come only from official or authorized sources, are verified (hash) before use, and are treated as untrusted. Never execute downloaded scripts.
6. Never redistribute Minecraft server files inside the CubiDock installer.
7. Never silently delete or overwrite user data. Destructive actions need explicit confirmation.
8. Never request administrator rights unless strictly necessary; never disable antivirus/firewall; never silently change router settings.
9. Never claim a test passed unless it was actually executed and passed.
10. Never claim support for a platform that was not built and tested on that platform.
11. Java EULA acceptance and Bedrock license acknowledgement require explicit user action.
12. Do not use Minecraft logos, textures or artwork. Original branding only.
13. No telemetry, no advertising, no fake sponsors, no affiliate links without a real agreement.

## 6. Out of scope for the MVP

Cloud backups, user accounts, telemetry, advertising, any hosted service, public website (tracked separately outside this repository).