import { spawn } from 'node:child_process';
import { access, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const ARTIFACT_TEMPLATE = 'CubiDock-${version}-windows-x64-unsigned-setup.${ext}';
const REQUIRED_ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];

const args = process.argv.slice(2);
let checkOnly = false;
for (const arg of args) {
  if (arg === '--check') {
    checkOnly = true;
  } else {
    console.error(`[cubidock] Unknown argument: ${arg}`);
    process.exit(1);
  }
}

function fail(message) {
  console.error(`[cubidock] Packaging preflight failed: ${message}`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function requireRegularFile(relativePath, label) {
  const fullPath = path.join(rootDir, relativePath);
  let info;
  try {
    info = await stat(fullPath);
  } catch {
    fail(`${label} is missing: ${relativePath}`);
  }
  assert(info.isFile(), `${label} is not a regular file: ${relativePath}`);
  const contents = await readFile(fullPath);
  assert(contents.length > 0, `${label} is empty: ${relativePath}`);
  return contents;
}

function validateIcon(contents) {
  assert(contents.length >= 6, 'build/icon.ico is too small');
  assert(contents.readUInt16LE(0) === 0, 'icon reserved field is not 0');
  assert(contents.readUInt16LE(2) === 1, 'icon type is not 1');
  const count = contents.readUInt16LE(4);
  assert(count >= REQUIRED_ICON_SIZES.length, 'icon has too few sizes');
  const sizes = [];
  for (let index = 0; index < count; index += 1) {
    const base = 6 + index * 16;
    assert(base + 16 <= contents.length, 'icon directory is truncated');
    const width = contents[base] === 0 ? 256 : contents[base];
    const height = contents[base + 1] === 0 ? 256 : contents[base + 1];
    const bytes = contents.readUInt32LE(base + 8);
    const offset = contents.readUInt32LE(base + 12);
    assert(width === height, `icon entry ${width}x${height} is not square`);
    assert(
      offset >= 6 + count * 16 && offset + bytes <= contents.length,
      `icon entry ${width}x${height} is out of bounds`,
    );
    if (width === 256) {
      const signature = contents.subarray(offset, offset + 8).toString('hex');
      assert(
        signature === '89504e470d0a1a0a',
        '256px icon entry is not a PNG',
      );
    }
    sizes.push(width);
  }
  for (const size of REQUIRED_ICON_SIZES) {
    assert(sizes.includes(size), `icon is missing ${size}x${size}`);
  }
}

async function validateConfig(pkg) {
  const build = pkg.build;
  assert(build && typeof build === 'object', 'package.json build config is missing');
  assert(build.appId === 'com.cubidock.app', 'appId must be com.cubidock.app');
  assert(build.productName === 'CubiDock', 'productName must be CubiDock');
  assert(
    build.artifactName === ARTIFACT_TEMPLATE,
    'top-level artifactName must be the unsigned installer name',
  );
  assert(build.directories?.output === 'release', 'build output directory must be release');
  assert(build.asar === true, 'asar must be enabled');
  assert(!('publish' in build), 'publish config must not be set (local-only, no auto-publish)');
  assert(
    Array.isArray(build.files) &&
      build.files.includes('dist/**/*') &&
      build.files.includes('package.json'),
    'files must include dist/**/* and package.json',
  );
  assert(
    build.files.every((entry) => typeof entry === 'string'),
    'files entries must be strings',
  );
  assert(
    Array.isArray(build.extraResources) &&
      build.extraResources.length === 3,
    'extraResources must contain LICENSE, THIRD-PARTY-NOTICES and LICENSES.chromium.html',
  );
  const resources = new Map(
    build.extraResources.map((entry) => [entry.to, entry.from]),
  );
  assert(resources.get('LICENSE') === 'LICENSE', 'extraResources must ship LICENSE');
  assert(
    resources.get('THIRD-PARTY-NOTICES') === 'THIRD-PARTY-NOTICES',
    'extraResources must ship THIRD-PARTY-NOTICES',
  );
  assert(
    resources.get('LICENSES.chromium.html') ===
      'node_modules/electron/dist/LICENSES.chromium.html',
    'extraResources must ship Electron LICENSES.chromium.html',
  );
  assert(build.win?.icon === 'build/icon.ico', 'win.icon must be build/icon.ico');
  assert(
    build.win?.artifactName === ARTIFACT_TEMPLATE,
    'win.artifactName must be the unsigned installer name',
  );
  assert(
    build.win?.requestedExecutionLevel === 'asInvoker',
    'win.requestedExecutionLevel must be asInvoker',
  );
  const targets = build.win?.target;
  assert(Array.isArray(targets) && targets.length === 1, 'win target must be nsis x64 only');
  assert(targets[0]?.target === 'nsis', 'win target must be nsis');
  assert(
    Array.isArray(targets[0]?.arch) &&
      targets[0].arch.length === 1 &&
      targets[0].arch[0] === 'x64',
    'win target architecture must be x64 only',
  );
  const nsis = build.nsis;
  assert(nsis?.oneClick === false, 'nsis.oneClick must be false');
  assert(nsis?.perMachine === false, 'nsis.perMachine must be false');
  assert(nsis?.allowElevation === false, 'nsis.allowElevation must be false');
  assert(
    nsis?.allowToChangeInstallationDirectory === true,
    'nsis.allowToChangeInstallationDirectory must be true',
  );
  assert(nsis?.createDesktopShortcut === true, 'nsis.createDesktopShortcut must be true');
  assert(nsis?.createStartMenuShortcut === true, 'nsis.createStartMenuShortcut must be true');
  assert(nsis?.runAfterFinish === false, 'nsis.runAfterFinish must be false');
  assert(
    nsis?.deleteAppDataOnUninstall === false,
    'nsis.deleteAppDataOnUninstall must be false',
  );
  assert(nsis?.artifactName === ARTIFACT_TEMPLATE, 'nsis.artifactName must be the unsigned installer name');
  const builderPkg = JSON.parse(
    await readFile(path.join(rootDir, 'node_modules', 'electron-builder', 'package.json'), 'utf8'),
  );
  assert(builderPkg.version === '26.18.1', 'electron-builder must be exact 26.18.1');
  assert(builderPkg.license === 'MIT', 'electron-builder license expected MIT');
  return builderPkg;
}

async function preflight() {
  const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
  const builderPkg = await validateConfig(pkg);
  const requiredFiles = [
    ['dist/main/index.js', 'main build output'],
    ['dist/preload/index.js', 'preload build output'],
    ['dist/renderer/index.html', 'renderer build output'],
    ['LICENSE', 'project license'],
    ['THIRD-PARTY-NOTICES', 'third-party notices'],
    ['node_modules/electron/dist/LICENSES.chromium.html', 'Electron Chromium notices'],
  ];
  for (const [relativePath, label] of requiredFiles) {
    await requireRegularFile(relativePath, label);
  }
  validateIcon(await requireRegularFile('build/icon.ico', 'application icon'));
  console.log(
    `[cubidock] Packaging preflight passed: appId=${pkg.build.appId}, artifact=CubiDock-${pkg.version}-windows-x64-unsigned-setup.exe, electron-builder=${builderPkg.version}`,
  );
  console.log('[cubidock] UNSIGNED BUILD: no code signing certificate is configured.');
  return pkg;
}

function runBuilder(builderPkg) {
  const binField = builderPkg.bin;
  const relativeBin =
    typeof binField === 'string' ? binField : binField?.['electron-builder'];
  if (typeof relativeBin !== 'string') {
    fail('electron-builder package does not declare its CLI bin');
  }
  const cliPath = path.join(rootDir, 'node_modules', 'electron-builder', relativeBin);
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [cliPath, '--win', 'nsis', '--x64', '--publish', 'never'],
      {
        cwd: rootDir,
        stdio: 'inherit',
        env: {
          ...process.env,
          CSC_IDENTITY_AUTO_DISCOVERY: 'false',
        },
      },
    );
    child.on('error', (error) => {
      console.error(`[cubidock] Failed to start electron-builder: ${error.message}`);
      resolve(1);
    });
    child.on('exit', (code, signal) => {
      if (signal !== null) {
        console.error(`[cubidock] electron-builder stopped by signal ${signal}`);
        resolve(1);
        return;
      }
      resolve(code ?? 1);
    });
  });
}

if (checkOnly) {
  await preflight();
  console.log('[cubidock] --check did not run a Windows NSIS build.');
  if (process.platform !== 'win32') {
    console.log(
      `[cubidock] NOT VERIFIED on ${process.platform}: Windows NSIS build requires Windows (no Wine on this Linux host).`,
    );
  }
  process.exit(0);
}
if (process.platform !== 'win32') {
  fail(
    `Windows NSIS packaging requires Windows; current host is ${process.platform}. Use --check on non-Windows hosts.`,
  );
}
// Electron downloads its binary lazily on first require('electron'); this
// materializes node_modules/electron/dist/LICENSES.chromium.html before preflight
// and packaging, because a clean runner may not have the dist files yet.
require('electron');
if (!(await exists(path.join(rootDir, 'node_modules/electron/dist/LICENSES.chromium.html')))) {
  fail('Electron Chromium notices are still missing after materializing Electron');
}
const pkg = await preflight();
const builderPkg = await validateConfig(pkg);
const exitCode = await runBuilder(builderPkg);
if (exitCode !== 0) {
  console.error(`[cubidock] electron-builder failed with exit code ${String(exitCode)}`);
  process.exit(exitCode);
}
console.log(
  `[cubidock] Built UNSIGNED Windows x64 NSIS installer: release/CubiDock-${pkg.version}-windows-x64-unsigned-setup.exe`,
);
