# CubiDock — Architectural & Tooling Decisions (ADRs)

## ADR-000: Roadmap scope ordering and repository scope clarifications
- **Problem:** The initial spec listed P1 milestones (Bedrock, Playit.gg) before P0 security review and Windows installer/CI, and referenced a website and pending roadmap edits.
- **Choice:** Reorder M6–M9 so P0 security review (M6) and Windows installer/CI (M7) complete and verify P0 before P1 milestones (M8 Bedrock, M9 Networking/Playit.gg & Update check). Keep the website outside this repository.
- **Reasons:** Satisfies `BRIEF.md` ("P1 — after P0 is verified") and avoids deferring security/packaging until late in the project.
- **Trade-offs:** M8–M9 require a short incremental P1 security/license update after M6.