# CubiDock — Clean Windows 10/11 x64 Manual Verification Checklist

Status: **§F and §G are PARTIAL on Windows 11 (2026-12-26 and 2026-12-31) and still NOT VERIFIED in full.** Reason: the development host is Linux without Wine or Windows, and no Bedrock download/execution steps were added to CI (owner Q9). The P0 items (§A–§D) were verified on Windows 11 x64 and in real GitHub Actions on 2026-12-20 (see `STATUS.md`). On 2026-12-26 the owner ran the published unsigned pre-release `v0.1.0` on real Windows 11 Pro `10.0.26200` x64: §F Bedrock `1.26.71.1` ZIP import, start, console `/help`, `Stop` button and Backups worked; Configuration and About → Check for updates worked (exact update-check text NOT CAPTURED); Smart App Control blocked the unsigned installer and SmartScreen warned. §G Playit selected the CLI `playit-windows-x86_64-signed.exe` instead of `playitd`. The `v0.1.1` patch fixed those findings. On 2026-12-31 the owner verified the published Microsoft Store 0.1.1 build on Windows 11: install and start without Smart App Control blocks, About hides "Check for updates" and shows "Updates are managed by Microsoft Store", and Settings saves the Light/Dark theme across restarts. With Playit `playitd` v2.1.1 (unsigned `playitd-windows-x86_64.exe`, SHA-256 `386ac5b8a10d21fa249f7a5698b14a1770266ef820eed7d84f687f1ea7324ed3`) the agent started, spoke IPC and showed `Agent status: Waiting for Playit login` and `Agent version: 2.1.1`, but no claim link appeared (fixed in `v0.1.2`; real Windows claim run still NOT VERIFIED). The `playit.toml` path / MSIX redirection on Windows 11 is NOT VERIFIED. Version 0.1.2 is not yet built or submitted to the Store. Every remaining item below must be checked and recorded on a clean real Windows 10 or Windows 11 x64 machine before a stable release.

Record the following with the results: Windows edition and build, machine/VM
details, tester, date, installer filename, installer SHA-256, and any defects.

## A. Artifact and signature checks

- [ ] Download the artifact matching the workflow: installer
      `CubiDock-0.1.2-windows-x64-unsigned-setup.exe`, `SHA256SUMS.txt`, and
      `CubiDock-0.1.2-UNSIGNED-RELEASE-NOTES.md`.
- [ ] Confirm the installer filename and release notes clearly show
      `unsigned` / `UNSIGNED BUILD`.
- [ ] In PowerShell, run
      `Get-FileHash .\CubiDock-0.1.2-windows-x64-unsigned-setup.exe -Algorithm SHA256`
      and confirm it matches the hash in `SHA256SUMS.txt` (also test
      `certutil -hashfile <installer> SHA256`).
- [ ] Run
      `Get-AuthenticodeSignature .\CubiDock-0.1.2-windows-x64-unsigned-setup.exe | Select-Object Status, StatusMessage`
      and confirm `Status` is `NotSigned`.
- [ ] Note SmartScreen behavior on launch (expected warning for an unsigned
      build). Do not claim the build is trusted or signed.

## B. Installer UI and per-user installation

- [ ] Run the installer as a normal user. Confirm it is an assisted installer
      (not one-click) and **no UAC / administrator elevation prompt** appears.
- [ ] Confirm the install directory is selectable; choose a custom path under
      the user profile (for example
      `C:\Users\<user>\AppData\Local\Programs\CubiDock`) and complete install.
- [ ] Confirm installation completes without an automatic CubiDock launch after
      the finish page (`runAfterFinish: false`).
- [ ] Confirm a Start Menu shortcut and a Desktop shortcut are created and use
      the original geometric CubiDock icon (not a Minecraft icon).
- [ ] Confirm the installed app icon on `CubiDock.exe` is the original geometric
      icon at multiple sizes (no blank or default Electron icon).
- [ ] Inspect the install directory:
  - [ ] `CubiDock.exe` exists.
  - [ ] `resources\app.asar` exists.
  - [ ] `resources\LICENSE`, `resources\THIRD-PARTY-NOTICES` and
        `resources\LICENSES.chromium.html` exist and are non-empty.
  - [ ] No Minecraft server files are present: no `server.jar`, no other
        `*.jar`, no `eula.txt`, no `server.properties`, no `world` folder, no
        `libraries` folder, no Bedrock server files.
- [ ] Run
      `Get-AuthenticodeSignature .\CubiDock.exe | Select-Object Status`
      in the install directory and confirm `Status` is `NotSigned`.

## C. Launch and P0 functional smoke test

- [ ] Launch CubiDock from the Start Menu shortcut. Confirm the window opens,
      title is `CubiDock`, Dashboard and all 8 sidebar items render, and no
      developer menu bar is shown by default.
- [ ] Switch Light/Dark theme, restart the app, and confirm the theme persists.
- [ ] Open Settings and confirm the help texts and defaults are usable on
      Windows (server/download directories use Windows paths).
- [ ] Create a Minecraft Java server with the 5-step wizard using a compatible
      installed Java runtime:
  - [ ] Edition shows Java selected by default; Minecraft Bedrock Dedicated Server is selectable on Windows x64 (see section F for the Bedrock flow).
  - [ ] Version list loads from the official Mojang manifest over HTTPS.
  - [ ] Validation works for name, directory, RAM, port and other fields.
  - [ ] EULA requires explicit acceptance before install.
  - [ ] Version JSON and `server.jar` are downloaded from official hosts and
        SHA-1 verified; install completes with files written under the chosen
        server directory.
- [ ] Start the server, wait for `running`, send a console command (`list`),
      stop gracefully via `Stop`, then restart and stop again. Check that the
      status reflects the real process.
- [ ] With the server running, quit CubiDock and confirm the Java process is
      stopped cleanly (Task Manager/`tasklist` shows no leftover Java process
      from that server directory).
- [ ] Open the Files tab: listing, editing/saving an allowed text file, and
      refusal of protected files work on Windows paths. Open Configuration,
      edit `server.properties`, save while stopped, and confirm the
      running-server save block.
- [ ] Create a backup while stopped, restore it with confirmation (automatic
      safety backup present), and delete a backup with confirmation.
- [ ] Dashboard system monitoring shows real data; per-server Windows process
      metrics and uptime may show `Unavailable` (documented limitation), never
      a fake zero. Player count shows `Unavailable` when stopped and real
      numbers only when running.
- [ ] Settings shows honest "not available yet" text (no controls) for
      notifications and log management, and the deferred defaults are not
      editable.
- [ ] Networking page shows the real page: no-admin note, official Playit
      links, Java TCP explanation, Bedrock NetherNet/WaterdogPE guidance, and
      guided setup on non-Windows or when unconfigured (no dummy controls). On
      Windows x64 with a selected binary, the managed controls appear (see
      section G). About page shows the CubiDock disclaimer, version and the
      manual update-check panel with no result before the first click.
- [ ] Delete a test server using remove-only, then another with delete-files
      requiring the exact typed name; confirm outside files remain intact.

## D. Uninstall and app-data preservation

- [ ] Before uninstalling, create a recognizable marker file in
      `%APPDATA%\CubiDock` (or rely on real `settings.json` / `servers.json`
      created by the app) and record its contents/hash.
- [ ] Uninstall from Windows Settings > Apps, or run `Uninstall CubiDock.exe /S`
      for a silent check. Ensure CubiDock is not running first.
- [ ] Confirm the installed app files (`CubiDock.exe`, `resources\app.asar`),
      the install directory files and the Start Menu/Desktop shortcuts are
      removed.
- [ ] Confirm `%APPDATA%\CubiDock` and the marker/settings/server data still
      exist and were not deleted (`deleteAppDataOnUninstall: false`).
- [ ] Reinstall over the preserved app data (optional) and confirm the app
      starts and still sees the previous data.
- [ ] If a silent install was tested, confirm `/S` and `/D=<path>` worked with a
      path containing `CubiDock` and no spaces.

## E. GitHub Actions and draft release verification

Status: the GitHub Actions P0 run (`checks` on `ubuntu-latest` and
`windows-package` on `windows-latest`) was verified on 2026-12-20 and ran green
for the merged code; M10 is pushed to `origin/main`. Only the draft-release
`v*` job is **NOT VERIFIED** until a `v0.1.0` tag is pushed. For the release
tag run:

- [ ] Confirm the Ubuntu `checks` job passes on the tagged commit: Node
      `24.24.0`, Java 25 Temurin, lint, typecheck, unit tests, integration
      tests with real Mojang network, build, real official-server E2E under
      Xvfb, and source package verification.
- [ ] Confirm the Windows `windows-package` job passes on the tagged commit:
      lint, typecheck, unit tests, build, packaging preflight, unsigned NSIS
      package, packaged verification, SHA-256 checksums, release notes,
      Authenticode `NotSigned` check, and silent install/launch/uninstall smoke
      test.
- [ ] Inspect every `uses:` line in `.github/workflows/ci.yml` and confirm each
      action is still pinned to the intended 40-character commit SHA.
- [ ] Download the workflow artifacts and confirm exact names:
      `CubiDock-0.1.2-windows-x64-unsigned-setup.exe`, `SHA256SUMS.txt`, and
      `CubiDock-0.1.2-UNSIGNED-RELEASE-NOTES.md`.
- [ ] Verify the downloaded installer SHA-256 against `SHA256SUMS.txt`, verify
      the release notes contain `UNSIGNED BUILD`, and verify Authenticode is
      `NotSigned`.
- [ ] On a test `v0.1.0` tag, confirm the draft release job uses
      `gh release create --draft`, creates a **draft** release only (never
      published), attaches the three files, and uses a title/notes that label
      the build `UNSIGNED BUILD`.
- [ ] Rerun the checks in sections A–D using the artifact produced by CI on a
      clean real Windows machine and update `STATUS.md` with exact commands and
      results.

## F. Bedrock Dedicated Server on Windows x64 (M8 — NOT VERIFIED)

Status: **PARTIAL** — on Windows 11 Pro `10.0.26200` x64 (2026-12-26, `v0.1.0`) ZIP import, start, console `/help`, `Stop` button and Backups worked for Bedrock `1.26.71.1`. The remaining checks below are **NOT VERIFIED** (this Linux host has no Wine/Windows, and BDS steps were not added to CI per owner Q9). Use a legitimate stable Bedrock
Dedicated Server ZIP downloaded manually from the official page; never commit
or bundle the ZIP or `bedrock_server.exe`.

- [ ] On Windows 10/11 x64, open Create Server. Confirm the Edition step shows
      Minecraft Java Edition selected by default and Minecraft Bedrock
      Dedicated Server selectable with the Windows x64 explanation.
- [ ] On a Linux desktop build (P2 preview or source dev run) confirm the
      Bedrock option is disabled and shows "Bedrock on Linux is planned for
      P2. It is not available in this version of CubiDock." On macOS confirm
      it shows "Minecraft Bedrock Dedicated Server does not support macOS."
- [ ] Download the official stable `bedrock-server-<version>.zip` manually from
      `https://www.minecraft.net/en-us/download/server/bedrock` (Preview is
      out of scope). Do not use undocumented endpoints or custom User-Agent
      workarounds.
- [ ] In the Bedrock Package step, confirm the three allowlisted link buttons
      open the official download page, Minecraft EULA and Microsoft Privacy
      Statement in the system browser. Confirm Next is blocked until the
      license checkbox is checked, a ZIP is selected, and an optional SHA-256
      is either empty or 64 hex characters.
- [ ] Negative import checks: try a non-ZIP file (rejected as invalid ZIP), a
      ZIP without `bedrock_server.exe` or `server.properties` (rejected,
      target folder cleaned up), a wrong optional SHA-256 (rejected, nothing
      unpacked), and a non-empty target directory (rejected, existing files
      untouched). Confirm no EULA/license bypass exists via forged IPC (main
      must return `license_required`).
- [ ] Configuration step: confirm default `server-port` 19132 and empty
      `server-udp-ports` (same as server port). Test single port, range
      `19132-19142`, and `public:local` such as `19132:19133`; confirm invalid
      values are rejected. Confirm legacy `server-portv6` in the template is
      preserved after import and after Configuration saves.
- [ ] Import the legitimate stable ZIP into a new or empty directory. Confirm
      import succeeds, the server appears in My Servers with edition
      "Minecraft Bedrock Dedicated Server", the local address shows the
      configured UDP port, and `server.properties` contains the chosen
      `server-port`, `server-udp-ports` (or commented optional), preserved
      `server-portv6` (if present), and other chosen values.
- [ ] Start the server from the wizard completion or My Servers. Confirm
      `bedrock_server.exe` starts directly on Windows with no Java process,
      status becomes `running`, and uptime starts counting. Stop it with Stop
      and confirm the process exits cleanly through `stop\n` on stdin (if it
      does not stop within the timeout, confirm the Windows tree termination
      fallback works). Confirm no leftover `bedrock_server.exe` after stop or
      app quit.
- [ ] Console: confirm Bedrock output appears, `list` (or a supported Bedrock
      command) reaches stdin, and Export log works.
- [ ] Files tab: confirm `bedrock_server.exe` and `server.properties` are
      protected (not editable/deletable), `backups/` stays protected, and
      `allowlist.json` and `permissions.json` are editable allowed JSON files.
- [ ] Configuration tab: edit Bedrock fields while stopped, save, confirm
      comments/unknown keys/order/CRLF are preserved; confirm saving is
      blocked while running or during a backup/restore; confirm a port below
      1024 shows a warning.
- [ ] Backups: create a backup while stopped; confirm it includes
      `worlds/<level-name>` plus `server.properties`, `allowlist.json`,
      `config/default/permissions.json` (and root `permissions.json` if
      present), and excludes `bedrock_server.exe`, `behavior_packs/`,
      `resource_packs/`, `definitions/`, `structures/`, `world_templates/`,
      `logs/` and `backups/`. Modify world/config, restore with confirmation,
      confirm safety backup, restored files and intact excluded files.
- [ ] Monitoring: while running, confirm Players shows `Unavailable` (never
      `0`), Windows process memory/CPU shows `Unavailable` per ADR-019, and
      uptime reflects the real running time. While stopped all show
      `Unavailable`.
- [ ] Activity shows server created/started/stopped/config saved/backup events
      for the Bedrock server; Open server directory works; delete server
      (remove-only and delete-files with exact name) works with no outside
      files touched.
- [ ] Record exact Windows edition/build, tester, date, BDS ZIP filename and
      user-computed SHA-256, and every pass/fail above in `STATUS.md` §M8
      owner verification. Until then Windows Bedrock execution/UI stays
      **NOT VERIFIED**.

## G. M9 networking (Playit.gg) and update check on Windows 10/11 x64 — PARTIAL (2026-12-26, 2026-12-31)

These checks require a real Windows 10/11 x64 machine, a Playit.gg account and
network access. On 2026-12-26 the owner used the Networking page and the About
update check on Windows 11 Pro `10.0.26200` x64 with the unsigned `v0.1.0`
pre-release: the Playit download link led to the Portable download
`playit-windows-x86_64-signed.exe` (SHA-256
`a39ce69272301b6a5b69b5e0d1bab0cf9348918864e8bd28f87352103908b47b`, the CLI
from `v2.1.0`, not `playitd`); `Start agent` showed `Error` and only
`binary.json` was created (no `playit.toml`, no `playitd.log`). The configuration
tab and About → Check for updates worked, but the exact update-check response
text was NOT captured. `v0.1.1` adds the official `playitReleases` link, the
exact daemon filename in the text, and the `wrong_binary` guard. On 2026-12-31
the owner tested the Microsoft Store 0.1.1 build with `playitd` v2.1.1 (unsigned
`playitd-windows-x86_64.exe`, SHA-256
`386ac5b8a10d21fa249f7a5698b14a1770266ef820eed7d84f687f1ea7324ed3`, distinct
from the recommended signed asset `playitd-windows-x86_64-signed.exe`, SHA-256
starting `7b39d362b045b929e93c52a389172...`): the agent started and showed
`Waiting for Playit login` and `Agent version: 2.1.1`, but no claim/login link
appeared because real playitd v2.1.1 returns an error from
`get_account_login_url` in `waiting_for_secret`. `v0.1.2` adds the official
claim flow (`https://playit.gg/claim/<code>`, `api.playit.gg/claim/setup` and
`claim/exchange`, `set_secret`). The following checks still need a real
`playitd` run with `v0.1.2` on Windows:

- [ ] Open Networking. Confirm the no-admin note, the official links (Playit
      tunnel dashboard, download, Java guide, Bedrock guide, Terms), the Java
      TCP explanation and the Bedrock NetherNet/WaterdogPE explanation are
      shown; confirm CubiDock makes no router/firewall change and shows no
      elevation prompt.
- [ ] Open GitHub Releases (the **Playit releases (GitHub)** button), click
      **"Show all assets"**, and download `playitd-windows-x86_64-signed.exe`
      (with the "d"; the daemon) yourself from the official Playit source
      (CubiDock never bundles or downloads it). Do not select
      `playit-windows-x86_64-signed.exe` (without the "d"): that is the CLI.
      Optionally paste the official release SHA-256 into the expected field.
- [ ] Use "Select Playit daemon executable…" and pick the downloaded file.
      Confirm the recorded SHA-256 matches `Get-FileHash -Algorithm SHA256`.
      Then select a symlink/reparse point or replace the file with a modified
      copy and confirm CubiDock refuses it (`binary_not_regular` or
      `binary_hash_mismatch`) and does not start it.
- [ ] Start the agent. Confirm no elevation prompt and status moves to "Waiting for
      Playit login". Confirm the page explains the claim flow around the
      "Open Playit login link" button, the browser does NOT open by itself, and
      clicking the button opens the browser at an official
      `https://playit.gg/claim/<10 hex>` address (no credentials, port, query or
      fragment). Confirm "Verify and save binary" is disabled while the agent is
      running. Daemon failures must show honest error text, never raw logs or
      `playit.toml` contents.
- [ ] Complete the Playit login/claim in the browser. Confirm CubiDock polls
      `https://api.playit.gg/claim/setup` and then `claim/exchange` and the
      agent moves to Starting/Running without showing or logging any secret.
      Simulate offline, rejection, timeout and invalid-data cases if feasible and
      confirm the coded error messages appear (no raw API body or secret).
- [ ] Confirm status becomes Running, tunnels/pending tunnels and traffic stats
      appear, and the tunnel address works for a Minecraft Java client (TCP).
      Simulate disconnection (stop the daemon or cut network) and confirm
      disconnect/error detection is shown.
- [ ] Stop the agent; confirm `playitd` exits and no leftover
      `playitd-windows-x86_64-signed.exe` process remains in Task Manager.
      Start again, then quit CubiDock and confirm the daemon process stops (no
      leftover process).
- [ ] Confirm the Playit data folder (on the Store/MSIX build, record the actual
      redirected path) contains `playit.toml`, `playitd.log` and `binary.json`;
      confirm the UI and logs never display `playit.toml` contents or raw daemon
      log lines. The `playit.toml` path and any MSIX redirection are **NOT
      VERIFIED** and must be recorded here without touching other Playit
      files/agents.
- [ ] Confirm in the Microsoft Store build that About hides "Check for updates"
      and shows "Updates are managed by Microsoft Store" (verified for Store
      0.1.1 on 2026-12-31; re-check for 0.1.2).
- [ ] If Windows Firewall shows a prompt (if any), confirm it is shown by
      Windows itself and CubiDock makes no silent firewall changes.
- [ ] About page: click "Check for updates". Confirm the installed version is
      shown and the result is honest (currently no published releases → "No
      stable release has been published yet"); confirm no download or install
      occurs. If a release exists, confirm "Open release page" opens the
      official GitHub release page for exactly that tag.
- [ ] Record exact Windows edition/build, tester, date, Playit agent version
      and SHA-256, and every pass/fail in `STATUS.md` §M9 owner verification.
      Until then M9 Windows behavior and real Playit daemon runs stay **NOT
      VERIFIED**.

## Recorded results

### 2026-12-31 — Windows 11, Microsoft Store build 0.1.1 (owner)
- Store 0.1.1 install and start without Smart App Control blocks: **VERIFIED**.
- Store 0.1.1 About hides "Check for updates" and shows "Updates are managed by Microsoft Store": **VERIFIED**.
- Store 0.1.1 Settings saves the Light/Dark theme after close and reopen: **VERIFIED**.
- Playit `playitd` v2.1.1 (`playitd-windows-x86_64.exe`, unsigned, SHA-256 `386ac5b8a10d21fa249f7a5698b14a1770266ef820eed7d84f687f1ea7324ed3`; distinct from signed `playitd-windows-x86_64-signed.exe` starting `7b39d362b045b929e93c52a389172...`): agent started, IPC worked and showed `Agent status: Waiting for Playit login` and `Agent version: 2.1.1`, but no claim/login link appeared. Fixed in `v0.1.2` with the official claim flow; real Windows re-test **NOT VERIFIED**.
- Playit `playit.toml` path / MSIX redirection: **NOT VERIFIED** (not inspected; do not touch other Playit files/agents).
- 0.1.2 build, Store submission and real Windows claim test: **NOT VERIFIED**.

### 2026-12-26 — Windows 11 Pro `10.0.26200` x64, released pre-release `v0.1.0` (unsigned)
- Installer SHA-256 `0036ABA53B0BFB5890100460A3F8A0EFD69A8E2089E0EB9C5AB42183DC04D429` verified on Linux and Windows; Authenticode `NotSigned`. Smart App Control blocked the unsigned installer; SmartScreen warned.
- Dashboard showed `Version 0.1.0`; Settings showed the honest "not available yet" texts.
- §F Bedrock `1.26.71.1`: ZIP import, start, console `/help`, `Stop` button (`Stopped` cleanly) and Backups worked.
- Console `stop` bug: Bedrock printed `Server stop requested.`, `Stopping server...`, `Quit correctly` and exited `code 0, signal null`, but CubiDock showed `Crashed` (`Server exited unexpectedly (code 0, signal null).`). Fixed in `v0.1.1`; Windows re-check pending.
- `level-name`: Bedrock default `level-name=Bedrock level` uses a space; Bedrock validation accepted it, Java validation rejected spaces. Fixed for Java in `v0.1.1`; Windows re-check pending.
- §G Playit: download page gave CLI `playit-windows-x86_64-signed.exe` (SHA-256 `a39ce69272301b6a5b69b5e0d1bab0cf9348918864e8bd28f87352103908b47b`, `v2.1.0`); `--version` returned `error: unexpected argument '--version' found`; `Start agent` showed `Error`; only `binary.json` present. Fixed UX/guard in `v0.1.1`; real `playitd` run pending.
- Configuration and About → Check for updates worked; exact update-check response text **NOT CAPTURED**.

No clean Windows 10/11 execution of the full section F or section G checklists has been performed yet; the remaining items stay **NOT VERIFIED**. Reason: **Linux development host without Wine/Windows; full Windows Bedrock checklist and real Windows Playit daemon not executed**. P0 verification results are recorded in `STATUS.md` ("P0 Windows and CI verification", 2026-12-20); the 2026-12-25 audit fix pass (Windows `scripts/dev.mjs` launch, `taskkill` daemon fallback) was not executed on Windows either.
