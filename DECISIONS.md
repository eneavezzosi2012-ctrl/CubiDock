# CubiDock — Architectural & Tooling Decisions (ADRs)

## ADR-000: Roadmap scope ordering and repository scope clarifications
- **Problem:** The initial spec listed P1 milestones (Bedrock, Playit.gg) before P0 security review and Windows installer/CI, and referenced a website and pending roadmap edits.
- **Choice:** Reorder M6–M9 so P0 security review (M6) and Windows installer/CI (M7) complete and verify P0 before P1 milestones (M8 Bedrock, M9 Networking/Playit.gg & Update check). Keep the website outside this repository.
- **Reasons:** Satisfies `BRIEF.md` ("P1 — after P0 is verified") and avoids deferring security/packaging until late in the project.
- **Trade-offs:** M8–M9 require a short incremental P1 security/license update after M6.
## ADR-001: Keep the BRIEF §3 technology stack
- **Problem:** M1 allows a one-time challenge of the decided stack (Electron + TypeScript, React + Vite, Vitest, Playwright Electron, electron-builder).
- **Alternatives:** Keep the stack; switch to Tauri; switch test runner/packager.
- **Choice:** Keep the decided stack unchanged.
- **Reasons:** Mature Node `child_process` and filesystem APIs fit server process management; Playwright has direct Electron support for real window tests; electron-builder provides the required NSIS installer in M7; one language across main, preload, renderer and tests.
- **Trade-offs:** Larger installer than Tauri. Tauri would need Rust (not installed) and gives no M1 benefit.
- **Migration notes:** Any later stack change needs owner approval and an ADR entry.

## ADR-002: Project-local Node 24.24.0 toolchain
- **Problem:** System Node is v18.19.1 (EOL) and below the required engines of Electron 45, Vite 8 and ESLint 10.
- **Alternatives:** Upgrade system Node (system-wide change); use nvm/fnm installer scripts; pin old tool versions; project-local verified archive.
- **Choice:** Download official `node-v24.24.0-linux-x64.tar.xz` and `SHASUMS256.txt` from nodejs.org, verify SHA-256 (`e18f625c...6dde17`), extract to gitignored `.tooling/node-v24.24.0-linux-x64`, symlink `.tooling/node`, and prepend `.tooling/node/bin` to PATH.
- **Reasons:** No system-wide change, no downloaded install scripts, reproducible and removable, meets all package engines.
- **Trade-offs:** Commands must use the documented PATH prefix; `.tooling/` is machine-local and not committed.
- **Migration notes:** On a new machine or Node update, repeat the download, checksum verification and extraction, then update this ADR, `STATUS.md` and `docs/ENVIRONMENT.md`.

## ADR-003: M1 toolchain, build flow and Electron security baseline
- **Problem:** Need working install/dev/lint/typecheck/test/build scripts and a minimal secure Electron window without feature code.
- **Choice:** Strict TypeScript with separate configs (`tsconfig.node.json` for main/preload/shared, `tsconfig.web.json` for renderer, `tsconfig.test.json` for tests); main/preload compiled by `tsc` to CommonJS in `dist/`; preload has no external imports (standalone CJS for `sandbox: true`); renderer built by Vite to `dist/renderer` with relative asset base; minimal dev launcher (`scripts/dev.mjs`) starts Vite on 127.0.0.1:5173 and Electron; `npm run build` outputs `dist/` bundles only (installer is M7); install = `npm ci`.
- **Security baseline:** `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`; strict CSP in built page (`default-src 'none'; script-src 'self'; ...`); relaxed CSP only for Vite dev server; local content only; no IPC or feature UI in M1.
- **Trade-offs:** Two-step build (tsc + Vite) and a small custom dev launcher instead of extra tooling packages. No HMR yet for main/preload; dev rebuilds main/preload at start.

## ADR-004: M1 direct dependencies, versions and licenses
Recorded 2026-12-16 from installed `node_modules` package metadata. Full dependency/license audit is M6.
- Dependencies: `react@19.3.1` MIT, `react-dom@19.3.1` MIT.
- Dev dependencies: `@eslint/js@10.0.1` MIT; `@playwright/test@1.66.0` Apache-2.0; `@types/node@26.6.12` MIT; `@types/react@19.3.4` MIT; `@types/react-dom@19.3.0` MIT; `@vitejs/plugin-react@6.3.1` MIT; `electron@45.7.0` MIT; `eslint@10.17.0` MIT; `typescript@5.9.3` Apache-2.0; `typescript-eslint@8.76.0` MIT; `vite@8.4.4` MIT; `vitest@5.1.2` MIT.
- `electron-builder` is not installed in M1 (used in M7).

## ADR-005: M1 test strategy and verification boundary
- **Problem:** M1 needs proof that the minimal Electron window opens and closes, using real execution rather than mocks, on a Linux development machine.
- **Choice:** Unit test with Vitest on pure app-info constants (version matches `package.json`, disclaimer exact). Real E2E smoke test with Playwright `_electron.launch` on the built app under Xvfb, with `chromiumSandbox: true`; it asserts the window title, heading, skeleton text, exact disclaimer, absence of `window.require`/`window.process`/`window.cubidock`, and clean window close. `npm run test:e2e` builds first, then runs Playwright.
- **Trade-offs:** E2E runs on Linux Xvfb only. Windows-specific behavior and packaging stay NOT VERIFIED until real Windows (M7). Physical-display visual check is not automated.
