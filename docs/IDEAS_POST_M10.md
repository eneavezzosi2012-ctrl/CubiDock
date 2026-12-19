# CubiDock - Post-M10 Ideas Backlog (Non-Binding)

> **STATUS: Non-binding brainstorm ONLY (Post-M10).**
> Not part of P0, P1, or P2 roadmap milestones M1-M10.
> **Agents MUST NOT implement anything in this file** until M10 is closed and the owner explicitly opens a post-M10 phase.
> Precedence stays: AGENT_RULES.md > BRIEF.md > ROADMAP.md > docs/SPEC_FULL.md. Moving any item into the product later requires an owner-approved ADR in DECISIONS.md.

Recorded: 2026-12-19 (after m4-done).

## Product & Feature Ideas (Post-M10)

1. **Drastic UI / Visual Redesign (first priority right after M10)**
   - Build a modern, original CubiDock design system (refined layout, visual hierarchy, custom vector icons, richer console/monitoring presentation, extra themes). Must remain original branding (never use Mojang/Microsoft logos, artwork, or textures).
2. **Friend Web Panel with Owner-Defined Permissions**
   - Optional, off-by-default local/tunneled web dashboard so trusted friends can inspect or manage parts of a server using role-based access (Viewer, Moderator, Co-Admin) with strong auth, rate limiting, and audit logs.
3. **Minecraft Server Wrapped**
   - 100% local, privacy-safe end-of-season or end-of-year summary generated from world/stats/*.json, world/advancements/*.json, server logs, and local monitoring history (total uptime, peak players, top playtime, blocks mined, deaths, distance traveled), exportable as a local shareable card.
4. **Guided Mod & Plugin Loader Support**
   - Support Paper, Purpur, Fabric, Forge, and NeoForge from verified official APIs with checksum verification and guided mods/plugins folder management.
5. **Scheduler & Smart Power Saving**
   - Automated scheduled backups with retention rotation, scheduled restarts with in-game countdown warnings, auto-stop when zero players are online for N minutes, and optional system tray integration.
6. **Visual Player Manager & Crash Doctor**
   - Visual editor for whitelist.json, ops.json, banned-players.json, and banned-ips.json, plus a local Crash Doctor that explains common crash-reports and console errors in plain language.
7. **Import Existing Servers & Reusable Templates**
   - Attach existing pre-made server directories to CubiDock and save server configurations as reusable templates.
8. **Season Archiving**
   - Close a multiplayer season into a read-only archive with its final backup and generated Minecraft Server Wrapped.

## Sustainability & Monetization Brainstorm (Future Evaluation)

Any adoption later must be explicitly reconciled with BRIEF.md and Apache-2.0 licensing by the owner (no ad banners, no pop-ups, no sponsored/bundled installers, no hidden telemetry, no paywalling core local features):

1. **Free on GitHub + Paid Convenience Release on Microsoft Store**: keep open-source builds free on GitHub while offering a small one-time paid Microsoft Store package for automatic Store updates and Store signing.
2. **Transparent Real Partners (Post-user-growth)**: real, explicitly disclosed partnerships/affiliations in the Partners page (e.g., 24/7 VPS/Minecraft hosting providers plus a world-export helper) only when real agreements exist.
3. **Optional Post-MVP Hosted / Cosmetic Extras**: keep 100% of local features free forever; consider small optional subscriptions only for features with ongoing infrastructure cost (encrypted cloud backups, hosted friend web-panel relay) or optional cosmetic supporter packs after the UI redesign.
