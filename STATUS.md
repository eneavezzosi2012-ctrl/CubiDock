# CubiDock — Project Status

- **Current milestone:** M1 — Architecture, environment, project skeleton (IN PROGRESS)
- **Current step:** Step 3 of 8 done — toolchain configs and pinned dependencies installed.
- **Next step:** Step 4 — minimal Electron app skeleton.

## Completed features
- None yet (no feature code allowed in M1).

## M1 progress
- [x] Step 1: Branch, verified Node 24.24.0 in `.tooling/`, `docs/ENVIRONMENT.md`.
- [x] Step 2: `.gitignore`, Apache-2.0 `LICENSE`, `README.md` stub with disclaimer, 12 module folders.
- [x] Step 3: `package.json`, `package-lock.json`, tsconfigs, ESLint, Vite/Vitest/Playwright configs, `scripts/dev.mjs`; direct versions/licenses recorded in `DECISIONS.md`.
- [ ] Step 4: Minimal Electron app.
- [ ] Step 5: Vitest unit test.
- [ ] Step 6: Playwright Electron smoke test.
- [ ] Step 7: Docs and memory files.
- [ ] Step 8: Final verification and report.

## Commands run and results
- Step 1: Node archive SHA-256 verified OK; `node --version` → v24.24.0; `npm --version` → 11.21.3 (using project-local PATH prefix).
- Step 2: LICENSE header/copyright checks OK; README disclaimer exact; 12 module dirs.
- Step 3: `npm install --package-lock-only --no-audit --no-fund` → up to date; `npm ci --no-audit --no-fund` → added 148 packages, exit 0; `npm ls --depth=0` → 14 direct packages listed, exit 0; `npx tsc --version` → Version 5.9.3; `npm run lint` → exit 0.
- Electron binary: downloaded on first require of `electron` (checksums verified by package's checksums.json); `node_modules/electron/dist/electron` present.

## Node PATH prefix (use for all verification commands)
```bash
export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"
```

## Known bugs and limitations
- Development environment is Zorin OS (Linux). Windows-specific behaviors and installers must be verified on real Windows.
- Node 24.24.0 is project-local in gitignored `.tooling/node`; system Node remains v18.19.1.
- Electron 45 downloads its binary on first `require('electron')`, not during `npm ci`.

## Blockers
- None.

## Questions for owner
- None.
