# CubiDock — Project Status

- **Current milestone:** M1 — Architecture, environment, project skeleton (IN PROGRESS)
- **Current step:** Step 2 of 8 done — baseline files and module folders created.
- **Next step:** Step 3 — toolchain configuration and dependencies.

## Completed features
- None yet (no feature code allowed in M1).

## M1 progress
- [x] Step 1: Branch, verified Node 24.24.0 in `.tooling/`, `docs/ENVIRONMENT.md`.
- [x] Step 2: `.gitignore`, Apache-2.0 `LICENSE`, `README.md` stub with disclaimer, 12 module folders.
- [ ] Step 3: Toolchain configuration.
- [ ] Step 4: Minimal Electron app.
- [ ] Step 5: Vitest unit test.
- [ ] Step 6: Playwright Electron smoke test.
- [ ] Step 7: Docs and memory files.
- [ ] Step 8: Final verification and report.

## Commands run and results
- Step 1: Node archive SHA-256 verified OK; `node --version` → v24.24.0; `npm --version` → 11.21.3 (using project-local PATH prefix).
- Step 2: `LICENSE` fetched from official apache.org text; header and copyright checks OK; README disclaimer exact match; `find src/modules -mindepth 1 -maxdepth 1 -type d | wc -l` → 12.

## Node PATH prefix (use for all verification commands)
```bash
export PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH"
```

## Known bugs and limitations
- Development environment is Zorin OS (Linux). Windows-specific behaviors and installers must be verified on real Windows.
- Node 24.24.0 is project-local in gitignored `.tooling/node`; system Node remains v18.19.1.

## Blockers
- None.

## Questions for owner
- None.
