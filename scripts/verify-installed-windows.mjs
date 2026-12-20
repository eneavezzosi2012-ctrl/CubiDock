import { spawnSync } from 'node:child_process';
import {
  access,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

let tempRoot = null;
let markerPath = null;
let electronApp = null;
let appChild = null;

function fail(message) {
  throw new Error(message);
}

function check(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => {
    setTimeout(resolve, milliseconds);
  });
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(predicate, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) {
      return;
    }
    await sleep(500);
  }
  fail(`Timed out waiting for ${label}`);
}

function getAuthenticodeStatus(filePath) {
  const env = { ...process.env, CUBIDOCK_SIGNATURE_PATH: filePath };
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === 'psmodulepath') {
      delete env[key];
    }
  }
  const result = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      'try { Import-Module Microsoft.PowerShell.Security -ErrorAction Stop; (Get-AuthenticodeSignature -LiteralPath $env:CUBIDOCK_SIGNATURE_PATH).Status } catch { Write-Error $_; exit 1 }',
    ],
    {
      env,
      encoding: 'utf8',
      timeout: 60_000,
      windowsHide: true,
    },
  );
  if (result.error) {
    fail(`cannot run PowerShell Authenticode check: ${result.error.message}`);
  }
  if (result.status !== 0) {
    fail(`PowerShell Authenticode check failed: ${(result.stderr ?? '').trim()}`);
  }
  return (result.stdout ?? '').trim();
}

async function parseArgs() {
  const args = process.argv.slice(2);
  let installerArg = null;
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (arg === '--installer') {
      const next = args[index + 1];
      if (next === undefined) {
        fail('Missing value for --installer');
      }
      installerArg = next;
      index += 1;
    } else {
      fail(`Unknown argument: ${arg}`);
    }
  }
  check(installerArg !== null, 'Use --installer <path>');
  return path.resolve(process.cwd(), installerArg);
}

async function main() {
  if (process.platform !== 'win32') {
    fail(
      `Windows installed smoke test requires Windows; current host is ${process.platform} (NOT VERIFIED).`,
    );
  }
  const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
  const expectedInstaller = `CubiDock-${pkg.version}-windows-x64-unsigned-setup.exe`;
  const installerPath = await parseArgs();
  check(
    path.basename(installerPath) === expectedInstaller,
    `installer filename must be "${expectedInstaller}"`,
  );
  let installerInfo;
  try {
    installerInfo = await lstat(installerPath);
  } catch {
    fail(`installer is missing: ${installerPath}`);
  }
  check(
    installerInfo.isFile() && !installerInfo.isSymbolicLink(),
    'installer is not a regular file',
  );
  check(installerInfo.size > 1024 * 1024, 'installer looks too small to be a real build');

  const installerStatus = getAuthenticodeStatus(installerPath);
  check(
    installerStatus === 'NotSigned',
    `installer Authenticode status must be NotSigned (got "${installerStatus}")`,
  );
  console.log('[cubidock] Installer Authenticode status: NotSigned (expected for UNSIGNED BUILD)');

  tempRoot = await mkdtemp(path.join(os.tmpdir(), 'cubidock-m7-'));
  const installDir = path.join(tempRoot, 'CubiDock');
  check(!installDir.includes(' '), 'temporary install directory must not contain spaces');
  const exePath = path.join(installDir, 'CubiDock.exe');
  // Launching the installed app uses the real %APPDATA%\CubiDock profile.
  // This smoke test is intended for clean, ephemeral CI runners; avoid running
  // it blindly on a personal Windows profile.
  const appDataDir = path.join(
    process.env.APPDATA ?? path.join(os.homedir(), 'AppData', 'Roaming'),
    'CubiDock',
  );
  const markerName = `m7-uninstall-marker-${String(process.pid)}.txt`;
  const markerContent = `CubiDock M7 app-data preservation marker ${String(process.pid)}`;
  await mkdir(appDataDir, { recursive: true });
  markerPath = path.join(appDataDir, markerName);
  await writeFile(markerPath, markerContent, 'utf8');

  console.log(`[cubidock] Silent per-user install to ${installDir} ...`);
  const installResult = spawnSync(installerPath, ['/S', `/D=${installDir}`], {
    timeout: 300_000,
    windowsHide: true,
    stdio: 'inherit',
  });
  if (installResult.error) {
    fail(`installer failed to start: ${installResult.error.message}`);
  }
  check(
    installResult.status === 0,
    `silent install exited with status ${String(installResult.status)}`,
  );
  await waitFor(async () => exists(exePath), 60_000, 'installed CubiDock.exe');
  console.log('[cubidock] Silent install completed.');

  const verifyResult = spawnSync(
    process.execPath,
    [path.join(rootDir, 'scripts', 'verify-package.mjs'), '--win-unpacked', installDir],
    { cwd: rootDir, stdio: 'inherit', windowsHide: true },
  );
  if (verifyResult.error) {
    fail(`package verification could not start: ${verifyResult.error.message}`);
  }
  check(
    verifyResult.status === 0,
    `packaged application verification failed with status ${String(verifyResult.status)}`,
  );

  const installedStatus = getAuthenticodeStatus(exePath);
  check(
    installedStatus === 'NotSigned',
    `installed CubiDock.exe Authenticode status must be NotSigned (got "${installedStatus}")`,
  );
  console.log('[cubidock] Installed CubiDock.exe Authenticode status: NotSigned (expected)');

  const { _electron: electron } = require('@playwright/test');
  check(
    typeof electron?.launch === 'function',
    '@playwright/test does not expose _electron.launch',
  );
  console.log('[cubidock] Launching installed CubiDock.exe ...');
  electronApp = await electron.launch({
    executablePath: exePath,
    timeout: 60_000,
  });
  appChild = electronApp.process();
  const window = await electronApp.firstWindow({ timeout: 60_000 });
  await window.waitForLoadState('domcontentloaded');
  const title = await window.title();
  check(title.includes('CubiDock'), `unexpected installed window title: "${title}"`);
  const bodyText = await window.locator('body').innerText({ timeout: 30_000 });
  check(bodyText.includes('Dashboard'), 'installed app did not render the Dashboard navigation');
  console.log(`[cubidock] Installed app window ready: title="${title}"`);

  await electronApp.close();
  await waitFor(
    () => appChild.exitCode !== null || appChild.signalCode !== null,
    15_000,
    'installed app process to exit after close',
  );
  electronApp = null;
  appChild = null;

  const entries = await readdir(installDir, { withFileTypes: true });
  const uninstallers = entries.filter(
    (entry) => entry.isFile() && /^Uninstall .*\.exe$/i.test(entry.name),
  );
  check(
    uninstallers.length === 1,
    `expected one Uninstall *.exe in ${installDir}, found ${String(uninstallers.length)}`,
  );
  const uninstallerPath = path.join(installDir, uninstallers[0].name);
  console.log(`[cubidock] Silent uninstall with ${uninstallers[0].name} ...`);
  const uninstallResult = spawnSync(uninstallerPath, ['/S'], {
    timeout: 300_000,
    windowsHide: true,
    stdio: 'inherit',
  });
  if (uninstallResult.error) {
    fail(`uninstaller failed to start: ${uninstallResult.error.message}`);
  }
  check(
    uninstallResult.status === 0,
    `silent uninstall exited with status ${String(uninstallResult.status)}`,
  );
  await waitFor(
    async () =>
      !(await exists(exePath)) &&
      !(await exists(path.join(installDir, 'resources', 'app.asar'))),
    120_000,
    'silent uninstall to remove installed app files',
  );
  await waitFor(
    async () => !(await exists(uninstallerPath)),
    30_000,
    'uninstaller executable to remove itself',
  );
  if (await exists(installDir)) {
    const remaining = await readdir(installDir);
    check(
      remaining.length === 0,
      `install directory still contains files after uninstall: ${remaining.join(', ')}`,
    );
  }

  const preserved = await readFile(markerPath, 'utf8');
  check(
    preserved === markerContent,
    'uninstall deleted or changed CubiDock app data (deleteAppDataOnUninstall must stay false)',
  );
  console.log('[cubidock] Silent uninstall removed app files and preserved app data marker.');
  console.log(
    '[cubidock] Windows installed smoke test passed (NotSigned, silent install, launch, silent uninstall, app data preserved).',
  );
}

let exitCode = 0;
try {
  await main();
} catch (error) {
  console.error(
    `[cubidock] Windows installed smoke test failed: ${error instanceof Error ? error.message : String(error)}`,
  );
  exitCode = 1;
} finally {
  if (electronApp !== null) {
    try {
      await electronApp.close();
    } catch {
      // Ignore cleanup errors after a failed test.
    }
  }
  if (appChild !== null && appChild.exitCode === null && appChild.signalCode === null) {
    spawnSync('taskkill', ['/pid', String(appChild.pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  }
  if (markerPath !== null) {
    try {
      await rm(markerPath, { force: true });
    } catch {
      // Ignore cleanup errors.
    }
  }
  if (tempRoot !== null) {
    try {
      await rm(tempRoot, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors.
    }
  }
}
process.exit(exitCode);
