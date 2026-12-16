# CubiDock — Project Status

- **Current milestone:** M1 — Architecture, environment, project skeleton (IN PROGRESS)
- **Current step:** Step 5 of 8 done — Vitest unit test added and passing.
- **Next step:** Step 6 — Playwright Electron smoke test and dev script check.

## Completed features
- None yet (no feature code allowed in M1).

## M1 progress
- [x] Step 1: Branch, verified Node 24.24.0 in `.tooling/`, `docs/ENVIRONMENT.md`.
- [x] Step 2: `.gitignore`, Apache-2.0 `LICENSE`, `README.md` stub with disclaimer, 12 module folders.
- [x] Step 3: Toolchain configs, pinned dependencies, direct versions/licenses in `DECISIONS.md`.
- [x] Step 4: Minimal secure Electron app skeleton; lint/typecheck/build pass.
- [x] Step 5: Vitest unit test `tests/unit/app-info.test.ts` passes.
- [ ] Step 6: Playwright Electron smoke test and dev check.
- [ ] Step 7: Docs and memory files.
- [ ] Step 8: Final verification and report.

## Commands run and results
- Step 3: `npm ci` exit 0 (148 packages); `npm ls --depth=0` exit 0.
- Step 4: `npm run lint`, `npm run typecheck`, `npm run build` exit 0; standalone CJS preload confirmed; strict CSP meta present.
- Step 5: `npm test` → 1 test file passed, 4 tests passed, 0 failed; `npm run lint` exit 0; `npm run typecheck` exit 0.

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
