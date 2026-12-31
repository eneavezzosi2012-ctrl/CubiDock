# CubiDock — Release Instructions (unsigned `v0.1.0` / `v0.1.1` / `v0.1.2` GitHub pre-releases)

Date: 2026-12-24 (M10), updated 2026-12-25, 2026-12-26 and 2026-12-31. Status: **procedure only**. The first unsigned GitHub pre-release `v0.1.0` was published on 2026-12-26 (owner) and was verified on Windows 11 Pro `10.0.26200` x64; installer SHA-256 `0036ABA53B0BFB5890100460A3F8A0EFD69A8E2089E0EB9C5AB42183DC04D429` verified on Linux and Windows, Authenticode `NotSigned`. The `v0.1.1` patch fixed the Windows 11 findings (console stop exit status, Java `level-name` spaces, Playit wrong binary UX/guard). The Microsoft Store channel published **0.1.1** on 2026-12-31 (<https://apps.microsoft.com/detail/9N61GGJLJNCK>); **0.1.2 is not yet submitted** to the Store. The `v0.1.2` patch (branch `fix/v0.1.2-store-live-playit`) adds the official Playit claim flow for real `playitd` v2.1.1 (`https://playit.gg/claim/<code>`, `api.playit.gg` setup/exchange, `set_secret`), disables binary verification while the agent runs, clarifies the daemon asset filename and sets `package.json` version to `0.1.2`. No `v0.1.2` tag or release was created by the agent. The GitHub `v0.1.2` release remains an **unsigned GitHub pre-release**; signing stays separate (no signing change in this patch).

CubiDock is currently **`pre-release`**, NOT production-ready, and the GitHub NSIS build is **UNSIGNED** (`NotSigned`). The Microsoft Store build 0.1.1 is Store-signed by Microsoft. Every unsigned artifact and note must keep the unsigned label. Never call a release "production-ready" unless every condition in `AGENT_RULES.md` §9 is met (see the §9 evaluation in `STATUS.md`).

## 1. Pre-flight checks (owner)

- [x] M10 is merged into `main`, tagged `m10-done` (`82d9298`) and pushed to `origin/main` after owner verification and independent review.
- [ ] `package.json` `version` is `0.1.2` (the CI draft-release job requires tag `v0.1.2` to equal `v<package version>`).
- [ ] Working tree is clean: `git status`.
- [ ] Local checks pass on `main` (see `STATUS.md` M10 final report for the recorded commands and results):
  - `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run build`
  - `xvfb-run -a npm run test:e2e` (if available)
  - `node scripts/verify-package.mjs --source`
  - `node scripts/package-windows.mjs --check`
  - `npm audit --omit=dev --json` (0 runtime vulnerabilities)
- [ ] The Windows manual checklist in `docs/WINDOWS_MANUAL_VERIFICATION.md` §A–§G is executed on a clean Windows 10/11 x64 machine. Record results in `STATUS.md`. Items not executed stay `NOT VERIFIED`.
- [x] GitHub Private Vulnerability Reporting is enabled in the repository settings (owner confirmed 2026-12-24; see `SECURITY.md`).
- [ ] Release notes text (`docs/RELEASE_NOTES_TEMPLATE.md` and the generated file) clearly says `UNSIGNED BUILD` and `pre-release`.
- [ ] No secrets are committed and no signing certificate exists.

## 2. Push `main` and create the `v0.1.2` tag (owner)

The release workflow in `.github/workflows/ci.yml` runs on `v*` tags. It has three jobs:

1. `checks` (Ubuntu, Node 24.24.0, Java 25 Temurin): lint, typecheck, unit, integration, build, Xvfb E2E with the real official server, source verification.
2. `windows-package` (Windows, Node 24.24.0): lint, typecheck, unit, build, packaging preflight, unsigned NSIS build, packaged verification, checksum and release-notes generation, Authenticode `NotSigned` check, silent install/launch/uninstall smoke, artifact upload.
3. `draft-release` (only on `v*` tags, after both jobs pass): checks that tag `v0.1.2` equals `v<package.json version>` and runs `gh release create v0.1.2 ... --draft --title "CubiDock 0.1.2 — UNSIGNED BUILD" --notes-file ...`. It creates a **draft** release only; it never publishes.

Owner commands (run only after approval):

```bash
git push origin main
git tag -a v0.1.2 -m "CubiDock v0.1.2 — UNSIGNED pre-release"
git push origin v0.1.2
```

Watch the GitHub Actions run. Expected artifacts:

- `CubiDock-0.1.2-windows-x64-unsigned-setup.exe`
- `SHA256SUMS.txt`
- `CubiDock-0.1.2-UNSIGNED-RELEASE-NOTES.md`

The draft `v*` release job and the live GitHub Actions run for this tag are **NOT VERIFIED** until executed.

## 3. Verify the draft artifacts (owner)

Download the three files from the workflow artifact or the draft release.

- Verify the installer SHA-256 against `SHA256SUMS.txt`:

```powershell
Get-FileHash .\CubiDock-0.1.2-windows-x64-unsigned-setup.exe -Algorithm SHA256
```

Compare with the hash in `SHA256SUMS.txt`. `scripts/generate-checksums.mjs` writes and re-verifies the file in CI.

- Confirm the Authenticode status is `NotSigned` (expected):

```powershell
Get-AuthenticodeSignature .\CubiDock-0.1.2-windows-x64-unsigned-setup.exe | Select-Object Status
```

- Confirm the release notes file contains `UNSIGNED BUILD` and `pre-release` and does not claim production readiness.
- Optional: run the checks in `docs/WINDOWS_MANUAL_VERIFICATION.md` §A–§D with this CI artifact and record the results.
- Confirm the draft release contains exactly the installer, `SHA256SUMS.txt`, and the unsigned release notes, with title `CubiDock 0.1.2 — UNSIGNED BUILD`.

## 4. Publish as a GitHub pre-release (owner)

In GitHub: **Releases → edit the draft → check "Set as a pre-release" → Publish release**.

Rules:

- Keep the **pre-release** flag. Do not mark it "Latest" as a stable release while it is unsigned and the §9 conditions are not met.
- Keep the unsigned label in the title and notes.
- Do not tell users to disable Smart App Control, SmartScreen, antivirus or firewall. State that signing is pending. See `docs/CODE_SIGNING.md`.
- Known limitations from `README.md` / `STATUS.md` must stay visible in the release notes.

### Update check behavior after publishing

The in-app update check (`src/modules/update-checking/release-check.ts`) skips GitHub `draft` and `prerelease` entries. It returns `no_releases` while the repository has only a pre-release. Therefore:

- Publishing `v0.1.2` as a GitHub **pre-release** will NOT make the About page offer it as an update.
- This behavior is verified by code inspection and unit tests; a live check against a published GitHub release is **NOT VERIFIED** (the repository had 0 releases on 2026-12-24).

## 5. Future code-signing roadmap

All signing options below are **NOT CONFIGURED**. Any packaging or workflow change needs owner approval and an ADR. Details and verified sources/dates are in `docs/CODE_SIGNING.md`.

- **Microsoft Store MSIX/AppX (free individual registration):** Store re-signs certified AppX/MSIX packages. CubiDock 0.1.1 was approved and published on 2026-12-31 (<https://apps.microsoft.com/detail/9N61GGJLJNCK>); 0.1.2 is not yet submitted. Does not sign the current NSIS artifact.
- **SignPath Foundation (free for eligible open-source projects):** requires a published release, CI integration, roles, MFA and a public code signing policy. `docs/CODE_SIGNING_POLICY.md` is deferred to post-M10 (owner Q3).
- **Certum Open Source Code Signing (low-cost paid, SimplySign cloud):** signs the current NSIS path directly; observed price `$58.00 gross / $58.00 net` on the official Certum page on 2026-12-24; confirm before purchase.
- **Azure Artifact Signing / OV / EV certificates:** see `docs/CODE_SIGNING.md` for dated estimates (not re-verified in M10).
- After signing is configured: verify `Get-AuthenticodeSignature` is `Valid` with signer and timestamp, update CI expectations for signed builds only, and keep a separate clearly labeled unsigned path if needed.
- macOS notarization stays P2 and is NOT IMPLEMENTED / NOT TESTED.

## 6. Hard rules

- Never publish as "production-ready" while §9 conditions are missing.
- Never silently replace unsigned artifacts with signed names or the reverse.
- Never store private keys, passwords or tokens in the repository, CI logs or screenshots.
- Never bundle Minecraft server files, Bedrock packages or the Playit daemon.
- No automatic release publishing from CI: the workflow creates drafts only.
