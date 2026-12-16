# CubiDock — Architecture Summary (M1)

Date: 2026-12-16. M1 contains the project skeleton only. No feature code exists yet.

## Stack
- Electron 45.7.0 + TypeScript 5.9.3 (strict mode)
- Renderer: React 19 + Vite 8
- Unit tests: Vitest 5
- End-to-end tests: Playwright 1.66 Electron driver
- Packaging: electron-builder NSIS installer planned for M7 (not installed in M1)

## Source layout
- `src/main/`: Electron main process entry (`index.ts`). Creates the minimal `BrowserWindow`, enforces the secure baseline, loads the built renderer or the Vite dev server.
- `src/preload/`: minimal placeholder preload. Compiled to standalone CommonJS with no external `require()` calls so it works with `sandbox: true`. Typed IPC API starts in M2.
- `src/renderer/`: React + Vite UI. `index.html` receives the CSP meta tag from `vite.config.mts`; M1 shows only an honest skeleton page with no controls.
- `src/shared/`: code shared by main and renderer; M1 has only `app-info.ts` constants (name, version, disclaimer, M1 status text).
- `src/modules/`: 12 placeholder folders matching the module list in `BRIEF.md` §4: `ui`, `app-state`, `server-management`, `file-management`, `java-runtime`, `bedrock-runtime`, `networking`, `backups`, `system-monitoring`, `configuration`, `logging`, `update-checking`. They contain `.gitkeep` only.
- `tests/unit/`: Vitest unit tests.
- `tests/e2e/`: Playwright Electron smoke tests.
- `scripts/dev.mjs`: dev launcher that builds main/preload with `tsc`, starts Vite on `127.0.0.1:5173`, and spawns Electron with `VITE_DEV_SERVER_URL`.
- `docs/`: environment record and this architecture summary. Project memory files are `STATUS.md`, `DECISIONS.md`, `RISKS.md`, `COMPATIBILITY.md`.

## Build and run flow
- `npm ci`: installs pinned dependencies from `package-lock.json` (use the project-local Node 24.24.0 PATH prefix).
- `npm run dev`: builds main/preload, starts Vite dev server, opens Electron window.
- `npm run build`: `tsc -p tsconfig.node.json` emits `dist/main`, `dist/preload`, `dist/shared` (CommonJS); `vite build` emits `dist/renderer` with relative asset paths. No installer in M1 (M7).
- `npm run typecheck`: strict checks for node, web and test/config TypeScript configs.
- `npm run lint`: ESLint 10 flat config with typescript-eslint recommended.
- `npm test`: Vitest unit tests.
- `npm run test:e2e`: runs build then Playwright Electron smoke test (use `xvfb-run -a` on this headless Linux environment).

## Electron security baseline (M1)
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- Strict production CSP: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`.
- Dev CSP is relaxed only for Vite's local dev server on `127.0.0.1:5173`; built pages always get the strict CSP.
- New windows are denied; navigation is limited to the local file URL (or the configured dev server URL in dev).
- Only local content is loaded in M1. Typed, validated IPC is M2.

## Known limitations
- Minimal skeleton window only; no sidebar, pages, settings, themes, i18n, IPC or server features.
- Linux/Xvfb test results do not verify Windows behavior or packaging; Windows is NOT VERIFIED.
- `npm run dev` rebuilds main/preload at start only (no main/preload watch/HMR).
- Electron binary download happens lazily on first `require('electron')`, not during `npm ci`.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7).

## Open questions
- None blocking M1. Future product decisions follow the "Questions for owner" process in `STATUS.md`.
