# CubiDock — Clean Windows 10/11 x64 Manual Verification Checklist

Status: **NOT VERIFIED**. Reason: no GitHub remote is configured, GitHub
Actions has not been executed, and the development host is Linux without Wine
or Windows. Every item below must be executed and recorded on a clean real
Windows 10 or Windows 11 x64 machine before release or `m7-done` closure.

Record the following with the results: Windows edition and build, machine/VM
details, tester, date, installer filename, installer SHA-256, and any defects.

## A. Artifact and signature checks

- [ ] Download the artifact matching the workflow: installer
      `CubiDock-0.1.0-windows-x64-unsigned-setup.exe`, `SHA256SUMS.txt`, and
      `CubiDock-0.1.0-UNSIGNED-RELEASE-NOTES.md`.
- [ ] Confirm the installer filename and release notes clearly show
      `unsigned` / `UNSIGNED BUILD`.
- [ ] In PowerShell, run
      `Get-FileHash .\CubiDock-0.1.0-windows-x64-unsigned-setup.exe -Algorithm SHA256`
      and confirm it matches the hash in `SHA256SUMS.txt` (also test
      `certutil -hashfile <installer> SHA256`).
- [ ] Run
      `Get-AuthenticodeSignature .\CubiDock-0.1.0-windows-x64-unsigned-setup.exe | Select-Object Status, StatusMessage`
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
  - [ ] Edition shows Bedrock disabled with explanation.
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
- [ ] Networking page shows the honest "not available yet" placeholder (no
      dummy controls). About page shows the CubiDock disclaimer.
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

## E. GitHub Actions and draft release verification (after a remote is authorized)

Status: **NOT VERIFIED** — no git remote configured; nothing pushed; workflow
never executed. When the owner authorizes a remote/push and a `v*` tag:

- [ ] Push the branch/commit and confirm the Ubuntu job passes: Node `24.24.0`,
      Java 25 Temurin, lint, typecheck, unit tests, integration tests with real
      Mojang network, build, real official-server E2E under Xvfb, and source
      package verification.
- [ ] Confirm the Windows job passes: lint, typecheck, unit tests, build,
      packaging preflight, unsigned NSIS package, packaged verification,
      SHA-256 checksums, release notes, Authenticode `NotSigned` check, and
      silent install/launch/uninstall smoke test.
- [ ] Inspect every `uses:` line in `.github/workflows/ci.yml` and confirm each
      action is still pinned to the intended 40-character commit SHA.
- [ ] Download the workflow artifacts and confirm exact names:
      `CubiDock-0.1.0-windows-x64-unsigned-setup.exe`, `SHA256SUMS.txt`, and
      `CubiDock-0.1.0-UNSIGNED-RELEASE-NOTES.md`.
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

## Recorded results

No clean Windows 10/11 execution has been performed yet. All items above are
**NOT VERIFIED**. Reason: **no git remote configured; GitHub Actions not
executed; Linux host without Wine**.
