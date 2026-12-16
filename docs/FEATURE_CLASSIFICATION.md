# CubiDock — Feature Classification Confirmed (M1)

Date: 2026-12-16. Confirmed against `BRIEF.md` §2 (precedence: `AGENT_RULES.md` > `BRIEF.md` > `ROADMAP.md` > `docs/SPEC_FULL.md`). No new scope conflicts found. `DECISIONS.md` ADR-000 records the confirmed milestone ordering.

## P0 — first functional release
- Windows 10/11 (x64)
- Minecraft Java Edition servers
- Multi-step creation wizard (edition, version, configuration, installation, completion)
- Server lifecycle: start, stop, restart, status monitoring, crash detection
- Console: real-time output, timestamps, command input, log export
- Safe file manager and configuration editor (including `server.properties`)
- Local backups: create, list, restore, delete, integrity check
- System and server monitoring (real data only; unavailable data shown as unavailable)
- Settings with persistence, Light/Dark theme, i18n-ready structure
- About page with required disclaimer; Dashboard with real data
- Security review and test hardening (P0)
- Windows installer and CI (NSIS installer, unsigned clearly labeled)

## P0 navigation completeness (in M2 only)
- Neutral, empty "Partners" page in the sidebar only. No sponsors, links, partner logic or fake content. The actual Partners feature remains P1.

## P1 — after P0 is verified
- Bedrock Dedicated Server on Windows
- Playit.gg integration, or a transparent guided setup if no documented/permitted interface exists
- Application update check (with checksum verification)
- Partners page feature (empty/neutral until real agreements exist)
- Automatic Java runtime download (per `ROADMAP.md` M3 and `docs/SPEC_FULL.md` §4; manual detection and guided instructions remain P0)

## P2 — future
- macOS and Linux builds; Bedrock on Ubuntu
- Other tunnel providers
- Automatic application updates
- Translations

## Out of scope for the MVP
- Cloud backups, user accounts, telemetry, advertising, any hosted service
- Public website (tracked separately outside this repository)

## Precedence notes
- `ROADMAP.md` moves console/files/config (M4) and backups/monitoring (M5) before Bedrock, and places security review (M6) and Windows installer/CI (M7) before P1 (M8–M9). This matches `BRIEF.md` §2 and is confirmed in `DECISIONS.md` ADR-000.
- Every feature above must follow `BRIEF.md` §5 non-negotiables: no fake functionality, real data only, verified downloads, explicit EULA acceptance, no bundled Minecraft server files.
