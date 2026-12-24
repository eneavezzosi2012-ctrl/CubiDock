# CubiDock — Security Audit (Milestone 9, P1 additions M8–M9)

Date: 2026-12-24. Branch: `milestone/m9-networking-update` (from `main` at tag `m8-done`, `a21eb7c`). Environment: Zorin OS 18.2 (Ubuntu noble) x64, headless under Xvfb; project-local Node v24.24.0 / npm 11.21.3 (`.tooling/node/bin`); Electron 45.7.0; Playwright 1.66; OpenJDK 25 and 21; real network to the official GitHub Releases API; real network/Java for existing integration tests.

Scope: P1 security and dependency/license audit update covering the M8 Bedrock additions (guided official ZIP import, safe ZIP reader/extractor, Bedrock config/lifecycle/backups/monitoring, registry v2) and the M9 networking (Playit.gg provider interface, managed official Playit daemon over documented stdio IPC v3, binary hashing/verification, login-link validation, guided fallback) and update check (manual GitHub Releases API check, tag-bound release page opening). Companion documents: `docs/THREAT_MODEL.md` (T23–T28), `COMPATIBILITY.md` (M9 primary sources), `RISKS.md` (R-034–R-036, R-024 refreshed), `docs/ARCHITECTURE.md`, `THIRD-PARTY-NOTICES`. No new dependencies, no package version changes, no new skills, no `npm audit fix` (owner rules).

## 1. Method and baseline

- Read the M8/M9 source diff (`src/shared/{networking,update,java,ipc}.ts`, `src/modules/networking/*`, `src/modules/update-checking/*`, `src/main/{ipc,index}.ts`, `src/preload/index.ts`, `src/renderer/src/{pages/NetworkingPage.tsx,pages/AboutPage.tsx,components/UpdateCheckPanel.tsx}`) and run static checks (IPC handler coverage, preload `require(`, `shell: true`, `spawn`/`exec`, renderer dangerous sinks, console logging in M9 modules, fetch usage).
- Run the automated suite (lint, typecheck, unit, integration, build, E2E), source verification, packaging preflight, and dependency audits on 2026-12-24.
- Check lockfile/repository inventory without installing or changing anything (`git diff -- package.json package-lock.json` empty; lock entry counts).
- Severity scale: **High** (blocks milestone), **Medium** (fix in milestone), **Low** (document or fix), **Accepted** (residual risk with owner decision or documented compensating controls).

## 2. Area audits

### 2.1 Playit binary selection and verification

Results:
- `src/modules/networking/playit-binary.ts` reuses `openRegularFileNoFollow()` from `src/modules/file-management/regular-file.ts` (regular non-symlink file check; on Windows `lstat`-based reparse/symlink rejection rather than POSIX-only `O_NOFOLLOW`). Symlinks are refused with `binary_not_regular`, missing files with `binary_missing`.
- SHA-256 is streamed from the opened handle; the path must be absolute for the platform. At selection the hash is stored in `<userData>/networking/playit/binary.json` (`PlayitBinaryRecordV1 { schemaVersion: 1, binaryPath, binarySha256, expectedSha256 }`), written atomically with mode 0600. Optional expected SHA-256 (64 hex chars, normalized lowercase) is compared before saving; mismatch → `binary_hash_mismatch` and no record is written.
- Before every start the provider loads/validates the record, re-opens the selected file via `openRegularFileNoFollow()` and re-computes SHA-256; any change (tamper, symlink swap, missing file) blocks start with the matching code. The renderer never supplies the record; `networking:configure-binary` validates provider id, absolute path and optional SHA-256 in main.
- The Playit binary is user-downloaded from official sources and never bundled, committed or auto-downloaded (Playit Terms §3.4; `BRIEF.md §5.6`).

Residual: CubiDock does not verify the vendor Authenticode signature; if the optional expected digest is left empty, the user trusts the hash recorded at selection time (R-036). Windows reparse/file-dialog behavior is **NOT VERIFIED** on this host (`docs/WINDOWS_MANUAL_VERIFICATION.md` §G).

### 2.2 Playit daemon process and IPC v3 handling

Results:
- `src/modules/networking/playit-provider.ts` spawns only the selected binary with an argument array: `['--ipc', 'stdio', '--secret-path', <base>/playit.toml, '--log-path', <base>/playitd.log]`, `shell: false`, `cwd` = networking base directory, stdio pipes only. No socket path, no listener, no admin elevation, no Windows service, no router/UPnP/firewall changes, no dependency on unmerged PR #243.
- Startup waits for the daemon `hello` and requires exact `ipc_version: 3` (`ipc_version_mismatch` otherwise and the process is stopped). Requests (`subscribe`, `get_account_login_url`, `stop`) are sent as JSON lines with incrementing request ids. Hello and request timeouts abort and kill the daemon (`timeout`); unexpected exit becomes `daemon_error`; stop sends a stop request and kills after the timeout; `shutdown()` is awaited in `before-quit` so no daemon is left running on app quit.
- `src/modules/networking/playit-ipc.ts` is strict: malformed JSON, unknown response types, wrong IPC version in responses/events, malformed status/stats/lifecycle payloads → protocol failure stops the daemon (`protocol_error`). A line framer caps a single line at 512 KiB to bound memory.
- `log` events and unknown event types are ignored. Service error messages, `secret_path`, `socket_path` and other paths are discarded by the parser; only status fields (`phase`, `version`, `hasSecret`), lifecycle state/error code, tunnel/pending/stat fields and validated login links are retained. Provider errors are code-only.
- `playit.toml` and `playitd.log` paths are fixed inside `<userData>/networking/playit/`; CubiDock never reads or logs secret/log contents. No new `console.*` calls exist in M9 modules.

Residual: real Windows Playit daemon execution and Windows process termination are **NOT VERIFIED** (R-034, §G); integration tests use a real fake daemon child process speaking IPC v3 over stdio.

### 2.3 Login link and external URL handling

Results:
- `validatePlayitLoginUrl` parses with `new URL()`, requires `https:`, exact hostname `playit.gg` or `www.playit.gg`, rejects embedded username/password, rejects non-empty port (non-default), and caps length (rejects overlong strings). Invalid links become `null` and are never opened.
- The provider validates the `account_login_url` response and any agent state `login_link`. `networking:open-login` accepts only the provider id; main re-reads the current snapshot and re-validates the stored link with the same function before `shell.openExternal`. The renderer never passes URLs.
- Official Playit links (`playitTunnels`, `playitDownload`, `playitJavaGuide`, `playitBedrockGuide`, `playitTerms`) and `cubidockReleases` are static allowlisted link IDs in `src/shared/java.ts`/`src/main/external-links.ts` (HTTPS official hosts only); unit tests assert hosts and IDs.

Residual: official Playit pages are outside CubiDock's control. Native browser opening is not clicked in automated E2E.

### 2.4 Update check and release page opening

Results:
- `src/modules/update-checking/release-check.ts` uses the exact allowlisted URL `https://api.github.com/repos/eneavezzosi2012-ctrl/CubiDock/releases?per_page=10&page=1` with `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2026-03-10`, `User-Agent: CubiDock/0.1.0`, no Authorization header, `redirect: 'error'`, 15 s timeout and 1 MiB cap (Content-Length pre-check plus post-read check). No startup check: only `update:check` on the manual About-page button invokes it.
- Strict validation: response must be an array of at most 50 objects; each candidate must have a valid strict tag pattern (`v?MAJOR.MINOR.PATCH` with optional `-prerelease`), booleans for `draft`/`prerelease`, optional string `name`, optional valid ISO `published_at`; drafts and prereleases are skipped; the first stable entry in API order is used. Invalid JSON/shape/tag → `invalid_data`. `raw html_url` from GitHub is ignored.
- Honest error mapping: 404 → `not_found`; 403/429 → `rate_limited`; other non-2xx → `http`; fetch/network failure → `network`; abort → `timeout`; invalid JSON/shape → `invalid_data`. No crashes; `installedVersion` comes from `package.json` via main.
- `update:open-release` accepts only one argument (a tag string) with a valid release tag. `update-service.ts` stores the last fetched release tag in main memory; `openRelease(tag)` requires exact equality (otherwise `forbidden`), clears the tag on `no_releases`, keeps the previous tag after a failed check, and builds `https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/<tag>`. The handler then re-checks `isAllowedReleasePageUrl` (HTTPS, host `github.com`, no credentials/port/query/hash, exact repo path, valid tag segment) before `shell.openExternal`; the static releases page link is an allowlisted link ID. No arbitrary URL from the renderer or API JSON can be opened.
- No download, checksum or installer code exists in M9 (owner Q5): `checksum.ts` and `update:download-installer` were intentionally omitted.

Residual: unauthenticated GitHub API limit is 60 requests/hour per IP, reported honestly as `rate_limited` (R-035); GitHub account/repository compromise is external. The repository returned `[]` (0 releases) on 2026-12-24 → `no_releases`.

### 2.5 IPC, preload, renderer and CSP

Results:
- `src/main/ipc.ts` has **39** `ipcMain.handle` registrations and **39** `isTrustedSender(event)` calls (29 P0 + 2 M8 + 8 M9). Every M9 handler validates sender/main-frame/frame URL, argument count and exact payload shape; untrusted sender → `forbidden`, invalid input → `validation`. `update:check` accepts no arguments; `networking:configure-binary` rejects unknown keys, relative paths and malformed hashes; `networking:open-login` accepts provider id only.
- Preload remains standalone: `src/preload/index.ts` has only a comment mentioning `require(`; built `dist/preload/index.js` has the comment plus `const electron_1 = require("electron");` only. New namespaces use inline channel strings and type-only shared imports; 6 subscriptions (`servers:status-changed`, `servers:install-progress`, `servers:console-line`, `monitoring:snapshot`, `activity:changed`, `networking:status-changed`). E2E checks exact bridge key lists.
- Static checks: zero `shell: true` in `src`; zero `dangerouslySetInnerHTML`/`innerHTML`/`eval(` in `src/renderer/src`; no `console.*` logging in M9 modules; only one main-side `fetch` call site (`release-check.ts`) and one `spawn` call site (`playit-provider.ts`, argument array, `shell: false`).
- CSP, sandbox, contextIsolation, navigation/window blocking and `links:open` validation are unchanged from M6; the Partners page stays neutral/empty; no external content is loaded in the renderer (official pages open only in the user's browser); the update check's error/result text and Playit status/tunnel data render as React text nodes.

### 2.6 Logging, errors and secrets

Results:
- M9 adds no logging of Playit secrets, raw daemon logs, error messages or paths. IPC results/errors are `ok`/error code unions; networking snapshots contain only provider/status/tunnel/stat fields and validated login links. The fake-daemon integration test writes sentinel secret and log content and asserts snapshots/events never contain it or the `playit.toml` path.
- The update service returns only installed version, status, validated release metadata (tag/version/name/date) or an error code; no raw GitHub response bodies or stack traces cross IPC.
- No credentials, tokens or API keys were added to code, tests, logs, docs or commits. No telemetry/accounts/cloud components were added.

### 2.7 Dependency vulnerability audit

Commands run 2026-12-24 with project-local npm (read-only; no `npm audit fix`, no installs):

- `npm audit --omit=dev --json` → exit 0, **0 vulnerabilities** (0 info/low/moderate/high/critical; prod 4, dev 427, optional 51, total 430 as resolved by audit).
- `npm audit --json` → exit 1, **8 findings (0 info, 0 low, 7 moderate, 1 high, 0 critical)** in **8 vulnerable packages, all dev/build-only**:
  - High: `tar` (multiple advisories, range `<=8.0.1`, transitive via `electron-builder` toolchain).
  - Moderate: `minimatch` (via globparts amplification and `escape()` advisories, range `7.0.0 - 11.0.7`), `semver` (ReDoS in range parsing, range `7.0.0 - 7.8.5`), and dependent build-tool packages `electron-builder`, `app-builder-lib`, `@electron/universal`, `dmg-builder`, `electron-builder-squirrel-windows`.
  - Every path is in the `electron-builder@26.18.1` dev/build toolchain; none is in runtime dependencies or the packaged app. M7 baseline recorded 13 findings (1 High, 12 Moderate); the count changed from advisory database updates, not from dependency changes.
- `git diff --stat main..HEAD -- package.json package-lock.json` → empty; `package-lock.json` remains 430 entries (3 runtime + 427 dev). Accepted as build-tool-only risk and tracked in `RISKS.md` R-024; no `npm audit fix`, no overrides. Re-audit in M10 or when advisories change.

### 2.8 License audit and `THIRD-PARTY-NOTICES`

- Dependency inventory is unchanged since M7 (lockfile identical: 430 entries, 3 runtime + 427 dev; 403 installed Linux paths and license distribution recorded in `THIRD-PARTY-NOTICES`). No new package or license was added in M8–M9; the M8/M9 features use Node built-ins only.
- `THIRD-PARTY-NOTICES` has an M9 re-audit note: 0 runtime vulnerabilities, 8 dev/build-only findings, no `npm audit fix`.
- No third-party code is copied into M9 modules. The Playit.gg agent is not bundled or redistributed (Playit Terms §3.4; user downloads it from official sources); the Playit guides/Terms and GitHub releases are only opened in the user's browser; the update check reads public GitHub Releases API metadata only.

## 3. Findings and triage

| ID | Severity | Finding | Status | Evidence |
| --- | --- | --- | --- | --- |
| F-M9-01 | Low | Initial `isAllowedReleasePageUrl` accepted any single path segment after `/releases/tag/` (e.g. percent-encoded or non-semver text) as long as host/path shape matched. | **FIXED** | `release-check.ts` now extracts the tag segment and requires `isValidReleaseTag`; unit `update-check` rejects `%2e%2e` and invalid tags; IPC handler builds URL from constant + stored tag. |
| F-M9-02 | Low (defensive) | Design risk that daemon-supplied login links or paths could reach the renderer/logs. | **MITIGATED (by design)** | Strict `validatePlayitLoginUrl` in shared + main re-validation before `shell.openExternal`; parser discards `log` events, error messages and `secret_path`/`socket_path`; provider returns code-only errors; unit `networking-shared`/`playit-ipc`/`ipc` and fake-daemon integration sentinel checks. |
| F-M9-03 | Low (defensive) | Design risk that tampered or symlinked Playit binary could be started after selection. | **MITIGATED (by design)** | `openRegularFileNoFollow()` + stored SHA-256 (`binary.json`) + optional expected digest + re-verify before every start; integration `playit-provider` tamper/symlink/missing tests. Residual R-036 (no vendor Authenticode check). |
| R-M9-A | Accepted | GitHub unauthenticated Releases API rate limit (60/h per IP) / API unavailability. | **ACCEPTED** (owner Q4/Q5) | Manual-only check, honest `rate_limited`/`not_found`/`http`/`network`/`timeout`/`invalid_data`; R-035. |
| R-M9-B | Accepted | Real Windows Playit daemon/UI unverified on Linux; IPC v3 pinned; Bedrock NetherNet experimental with WaterdogPE not automated. | **ACCEPTED** (owner Q1/Q6/Q7) | Guided fallback, exact IPC version check, fake-daemon IPC v3 integration tests, §G Windows checklist; R-034. |
| R-M9-C | Accepted | Playit binary authenticity relies on user source + optional expected digest; no Authenticode verification; local secret/log files readable by local OS account. | **ACCEPTED** (owner Q2) | Hash record/re-verify before start, local-only fixed paths, never exposed to renderer/IPC/logs; R-036. |

No High or Medium open finding remains for M9. The accepted residuals are documented in `RISKS.md` (R-034–R-036).

## 4. Test and verification mapping

- Unit: `tests/unit/networking-shared.test.ts` (4), `playit-ipc.test.ts` (8), `update-check.test.ts` (10), updated `ipc.test.ts` (47 including 5 M9 handler tests), `external-links.test.ts` (4), `preload-contract.test.ts` (3).
- Integration: `tests/integration/playit-provider.test.ts` (9) uses real files and a real fake daemon child process speaking IPC v3 over stdio (binary hashing/symlink refusal, guided-only mode, start/login/tunnels/stats/stop, hash re-verification after tamper, wrong IPC version, malformed output, missing hello timeout, unexpected crash, kill fallback for stop-ignoring daemon, invalid login-link rejection, secret/log confinement sentinel assertions, shutdown); `tests/integration/update-check.test.ts` (1) uses the real official GitHub Releases API.
- E2E: updated `tests/e2e/app-shell.spec.ts` (real Networking page on Linux, About update panel with no result before click, exact preload key contract including `networking`/`update` namespaces) and new `tests/e2e/networking-update.spec.ts` (guided Linux networking setup, official links, Bedrock NetherNet/WaterdogPE explanation, no managed controls, manual update panel).
- Exact full verification command results are recorded in `STATUS.md` M9 Final Report.

## 5. Verification boundary

- All checks ran on Zorin OS 18.2 x64 under Xvfb with isolated temporary `XDG_CONFIG_HOME`/`APPDATA` (E2E) and temporary Playit base directories (integration); the owner's real config was not touched.
- Real Windows Playit daemon execution, Windows managed networking UI/file picker/login browser flow, Windows reparse-point behavior and real browser opening of login/release links are **NOT VERIFIED** on this Linux host; `docs/WINDOWS_MANUAL_VERIFICATION.md` §G is the required owner checklist.
- The Playit daemon itself is not included in tests; fake-daemon tests validate CubiDock's IPC v3 client and process handling only. Update check was tested against the real GitHub API (0 releases on 2026-12-24), not against a future release.
