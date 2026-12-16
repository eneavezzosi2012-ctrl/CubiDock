# CubiDock — Project Status

- **Current milestone:** M1 — Architecture, environment, project skeleton (CLOSED: owner verification passed, independent review passed, merged to `main`, tagged `m1-done`)
- **Current step:** M1 closed; no milestone in progress.
- **Next step:** Wait for owner approval to start M2. Do not start M2 without owner approval.

## Node PATH prefix (use for all verification commands)
```bash
export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"
```

## M1 progress
- [x] Step 1: Branch `milestone/m1-skeleton` from `main`, git author set, verified Node 24.24.0 in `.tooling/`, `docs/ENVIRONMENT.md`.
- [x] Step 2: `.gitignore`, Apache-2.0 `LICENSE` (Copyright 2026 CubiDock Contributors), `README.md` stub with verbatim disclaimer, 12 module folders.
- [x] Step 3: Toolchain configs, pinned dependencies, direct versions/licenses in `DECISIONS.md`.
- [x] Step 4: Minimal secure Electron app skeleton; lint/typecheck/build pass.
- [x] Step 5: Vitest unit test `tests/unit/app-info.test.ts` passes.
- [x] Step 6: Playwright Electron smoke test `tests/e2e/window-smoke.spec.ts` passes; `npm run dev` opens the window.
- [x] Step 7: `RISKS.md`, `COMPATIBILITY.md`, `docs/ARCHITECTURE.md`, `docs/FEATURE_CLASSIFICATION.md`; DECISIONS ADR-001..005.
- [x] Step 8: Clean full verification suite passed; report written.
- [x] Owner verification: `npm run lint`, `npm run typecheck`, `npm test` (4/4), `npm run build`, `xvfb-run -a npm run test:e2e` (1/1) all passed.
- [x] Independent review: passed. One minor doc fix: fixed broken relative links in `COMPATIBILITY.md` (`../BRIEF.md` -> `BRIEF.md`, `../ROADMAP.md` -> `ROADMAP.md`).
- [x] Post-fix checks: `npm run lint && npm run typecheck && npm test && xvfb-run -a npm run test:e2e` all passed.
- [x] M1 closure: merged `milestone/m1-skeleton` into `main` with `--no-ff`, tagged `m1-done` on `main`. Not pushed.

## Report (AGENT_RULES.md §11)

### 1. Features and labels (M1)
- Environment inspection and record in `docs/ENVIRONMENT.md` (OS, Node old/new, npm, git, Java, tools): **IMPLEMENTED AND VERIFIED**.
- Repository baseline: `.gitignore`, Apache-2.0 `LICENSE`, `README.md` stub with verbatim disclaimer, module folders matching BRIEF §4 (12 folders including `file-management`): **IMPLEMENTED AND VERIFIED**.
- Project memory files: `STATUS.md`, `DECISIONS.md`, `RISKS.md`, `COMPATIBILITY.md`, `docs/ARCHITECTURE.md`, `docs/FEATURE_CLASSIFICATION.md`, `docs/ENVIRONMENT.md`: **IMPLEMENTED AND VERIFIED** (content checked; external Minecraft/Bedrock facts explicitly deferred to M3/M8).
- Feature classification P0/P1/P2 confirmed against `BRIEF.md`: **IMPLEMENTED AND VERIFIED**.
- Scripts `install` (`npm ci`), `lint`, `typecheck`, `test`, `build`: **IMPLEMENTED AND VERIFIED** on this Linux environment. `build` outputs `dist/` bundles only (no installer, as approved).
- Script `dev`: **IMPLEMENTED AND VERIFIED** on this Linux environment (Vite ready + main window ready logs under Xvfb; exit 124 from deliberate timeout; no leftover processes). Physical-display visual inspection: NOT VERIFIED.
- Minimal Electron window with secure baseline (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, strict production CSP, local content only, no IPC/feature UI): **IMPLEMENTED AND VERIFIED** on Linux under Xvfb with `chromiumSandbox: true`; Windows behavior: **NOT VERIFIED**.
- Standalone CJS preload for `sandbox: true` (`dist/preload/index.js` has no `require()` calls): **IMPLEMENTED AND VERIFIED**.
- Vitest unit test (`tests/unit/app-info.test.ts`, 4 tests): **IMPLEMENTED AND VERIFIED**.
- Playwright Electron smoke test (`tests/e2e/window-smoke.spec.ts`, 1 test: opens real window, checks title/heading/text/disclaimer, checks no `window.require`/`window.process`/`window.cubidock`, closes window): **IMPLEMENTED AND VERIFIED** on Linux under Xvfb.
- No feature code: satisfied. Nothing from M2+ was implemented.
- Windows installer/NSIS, CI, code signing: **NOT IMPLEMENTED** (M7).
- Minecraft Java/Bedrock server features: **NOT IMPLEMENTED** (M3/M8).

### 2. Files created or modified and commits
Commits on `milestone/m1-skeleton` (oldest first):
- `dc9e118` chore(m1): record environment and install verified Node 24.24.0 locally — `docs/ENVIRONMENT.md`, `STATUS.md`.
- `c41fc78` chore(m1): add repository baseline, license, readme stub and module folders — `.gitignore`, `LICENSE`, `README.md`, `src/modules/*/.gitkeep`, `STATUS.md`.
- `c98dac5` chore(m1): configure toolchain, scripts and pinned dependencies — `package.json`, `package-lock.json`, `tsconfig*.json`, `eslint.config.mjs`, `vite.config.mts` (renamed from `.ts` later), `vitest.config.mts` (renamed later), `playwright.config.ts`, `scripts/dev.mjs`, `DECISIONS.md`, `STATUS.md`.
- `98336d8` feat(m1): add minimal secure Electron app skeleton — `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/index.html`, `src/renderer/src/{main.tsx,App.tsx,styles.css}`, `src/shared/app-info.ts`, config renames (`.mts`), `STATUS.md`.
- `8453028` test(m1): add Vitest unit test for app constants and disclaimer — `tests/unit/app-info.test.ts`, `STATUS.md`.
- `7051b50` test(m1): add real Playwright Electron window smoke test — `tests/e2e/window-smoke.spec.ts`, `vitest.config.mts` rename, `tsconfig.test.json`, `STATUS.md`.
- `f6acb0b` docs(m1): add architecture, risks, compatibility and feature classification — `DECISIONS.md`, `RISKS.md`, `COMPATIBILITY.md`, `docs/ARCHITECTURE.md`, `docs/FEATURE_CLASSIFICATION.md`, `STATUS.md`.
- Final report commit on `milestone/m1-skeleton` (this report; check `git log --oneline main..HEAD` for its hash).
Ignored and not committed: `.tooling/`, `node_modules/`, `dist/`, `test-results/`. `main` is unchanged at `f026498` (tag `m0-done`).

### 3. Exact commands and results (OS and environment)
Environment: Zorin OS 18.2 (Ubuntu 24.04 noble), x86_64, kernel 7.0.0-44-generic; project-local Node v24.24.0 / npm 11.21.3 from `.tooling/node/bin`; Xvfb (`xvfb-run -a`); Electron 45.7.0; TypeScript 5.9.3; Vite 8.4.4; Vitest 5.1.2; Playwright 1.66.0.
- Node install: fetched official `node-v24.24.0-linux-x64.tar.xz` and `SHASUMS256.txt` from nodejs.org; `sha256sum -c expected.sha256` → `OK` (e18f625c...6dde17); `node --version` → v24.24.0; `npm --version` → 11.21.3.
- `npm ci --no-audit --no-fund` → added 148 packages in 1s, exit 0.
- `npm ls --depth=0` (earlier) → 14 direct packages listed, exit 0.
- `npm run lint` → exit 0.
- `npm run typecheck` → exit 0.
- `npm test` → `Test Files 1 passed (1)`, `Tests 4 passed (4)`, 0 failed, exit 0.
- `npm run build` → exit 0; `tsc -p tsconfig.node.json` and `vite build` (17 modules transformed); `dist/main`, `dist/preload`, `dist/renderer`, `dist/shared` produced.
- `xvfb-run -a npm run test:e2e` → `1 passed (1.6s)`, exit 0; Electron binary lazily downloaded and checksum-verified by package; `chromiumSandbox: true`; test `opens and closes the minimal CubiDock window` passed.
- `timeout 15s xvfb-run -a npm run dev` → logs `[cubidock] Vite ready: http://127.0.0.1:5173/` and `[cubidock] main window ready`; exit 124 expected from timeout; no leftover processes. One Electron Wayland/Vulkan warning appeared under Xvfb but did not block the window.
- Preload check: `grep -E "require\(" dist/preload/index.js` → no match (`PRELOAD_STANDALONE_OK`).
- `git diff --check` → exit 0; `git status --short` → clean after final commit.

### 4. Known bugs, limitations and not-implemented features
- No product features exist yet (M1 skeleton only); M2+ features are NOT IMPLEMENTED.
- Windows behavior, Windows installer/NSIS, code signing and Windows CI are NOT VERIFIED/NOT IMPLEMENTED (M7; no Windows or wine on this machine).
- Physical-display visual inspection was not done; tests and dev smoke used Xvfb. Electron logs one Wayland/Vulkan warning under Xvfb; use `xvfb-run -a` for tests.
- `npm run dev` rebuilds main/preload only at start (no main/preload watch/HMR).
- Electron 45 downloads its binary on first `require('electron')`, not during `npm ci` (documented in RISKS R-005).
- Node 24.24.0 lives in gitignored `.tooling/`; every command must use the PATH prefix above. System Node remains v18.19.1.
- Full dependency vulnerability and license audit, `THIRD-PARTY-NOTICES`, privacy/security docs, installer and CI are deferred to M6–M10 as planned.

### 5. Questions for owner and proposed next milestone
- No blocking questions for M1. Owner verification and independent review passed; M1 is closed on `main` with tag `m1-done`.
- Proposed next milestone: **M2 — App shell, navigation, themes, settings (P0)**, per ROADMAP.md: 8-item sidebar with working routing, honest "not available yet" pages, neutral empty Partners page, Light/Dark themes persisted, validated/atomic settings store with corrupted-file recovery, secure Electron baseline verified/documented, typed validated IPC, i18n-ready English strings, About page with disclaimer/version, and tests for settings/theme persistence and IPC validation.
- Proposed M2 risks: IPC security/validation mistakes; settings atomic-write/corruption edge cases; scope creep into M3 features; Windows still unverified until M7; keep Node PATH prefix and project memory updates. Await owner approval before starting M2.
