# CubiDock — Architecture Summary (M2)

Date: 2026-12-16. M2 implements the app shell, navigation, themes, settings and typed validated IPC. Feature pages (Dashboard, My Servers, Create Server, Backups, Networking) are honest "not available yet" placeholders; no server features exist yet.

## Stack
- Electron 45.7.0 + TypeScript 5.9.3 (strict mode)
- Renderer: React 19 + Vite 8
- Unit tests: Vitest 5
- End-to-end tests: Playwright 1.66 Electron driver
- Packaging: electron-builder NSIS installer planned for M7 (not installed yet)
- No new runtime dependencies in M2 (no router, schema, i18n or icon library)

## Source layout
- `src/main/`: Electron main process. `index.ts` applies the app name, loads settings before creating the main window (window background matches the saved theme), registers IPC handlers and tightens navigation. `navigation.ts` contains the pure navigation allowlist predicate. `ipc.ts` registers the typed IPC handlers with injectable dependencies for unit tests.
- `src/preload/`: standalone CommonJS preload exposing only `window.cubidock = { settings: { get, update }, dialog: { selectDirectory } }` through `contextBridge`. Channel names are inline and shared imports are type-only, so the sandboxed preload has no local `require()` calls.
- `src/renderer/`: React + Vite UI. `routes.ts` / `router.ts` implement a small hash router (`#/dashboard`, `#/servers`, `#/create-server`, `#/backups`, `#/networking`, `#/settings`, `#/partners`, `#/about`), unknown hashes fall back to Dashboard. `components/Sidebar.tsx` renders the 8 navigation links in order. `pages/` contains the placeholder pages, the neutral Partners empty state, About (version and exact disclaimer) and Settings. `theme.ts` sets `html[data-theme]`; `i18n/en.json` + `i18n/index.ts` provide English strings via a typed `t(key, params)` helper. `styles.css` defines the Light/Dark CSS variables and layout.
- `src/shared/`: `app-info.ts` (name, version, disclaimer), `settings.ts` (schema v1 types, defaults, strict validators for full settings and patches), `ipc.ts` (channel names, `CubiDockApi` and result types).
- `src/modules/configuration/settings-store.ts`: serialized, atomic settings store. Other `src/modules/*` folders remain placeholders.
- `tests/unit/`: Vitest tests for schema, store, navigation, IPC handlers, preload contract, i18n and app-info.
- `tests/e2e/`: real Electron tests under Xvfb: `app-shell.spec.ts` (routing, placeholders, About/Partners, security baseline), `settings-persistence.spec.ts` (themes, validation, auto-save, restart persistence, corrupt-file recovery), `ipc-security.spec.ts` (invalid IPC payloads, navigation blocking, denied new windows).
- `scripts/dev.mjs`: dev launcher that builds main/preload with `tsc`, starts Vite on `127.0.0.1:5173`, and spawns Electron with `VITE_DEV_SERVER_URL`.
- `.agents/skills/playwright-best-practices/` + `skills-lock.json`: owner-approved dev-only testing guidance, not bundled into the app.
- `docs/`: environment record and this architecture summary. Project memory files are `STATUS.md`, `DECISIONS.md`, `RISKS.md`, `COMPATIBILITY.md`.

## Settings flow
- Settings live in `settings.json` under Electron `app.getPath('userData')` (`~/.config/CubiDock/settings.json` on Linux, `%APPDATA%\CubiDock\settings.json` on Windows).
- Schema v1: `schemaVersion: 1`, `theme` (`light` default | `dark`), `defaultServerDirectory` (`Documents/CubiDock/servers`), `downloadDirectory` (`Downloads/CubiDock`), `ram: { minRamMb: 512, maxRamMb: 2048 }` (integers 256–65536, min <= max), `notifications: true`, `logRetentionDays: 14` (integer 1–365), `language: 'en'`. Paths are validated as absolute paths for the platform only; directories are not created in M2.
- Store writes are serialized and atomic: same-directory temp file (`wx`), `fsync`, then `rename`. On unreadable, invalid JSON or schema-invalid files, the original is preserved as a unique `settings.corrupt-<timestamp>.json` before safe defaults are loaded; the UI shows a recovery notice with the backup path.
- Startup awaits `settings.get()` in the renderer bootstrap before the first render and applies the saved theme; the main window background is set from the saved theme before load.
- Settings UI auto-saves immediately when theme, notifications or language change (optimistic UI, reverted on save failure). Path and numeric fields validate and save on commit (blur or Enter), show inline errors and never persist invalid values. `Browse…` buttons call `dialog.selectDirectory` and save the selected directory.

## IPC and security baseline
- `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, `webSecurity: true`.
- Strict production CSP: `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`.
- Dev CSP is relaxed only for Vite's local dev server on `127.0.0.1:5173`; built pages always get the strict CSP.
- New windows are denied. `will-navigate` allows only the exact bundled renderer `file://` URL (same normalized path, empty host/user/password/search, hash allowed); other `file://` paths and schemes are blocked. In dev, only the Vite dev server origin is allowed.
- IPC channels: `settings:get`, `settings:update`, `dialog:select-directory`. `src/main/ipc.ts` verifies the sender is the main window's webContents and that its frame URL passes the navigation allowlist, validates all payloads in main, and returns safe `ok`/error unions without raw stack traces or paths. The preload source and built output are contract-tested to stay free of local `require()` calls besides `electron`.
- Only local content is loaded. No remote content, telemetry or network access exists in M2.

## Build and run flow
- `npm ci`: installs pinned dependencies from `package-lock.json` (use the project-local Node 24.24.0 PATH prefix).
- `npm run dev`: builds main/preload, starts Vite dev server, opens Electron window.
- `npm run build`: `tsc -p tsconfig.node.json` emits `dist/main`, `dist/preload`, `dist/shared`, `dist/modules` (CommonJS); `vite build` emits `dist/renderer` with relative asset paths. No installer in M2 (M7).
- `npm run typecheck`: strict checks for node, web and test/config TypeScript configs.
- `npm run lint`: ESLint 10 flat config with typescript-eslint recommended.
- `npm test`: Vitest unit tests.
- `npm run test:e2e`: runs build then Playwright Electron tests (use `xvfb-run -a` on this headless Linux environment).

## Known limitations
- Dashboard, My Servers, Create Server, Backups and Networking are honest placeholders; Partners shows only a neutral empty state.
- Settings contain only English (`en`); the i18n structure is ready for more locales but no other locale exists.
- Directory settings are validated only; directories are not created in M2.
- Native folder picker clicks are not automated: the IPC handler and input validation are unit-tested and E2E-tested for invalid purposes, but real dialog interaction needs a manual owner check.
- Playwright's locator cannot be used right after a cancelled navigation attempt (it waits for the cancelled navigation); E2E verifies navigation blocking via main-process `webContents` state and direct renderer DOM checks.
- Linux/Xvfb test results do not verify Windows behavior or packaging; Windows is NOT VERIFIED.
- `npm run dev` rebuilds main/preload at start only (no main/preload watch/HMR).
- Electron binary download happens lazily on first `require('electron')`, not during `npm ci`.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7).

## Open questions
- None blocking M2. Future product decisions follow the "Questions for owner" process in `STATUS.md`.
