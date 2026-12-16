# CubiDock — Project Status

- **Current milestone:** M1 — Architecture, environment, project skeleton (IN PROGRESS)
- **Current step:** Step 4 of 8 done — minimal Electron app skeleton builds and typechecks.
- **Next step:** Step 5 — Vitest unit test.

## Completed features
- None yet (no feature code allowed in M1).

## M1 progress
- [x] Step 1: Branch, verified Node 24.24.0 in `.tooling/`, `docs/ENVIRONMENT.md`.
- [x] Step 2: `.gitignore`, Apache-2.0 `LICENSE`, `README.md` stub with disclaimer, 12 module folders.
- [x] Step 3: `package.json`, `package-lock.json`, tsconfigs, ESLint, Vite/Vitest/Playwright configs, `scripts/dev.mjs`; direct versions/licenses recorded in `DECISIONS.md`.
- [x] Step 4: Minimal Electron app (`src/main`, `src/preload`, `src/renderer`, `src/shared/app-info.ts`) with secure baseline and strict production CSP; build/typecheck/lint pass.
- [ ] Step 5: Vitest unit test.
- [ ] Step 6: Playwright Electron smoke test.
- [ ] Step 7: Docs and memory files.
- [ ] Step 8: Final verification and report.

## Commands run and results
- Step 3: `npm ci` exit 0 (148 packages); `npm ls --depth=0` exit 0; `npx tsc --version` → 5.9.3; `npm run lint` exit 0.
- Step 4: `npm run lint` exit 0; `npm run typecheck` exit 0; `npm run build` exit 0 (Vite 8.4.4: 17 modules transformed, built dist/renderer); `dist/preload/index.js` standalone CJS with no `require()` calls; strict production CSP meta present in `dist/renderer/index.html`.

## Node PATH prefix (use for all verification commands)
```bash
export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"
```

## Known bugs and limitations
- Development environment is Zorin OS (Linux). Windows-specific behaviors and installers must be verified on real Windows.
- Node 24.24.0 is project-local in gitignored `.tooling/node`; system Node remains v18.19.1.
- Electron 45 downloads its binary on first `require('electron')`, not during `npm ci`.
- M1 window is a minimal skeleton only; no features yet.

## Blockers
- None.

## Questions for owner
- None.
