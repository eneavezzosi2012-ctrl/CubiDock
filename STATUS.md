# CubiDock — Project Status

- **Current milestone:** M3 — Java server creation and lifecycle (P0). **IN PROGRESS** on branch `milestone/m3-java-lifecycle`.
- **Current step:** Step 13 of 14 complete.
- **Next step:** Step 14 — Full verification and final report.
- **M2:** CLOSED on `main` (tag `m2-done`, owner verified + independent review passed).
- **M1:** CLOSED on `main` (tag `m1-done`, independent review passed). M1 report is in git history.

## Node PATH prefix (use for all verification commands)
```bash
export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"
```

## M3 progress (approved plan, 14 steps)
- [x] Step 1: Branch `milestone/m3-java-lifecycle` from `main`; carried review fixes applied (IPC handlers registered before `openMainWindow()`, `will-redirect` blocked); verified Mojang endpoint/hash fields, Java requirement, EULA and Java links recorded in `COMPATIBILITY.md` (2026-12-18); ADR-010..014 added; E2E redirect-listener check added.
- [x] Step 2: Shared server model, validators, properties builder, Java version logic (`src/shared/java.ts`, `src/shared/servers.ts`, `src/shared/server-registry.ts`; 3 new unit files, 28/28 passed; lint/typecheck passed).
- [x] Step 3: Mojang metadata client (`src/modules/server-management/mojang-metadata.ts`, `hash.ts`; unit 9/9 passed; real-network integration 1/1 passed; `test:integration` script added).
- [x] Step 4: Java runtime detection (`src/modules/java-runtime/detection.ts`; unit 8/8 passed; real-host integration 2/2 passed: detects OpenJDK 25, validates real Java and rejects Node).
- [x] Step 5: Download module (`src/modules/server-management/download.ts`; integration 6/6 passed with local HTTP server: progress, SHA-1, size, truncated retry, no overwrite, cancel cleanup).
- [x] Step 6: Server registry store (`src/modules/server-management/server-store.ts`; unit 9/9 passed: persistence, corrupt recovery, duplicates, atomic failure, serialized adds).
- [x] Step 7: Installer orchestrator (`src/modules/server-management/install.ts`; integration 8/8 passed: EULA gate, files, properties, RAM cap, non-empty dir refusal, Java checks, cleanup, duplicates).
- [x] Step 8: Process lifecycle manager (`src/modules/server-management/lifecycle.ts`; unit 8/8 passed; real Java fixture integration 5/5 passed: graceful stop via stdin, crash detection, timeout tree kill, restart, spawn failure, shutdownAll).
- [x] Step 9: IPC and preload for M3 (`src/shared/{minecraft,server-runtime,ipc}.ts`, `src/main/{ipc,external-links,index}.ts`, `src/preload/index.ts`; unit 27/27 passed for ipc/preload/external-links; E2E 8/8 passed; quit guard stops servers before exit).
- [x] Step 10: Create Server wizard UI (`src/renderer/src/pages/CreateServerPage.tsx`, i18n, styles; E2E wizard 1/1 passed: edition/Bedrock disabled, real version list + latest badge, config validation, Java detection/compatibility, EULA gate, back navigation; unit 132/132; E2E 9/9).
- [x] Step 11: My Servers page and Dashboard real data (`useServers.ts`, `ServersPage.tsx`, `DashboardPage.tsx`; E2E servers-dashboard 2/2 passed: real process start/restart/stop/crash, live counts, pid checks, corrupted registry recovery; app-shell updated; unit 132/132; E2E 11/11).
- [x] Step 12: Real end-to-end test with official server (`tests/e2e/real-java-server.spec.ts`): passed in 57.0s — wizard installed Minecraft Java 26.4.1 (~64 MB) from the official manifest with SHA-1 verification, wrote files, started the real server, waited for stable port-ready state, stopped gracefully via stdin, verified pid exit and zero leftover Java processes, and verified quit while running stops the server. Initial run hit a transient locator wait on the completion link; rerun passed with diagnostics removed.
- [x] Step 13: Documentation updated: `docs/ARCHITECTURE.md` (M3 modules, storage, lifecycle, IPC/security, limits), `COMPATIBILITY.md` (M3 runtime test matrix: real 26.4.1 + OpenJDK 25 verified on Linux; Windows NOT VERIFIED), `RISKS.md` (R-010 updated, R-012..R-015 added), `DECISIONS.md` (M3 implementation notes).
- [ ] Step 14: Full verification and M3 report.

## Owner answers applied (M3)
- Q1: `userData/servers.json` schema v1 atomic with corrupt recovery; each server in its own directory; names unique case-insensitive; default dir `<defaultServerDirectory>/<safe-name>`.
- Q2: Only `type: "release"` versions, all releases, latest stable highlighted.
- Q3: Auto-select runtime matching `requiredMajor`; `< required` incompatible (block + guided links); `> required` allowed with warning; manual Browse… for `java` executable validated by running `<chosen> -version`; store `javaExecutablePath` per server.
- Q4: One "Max RAM (MB)" field (pre-filled from `settings.ram.maxRamMb`; `-Xms` from `settings.ram.minRamMb` capped at server max); validated 256–65536.
- Q5: On quit, gracefully stop all running/starting servers before exit; guard recursive quit events.
- Q6: Stop timeout 30 s default, configurable/injectable for tests.
- Q7: Refuse existing non-empty target directory; allow any valid absolute path.
- Q8: Cleanly restartable download (delete `.part` on error/mismatch/cancel).
- Q9: Extra `server.properties` fields: `motd`, `online-mode`, `pvp`, `view-distance`, `white-list`.
- Extra constraints: external links via `shell.openExternal` only after strict HTTPS allowlist in main; `servers:install` rejects unless `eulaAccepted === true`; real E2E waits for stable/ready server state and checks zero leftover Java processes; Windows paths and `taskkill` marked NOT VERIFIED.

## M2 progress
- [x] Step 1: Branch `milestone/m2-app-shell` from `main`; skill `.agents/skills/playwright-best-practices/` + `skills-lock.json` committed; ADR-006..009 in `DECISIONS.md`; `STATUS.md` updated.
- [x] Step 2: Settings schema (`src/shared/settings.ts`, `tests/unit/settings-schema.test.ts`): 17/17 passed; typecheck passed.
- [x] Step 3: Settings store (`src/modules/configuration/settings-store.ts`, `tests/unit/settings-store.test.ts`, `tsconfig.node.json` modules include): 10/10 passed; typecheck passed.
- [x] Step 4: Navigation restriction (`src/main/navigation.ts`, `tests/unit/navigation.test.ts`): 8/8 passed; typecheck passed.
- [x] Step 5: Typed IPC + main handlers (`src/shared/ipc.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `tests/unit/ipc.test.ts`): 12/12 passed; typecheck passed.
- [x] Step 6: Preload bridge (`src/preload/index.ts`, `tests/unit/preload-contract.test.ts`): 3/3 passed; build OK; `dist/preload/index.js` only `require("electron")`.
- [x] Step 7: i18n structure (`src/renderer/src/i18n/en.json`, `i18n/index.ts`, `tests/unit/i18n.test.ts`): 5/5 passed; typecheck passed.
- [x] Step 8: Shell, hash router, sidebar, placeholder pages, About, Partners; replaced M1 smoke test with `tests/e2e/app-shell.spec.ts`: 1/1 passed.
- [x] Step 9: Themes + Settings UI (auto-save on change with optimistic update/revert; validate/save on blur/Enter; Browse… via typed IPC).
- [x] Step 10: E2E persistence/security tests (`settings-persistence.spec.ts` 4/4, `ipc-security.spec.ts` 3/3, `app-shell.spec.ts` 1/1 = 8/8 passed); `app-info` unit test updated (3/3).
- [x] Step 11: Docs updated (`docs/ARCHITECTURE.md`, `DECISIONS.md`, `COMPATIBILITY.md`, `RISKS.md`).
- [x] Step 12: Full verification + final M2 report (below); stopped for owner verification and independent review.

## Owner verification follow-up (2026-12-17)
- Independent review passed on the security core, settings store, IPC, preload, and tests. Two non-blocking notes are carried forward to M3/M6: (1) register IPC handlers before `openMainWindow()` in `src/main/index.ts`; (2) also block `will-redirect`.
- Owner manual visual check on Zorin OS found a small layout shift in Settings: `.saved-status` changed height while saving and when "Saved" rendered. Fixed in `src/renderer/src/styles.css`: `.saved-status` now uses `line-height: 1.5` and `min-height: 1.5em` so the empty and filled states have the same height. `scrollbar-gutter: stable` on `.content` was not needed: the document scrolls and the Settings page stays taller than the viewport at the default and minimum window sizes.
- Measured with Playwright Electron under Xvfb: `.saved-status` height is 20.390625 px both when empty and when "Saved" renders (difference 0 px); document `scrollHeight` 1524 px vs viewport `innerHeight` 613 px.
- Re-ran full verification after the fix: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm test` exit 0 (7 files, 58/58); `npm run build` exit 0; `xvfb-run -a npm run test:e2e` exit 0 (8/8).
- The two non-blocking independent review notes stay carried forward to M3/M6: (1) register IPC handlers before `openMainWindow()` in `src/main/index.ts`; (2) also block `will-redirect`.

## Owner manual verification results (2026-12-17, Linux)
Owner manual verification on Zorin OS 18.2 x64 passed:
1. Visual check in Light and Dark themes, at the default 1024x680 and minimum 760x520 window sizes, and on sidebar pages: OK. No layout issues and no vertical flicker when toggling settings after commit `5acadf4`.
2. Native Browse… directory picker buttons in Settings: tested live with real folder selection; saving confirmed.
- Windows-specific behavior, dialogs, and paths remain **NOT VERIFIED** (Linux host only).
- **Milestone 2 is CLOSED** (owner verified + independent review passed). Next milestone: **M3**, ready to start in a new session after merge/tag per `ROADMAP.md`.

## Owner answers applied (M2)
- Q1: `minRamMb=512`, `maxRamMb=2048` (ints 256–65536, min<=max), `notifications=true`, `logRetentionDays=14` (1–365), `language='en'`.
- Q2: default server dir `Documents/CubiDock/servers`, download dir `Downloads/CubiDock`; absolute-path validation only; no directory creation in M2.
- Q3: native Browse… directory picker buttons via `dialog.selectDirectory`; handler unit-tested; automated dialog clicks NOT VERIFIED.
- Q4: default theme Light (Light/Dark only); auto-save immediately on change for theme/notifications/language; validate and save on commit (blur or Enter) for path/numeric inputs; inline errors; invalid values never persisted.
- Q5: `playwright-best-practices` installed locally by owner into `.agents/skills/playwright-best-practices`; dev-only guidance, not bundled; committed with `skills-lock.json`.

---

# M2 Final Report (AGENT_RULES §11)

Date: 2026-12-16. Branch: `milestone/m2-app-shell`.

## 1. Features and labels
- App shell, sidebar, 8 hash routes in order, active state, unknown-route fallback: **IMPLEMENTED AND VERIFIED** (E2E `app-shell`).
- Light/Dark themes via CSS variables, `html[data-theme]`, saved theme applied before first render, window `backgroundColor` matches theme, preference persists across restarts: **IMPLEMENTED AND VERIFIED** on Linux (functional behavior E2E `settings-persistence`; visual appearance at default and minimum window size owner-verified on Zorin OS 18.2 x64; Windows **NOT VERIFIED**).
- Honest placeholders for Dashboard, My Servers, Create Server, Backups, Networking ("not available yet", no interactive controls): **IMPLEMENTED AND VERIFIED** (E2E).
- Partners neutral empty state ("No partners yet.", no links/images/controls): **IMPLEMENTED AND VERIFIED** (E2E).
- About page with app version and exact required disclaimer: **IMPLEMENTED AND VERIFIED** (E2E + unit).
- Settings schema v1, defaults, strict validation (unknown keys, types, ranges, absolute-path rules): **IMPLEMENTED AND VERIFIED** (unit 17/17; E2E invalid values never persisted).
- Settings store (`userData/settings.json`): serialized atomic writes, corrupt/invalid backup preserved and recovery notice shown: **IMPLEMENTED AND VERIFIED** (unit 10/10; E2E corrupt JSON and schema-invalid recovery).
- Settings UI: theme/notifications/language auto-save on change; paths and numeric fields validate/save on blur or Enter; inline errors; app info shows name/version/settings file path: **IMPLEMENTED AND VERIFIED** (E2E).
- Native Browse… folder buttons via `dialog.selectDirectory`: **IMPLEMENTED AND VERIFIED** on Linux — IPC handler/validation unit-tested and invalid purpose E2E-tested; owner tested live with real folder selection and confirmed saving on Zorin OS 18.2 x64. Automated native dialog clicks are still NOT VERIFIED; Windows dialog behavior is **NOT VERIFIED**.
- Typed IPC with sender/frame checks, main-process validation, narrow preload bridge, exact navigation allowlist, denied new windows, strict CSP: **IMPLEMENTED AND VERIFIED** on Linux/Xvfb (unit + E2E); Windows **NOT VERIFIED**.
- English i18n resource catalog + typed `t()` helper with interpolation/fallback: **IMPLEMENTED AND VERIFIED** (unit 5/5).
- No new runtime dependencies added in M2: verified (`package.json` unchanged).

## 2. Files and commits
Main/preload/shared: `src/main/index.ts`, `src/main/navigation.ts`, `src/main/ipc.ts`, `src/preload/index.ts`, `src/shared/settings.ts`, `src/shared/ipc.ts`, `src/shared/app-info.ts`.
Modules: `src/modules/configuration/settings-store.ts`.
Renderer: `src/renderer/src/{App.tsx,main.tsx,styles.css,global.d.ts,routes.ts,router.ts,theme.ts}`, `components/Sidebar.tsx`, `pages/{NotAvailablePage,PartnersPage,AboutPage,SettingsPage}.tsx`, `i18n/{en.json,index.ts}`.
Tests: unit `tests/unit/{app-info,settings-schema,settings-store,navigation,ipc,preload-contract,i18n}.test.ts`; E2E `tests/e2e/{helpers.ts,app-shell.spec.ts,settings-persistence.spec.ts,ipc-security.spec.ts}` (M1 `window-smoke.spec.ts` removed).
Docs/memory: `docs/ARCHITECTURE.md`, `DECISIONS.md` (ADR-006..009 + implementation notes), `COMPATIBILITY.md`, `RISKS.md`, `STATUS.md`; skill `.agents/skills/playwright-best-practices/` + `skills-lock.json`.

Commits on `milestone/m2-app-shell`:
- `50aa47c` chore(m2): add approved local playwright-best-practices skill and lockfile
- `7ee31d9` docs(m2): record M2 decisions and progress
- `ab0c2cb` feat(m2): add settings schema and validation
- `7ddb8b0` feat(m2): add atomic settings store with corruption recovery
- `5faeeab` feat(m2): restrict main-window navigation
- `0ee32b0` feat(m2): add typed validated IPC handlers and preload bridge
- `703ce1e` feat(m2): add i18n resource structure
- `4b80832` feat(m2): add app shell, themes, settings UI and E2E tests
- `4b967fb` docs(m2): update architecture, compatibility and risk records
- later commits: localize sidebar navigation label (i18n) and this final report.

## 3. Verification commands and results
Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; project-local Node v24.24.0 / npm 11.21.3 via PATH prefix; Electron 45.7.0; Playwright E2E uses `chromiumSandbox: true` and isolated temporary `XDG_CONFIG_HOME`/`APPDATA` (real user config untouched).

- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0 (node, web, test configs).
- `npm test` → exit 0, 7 test files, **58/58 tests passed** (settings-schema 17, ipc 12, settings-store 10, navigation 8, i18n 5, app-info 3, preload-contract 3).
- `npm run build` → exit 0 (`tsc` + Vite, 28 modules; `dist/` has `main`, `modules`, `preload`, `renderer`, `shared`; skill not bundled).
- `xvfb-run -a npm run test:e2e` → exit 0, **8/8 tests passed** (app-shell 1/1, ipc-security 3/3, settings-persistence 4/4; includes real restarts, corrupt-file recovery, invalid IPC payloads, blocked navigation/new windows, strict CSP, bridge shape).
- `timeout --kill-after=3s 15s xvfb-run -a npm run dev` → exit 124 as expected; logs `[cubidock] Vite ready: http://127.0.0.1:5173/` and `[cubidock] main window ready`; non-fatal Wayland/Vulkan and NSS root-cert warnings; no leftover dev processes.
- `grep -nE "require\(" dist/preload/index.js` → only comment line 5 and `const electron_1 = require("electron");` line 6.
- `git diff --check` → exit 0; `git status --short` → clean after final commits.

## 4. Known bugs and limitations; features not implemented
Known bugs: no known critical defects.
Limitations:
- Visual appearance is not covered by headless E2E. Owner visually checked on Zorin OS (Light/Dark, default 1024x680 and minimum 760x520 window sizes, sidebar pages) after the `.saved-status` fix and passed with no layout issues and no vertical flicker. Windows visual checks are **NOT VERIFIED**.
- Native Browse… folder dialog clicks are not automated; owner manually tested live folder selection and confirmed saving on Linux. Windows dialog behavior is **NOT VERIFIED**.
- Playwright locators cannot be used immediately after a cancelled navigation attempt (test harness waits for the cancelled navigation); navigation blocking is verified via main-process `webContents` state and direct renderer DOM/bridge checks.
- Directory settings are validated only; directories are not created in M2.
- Only English (`en`) exists; other languages are not implemented.
- Windows behavior, paths, process handling and packaging are NOT VERIFIED on this Linux host.
- No installer, code signing, CI, dependency audit or full license audit yet (M6–M7). `npm run dev` rebuilds main/preload once at start (no watch/HMR). Electron binary downloads lazily on first `require('electron')`.

Features not implemented in M2 (by design, later milestones): server creation/management, Java/Bedrock runtime handling, backups, networking/tunnel providers, real Partners content, log management (setting stored only), desktop notifications (setting stored only), downloads handling, P1/P2 features; M3 work not started.

## 5. Questions for owner; proposed next milestone
- No blocking product questions.
- Owner manual checks are complete and passed on Linux (Zorin OS 18.2 x64): visual check in Light/Dark at default and minimum window size (layout shift fix confirmed, no vertical flicker), and native Browse… folder picker with real folder selection and saving confirmed. Windows-specific behavior/dialogs/paths remain **NOT VERIFIED**.
- M2 is CLOSED and merged to `main` with tag `m2-done`. Next milestone, ready to start in a new session: **M3 per `ROADMAP.md`**. Main risks: verifying official Minecraft/Java version and download sources (no invented versions/URLs), Windows-specific paths/processes unverified, safe per-server file operations, and scope creep. P1 milestones (M8 Bedrock, M9 Networking) remain after M6 security review and M7 Windows installer/CI.
