# CubiDock — Project Status

- **Current milestone:** M2 — App shell, navigation, themes, settings (P0), IN PROGRESS on branch `milestone/m2-app-shell`.
- **Current step:** Step 12 of 12 (full verification and final report).
- **Next step:** Owner verification and independent review on `milestone/m2-app-shell` (no merge, no `m2-done` tag yet).
- **M1:** CLOSED on `main` (tag `m1-done`, independent review passed). M1 report is in git history.

## Node PATH prefix (use for all verification commands)
```bash
export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"
```

## M2 progress
- [x] Step 1: Branch `milestone/m2-app-shell` from `main`; skill `.agents/skills/playwright-best-practices/` + `skills-lock.json` committed; ADR-006..009 in `DECISIONS.md`; `STATUS.md` updated.
- [x] Step 2: Settings schema (`src/shared/settings.ts`, `tests/unit/settings-schema.test.ts`): `npm test -- tests/unit/settings-schema.test.ts` 17/17 passed; typecheck passed.
- [x] Step 3: Settings store (`src/modules/configuration/settings-store.ts`, `tests/unit/settings-store.test.ts`, `tsconfig.node.json` modules include): `npm test -- tests/unit/settings-store.test.ts` 10/10 passed; typecheck passed.
- [x] Step 4: Navigation restriction (`src/main/navigation.ts`, `src/main/index.ts`, `tests/unit/navigation.test.ts`): 8/8 passed; typecheck passed.
- [x] Step 5: Typed IPC + main handlers (`src/shared/ipc.ts`, `src/main/ipc.ts`, `src/main/index.ts`, `tests/unit/ipc.test.ts`): 12/12 passed; typecheck passed.
- [x] Step 6: Preload bridge (`src/preload/index.ts`, `tests/unit/preload-contract.test.ts`): 3/3 passed; build OK; `dist/preload/index.js` only `require("electron")`.
- [x] Step 7: i18n structure (`src/renderer/src/i18n/en.json`, `i18n/index.ts`, `tests/unit/i18n.test.ts`): 5/5 passed; typecheck passed.
- [x] Step 8: Shell, hash router, sidebar, placeholder pages, About, Partners; replaced M1 smoke test with `tests/e2e/app-shell.spec.ts` (1/1 passed).
- [x] Step 9: Themes + Settings UI (auto-save on change with optimistic update/revert; validate/save on blur/Enter; Browse… via typed IPC).
- [x] Step 10: E2E persistence/security tests (`settings-persistence.spec.ts` 4/4, `ipc-security.spec.ts` 3/3, `app-shell.spec.ts` 1/1 = 8/8 passed); `app-info` unit test updated (3/3).
- [x] Step 11: Docs updated (`docs/ARCHITECTURE.md`, `DECISIONS.md`, `COMPATIBILITY.md`, `RISKS.md`).
- [ ] Step 12: Full verification + final M2 report; stop for owner verification and independent review (no merge, no tag).

## Owner answers applied (M2)
- Q1: `minRamMb=512`, `maxRamMb=2048` (ints 256–65536, min<=max), `notifications=true`, `logRetentionDays=14` (1–365), `language='en'`.
- Q2: default server dir `Documents/CubiDock/servers`, download dir `Downloads/CubiDock`; absolute-path validation only; no directory creation in M2.
- Q3: native Browse… directory picker buttons via `dialog.selectDirectory`; handler unit-tested; automated dialog clicks NOT VERIFIED.
- Q4: default theme Light (Light/Dark only); auto-save immediately on change for theme/notifications/language; validate and save on commit (blur or Enter) for path/numeric inputs; inline errors; invalid values never persisted.
- Q5: `playwright-best-practices` installed locally by owner into `.agents/skills/playwright-best-practices`; dev-only guidance, not bundled; committed with `skills-lock.json`.

## Questions for owner
- None blocking.
