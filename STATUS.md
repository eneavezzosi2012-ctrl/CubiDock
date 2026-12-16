# CubiDock — Project Status

- **Current milestone:** M1 — Architecture, environment, project skeleton (IN PROGRESS)
- **Current step:** Step 1 of 8 done — branch created, verified Node 24.24.0 installed in `.tooling/`, environment recorded.
- **Next step:** Step 2 — repository baseline files and module folder structure.

## Completed features
- None yet (no feature code allowed in M1).

## M1 progress
- [x] Step 1: Branch `milestone/m1-skeleton`, git author configured, Node 24.24.0 installed user-local in `.tooling/` with SHA-256 verification, `docs/ENVIRONMENT.md` written.
- [ ] Step 2: Repository baseline and module folders.
- [ ] Step 3: Toolchain configuration.
- [ ] Step 4: Minimal Electron app.
- [ ] Step 5: Vitest unit test.
- [ ] Step 6: Playwright Electron smoke test.
- [ ] Step 7: Docs and memory files.
- [ ] Step 8: Final verification and report.

## Commands run and results
- Branch: `git checkout -b milestone/m1-skeleton main` → branch created; `git config --local user.name/user.email` set to Enea Vezzosi <eneavezzosi2012@icloud.com>.
- Node install: fetched official `SHASUMS256.txt` and `node-v24.24.0-linux-x64.tar.xz` from nodejs.org; `sha256sum -c expected.sha256` → `OK` (e18f625c...6dde17).
- `PATH="/home/enea/progetti/cubidock/.tooling/node/bin:$PATH" node --version` → v24.24.0; `npm --version` → 11.21.3.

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
