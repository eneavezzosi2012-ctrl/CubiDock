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

## ADR-006: M2 app shell, routing, themes and i18n without new dependencies
- **Problem:** M2 needs working navigation across 8 pages, Light/Dark themes, English strings externalized in resource files, and no extra runtime dependencies.
- **Alternatives:** Add a router library (react-router), an i18n library (i18next), a schema library (zod), a CSS framework.
- **Choice:** Small hand-written hash router (`src/renderer/src/routes.ts`, `router.ts`) using `#/route` hashes so it works with `file://`; CSS variables on `html[data-theme="light"|"dark"]`; English strings in `src/renderer/src/i18n/en.json` with a typed `t(key, params)` helper (simple `{param}` interpolation, `'en'` fallback); no icon library, original inline CSS and text-only navigation.
- **Reasons:** Works offline under `file://` and strict CSP, no dependency/license expansion, easy to test. Hash navigation avoids server-side rewrites.
- **Trade-offs:** Hand-written router has fewer features than a library; only flat client-side routes are supported.

## ADR-007: M2 settings schema and settings store
- **Problem:** Settings must be schema-validated, written atomically, use safe defaults, and recover from corrupted files without silently deleting user data.
- **Choice:** Settings file `settings.json` in Electron `app.getPath('userData')` (on Linux `~/.config/CubiDock/settings.json`; on Windows `%APPDATA%\CubiDock\settings.json`). Schema v1 fields: `schemaVersion: 1`, `theme` (`light` default | `dark`), `defaultServerDirectory` (default `Documents/CubiDock/servers`), `downloadDirectory` (default `Downloads/CubiDock`), `ram: { minRamMb: 512, maxRamMb: 2048 }` (integers 256–65536, min <= max), `notifications: true` (boolean), `logRetentionDays: 14` (integer 1–365), `language: 'en'`. Hand-written strict validators in `src/shared/settings.ts` (unknown keys rejected, POSIX/Windows absolute-path rule, no NUL/control characters). Store in `src/modules/configuration/settings-store.ts`: serialized write queue; atomic write via same-directory temp file (`wx`), `fsync`, then `rename`; on invalid JSON/schema the original is first copied to a unique `settings.corrupt-<timestamp>.json` (using `COPYFILE_EXCL`; `-1`, `-2`, ... suffix on collision) and removed only after the backup succeeds, then safe defaults are loaded with a recovery notice. Directories are validated only; they are not created in M2.
- **Reasons:** No new dependencies, deterministic tests with real temporary directories, no silent data loss.
- **Trade-offs:** Settings are stored in one JSON file; concurrent external edits are not merged (app is the only writer). Windows path rules are unit-tested as pure logic, but real Windows behavior is NOT VERIFIED until M7.

## ADR-008: M2 typed IPC, preload bridge and navigation restriction
- **Problem:** The renderer is untrusted and must use a narrow typed API; production builds must not navigate to arbitrary `file://` URLs.
- **Choice:** Channels in `src/shared/ipc.ts`: `settings:get`, `settings:update`, `dialog:select-directory`. `src/main/ipc.ts` injects dependencies (no runtime electron import), checks the sender (`event.sender` equals the main window webContents and `senderFrame.url` passes the navigation allowlist), validates all payloads in main, and returns safe result unions (`ok`/error code) without raw stack traces or paths. Preload (`src/preload/index.ts`) exposes only `window.cubidock = { settings: { get, update }, dialog: { selectDirectory } }` through `contextBridge`; sandboxed preload cannot require local shared modules, so channel strings are inline and shared imports are type-only. Navigation predicate in `src/main/navigation.ts`: production allows only the exact bundled `renderer/index.html` `file://` URL (same path, empty host, hash allowed); other `file://` paths and other schemes are rejected; dev allows only the Vite dev server origin.
- **Reasons:** Defense in depth: narrow bridge, sender check, strict validation, restrictive navigation, strict CSP unchanged.
- **Trade-offs:** Channel name drift is prevented by a contract unit test plus E2E tests; full audit deferred to M6.
- **Implementation notes (M2):** Settings auto-save controls (theme, notifications, language) update the UI optimistically and revert on save failure; path/numeric fields save on blur or Enter with inline validation errors. Unknown hash routes fall back to Dashboard. Navigation blocking is E2E-tested through main-process `webContents` state and direct DOM checks because Playwright locators wait for a cancelled navigation to finish.

## ADR-009: Installed skill `playwright-best-practices` (dev-only guidance)
- **Problem:** M2 adds substantial real Playwright Electron tests (routing, persistence across restarts, corrupted files, IPC validation, navigation blocking).
- **Choice:** Owner installed the skill locally in `.agents/skills/playwright-best-practices` (no global install, no `-y`). Source: `currents-dev/playwright-best-practices-skill`, pinned commit `0b75b5835a87de1fdd202ba965f3bc5a27738fdf`, SKILL.md v1.2, MIT license (Currents Software Inc., 2026). Inspected: 59 files, all Markdown (SKILL.md + reference docs), no scripts or binaries. Committed `.agents/skills/playwright-best-practices/` and `skills-lock.json` (pins source commit and computed hash) on the milestone branch. Recorded as dev-only test guidance; not bundled in the app and not a runtime dependency.
- **Reasons:** High-popularity, audited Playwright guidance (51.1K installs, skills.sh audits Gen Agent Trust Hub/Socket/Snyk all Pass) with Electron, security and i18n testing references; no executable code.
- **Trade-offs:** Reference docs add repository size; ESLint ignores Markdown, and Vite only builds `src/renderer`, so the skill is never included in `dist/`.
