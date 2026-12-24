# Contributing to CubiDock

Thank you for your interest. CubiDock is an independent open-source project. Read this file before you start.

## Ground rules

- Follow `AGENTS.md` and `AGENT_RULES.md`. They apply to human contributors and AI agents.
- Work on one milestone at a time. Do not add features outside the current milestone or make `P2` items early.
- Never include secrets, certificates, tokens or personal data in code, logs, commits or screenshots.
- Do not install dependencies or skills without owner approval. Record approved decisions in `DECISIONS.md`.
- Report security problems privately. See [SECURITY.md](SECURITY.md).

## Development setup

Requirements:

- Node.js **22.12 or newer** (CI and development use Node `24.24.0`).
- A compatible Java runtime for real-server tests.
- Linux tests run under Xvfb (`xvfb-run`). Windows is the P0 release target.

Install and run:

```bash
npm ci
npm run dev
```

Checks (all scripts exist in `package.json`):

```bash
npm run lint
npm run typecheck
npm test                  # Vitest unit tests
npm run test:integration  # Vitest integration tests (real files/processes/network where applicable)
npm run build
npm run test:e2e          # Playwright Electron E2E (build first; use xvfb-run on headless Linux)
node scripts/verify-package.mjs --source
node scripts/package-windows.mjs --check
```

## Workflow

1. Branch from `main`: `milestone/m<N>-<slug>` (never commit milestone work directly to `main`).
2. Plan first for a milestone. Get owner approval before you start it.
3. Make small, meaningful commits. Update `STATUS.md` after each plan step.
4. Use the status labels from `AGENT_RULES.md` §3 in reports: `NOT IMPLEMENTED`, `PARTIAL`, `IMPLEMENTED, NOT VERIFIED`, `IMPLEMENTED AND VERIFIED`.
5. Run the checks that cover your change and report exact commands and results.
6. For a milestone, stop for owner verification and independent review before merge and tag.

## Code style and architecture

- Electron + TypeScript (strict mode), React + Vite renderer, Vitest and Playwright tests.
- Keep modules separate (see `docs/ARCHITECTURE.md`). Do not turn the app into a monolith.
- All network access and file/process work stays in the Electron main process. The renderer has no Node access and no network access.
- Validate every IPC input in main. Never pass arbitrary URLs or absolute paths from the renderer for file operations.
- User-facing strings live in `src/renderer/src/i18n/en.json`, so translations can be added later.
- User-visible behavior must be real. If something is not built, show an honest state and no dummy controls. Unavailable data is shown as `Unavailable`, never as `0`.
- Follow the non-negotiables in `BRIEF.md` §5. Never adapt a requirement silently; record conflicts in `STATUS.md` under "Questions for owner".

## Documentation

Update docs with code changes: `docs/ARCHITECTURE.md`, `COMPATIBILITY.md`, `RISKS.md`, `THIRD-PARTY-NOTICES` when dependencies change, and `STATUS.md`. Keep unexecuted checks labeled `NOT VERIFIED`. Never claim "production-ready" while `AGENT_RULES.md` §9 conditions are not met.

## Third-party material

- Never bundle Minecraft server files, Minecraft assets, logos, textures or third-party binaries.
- Downloads must come from official or authorized sources, be hash-verified, and be treated as untrusted. Never run downloaded scripts.
- New dependencies need owner approval, a license check and an entry in `DECISIONS.md` and `THIRD-PARTY-NOTICES`.

## License

By contributing you agree that your contributions are licensed under the Apache License 2.0 (see [LICENSE](LICENSE)). No separate contributor license agreement or sign-off is required.
