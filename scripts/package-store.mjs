import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, lstat, readFile, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Microsoft Store AppX packaging preflight/build for CubiDock.
// The NSIS unsigned path (scripts/package-windows.mjs, win.target, artifactName)
// stays unchanged; this script only builds the appx target for Store review.
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const UNSIGNED_ARTIFACT_TEMPLATE = 'CubiDock-${version}-windows-x64-unsigned-setup.${ext}';
const STORE_ARTIFACT_TEMPLATE = 'CubiDock-${version}-windows-x64-store.appx';
const REQUIRED_ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];
const STORE_ASSETS = [
  { name: 'StoreLogo.png', width: 50, height: 50 },
  { name: 'Square44x44Logo.png', width: 44, height: 44 },
  { name: 'Square150x150Logo.png', width: 150, height: 150 },
  { name: 'Wide310x150Logo.png', width: 310, height: 150 },
  { name: 'SmallTile.png', width: 71, height: 71 },
  { name: 'LargeTile.png', width: 310, height: 310 },
];
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const args = process.argv.slice(2);
let checkOnly = false;
let requireDist = false;
for (const arg of args) {
  if (arg === '--check') {
    checkOnly = true;
  } else if (arg === '--require-dist') {
    requireDist = true;
  } else {
    console.error(`[cubidock] Unknown argument: ${arg}`);
    process.exit(1);
  }
}

function fail(message) {
  console.error(`[cubidock] Store packaging preflight failed: ${message}`);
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
      assert(signature === '89504e470d0a1a0a', '256px icon entry is not a PNG');
    }
    sizes.push(width);
  }
  for (const size of REQUIRED_ICON_SIZES) {
    assert(sizes.includes(size), `icon is missing ${size}x${size}`);
  }
}

function parsePngSize(contents, label) {
  assert(contents.length >= 33, `${label} is too small to be a PNG`);
  assert(contents.subarray(0, 8).equals(PNG_SIGNATURE), `${label} is not a PNG`);
  assert(contents.subarray(12, 16).toString('ascii') === 'IHDR', `${label} has no IHDR header`);
  return { width: contents.readUInt32BE(16), height: contents.readUInt32BE(20) };
}

async function validateStoreAssets() {
  for (const asset of STORE_ASSETS) {
    const relativePath = `build/appx/${asset.name}`;
    const info = await lstat(path.join(rootDir, relativePath));
    assert(
      info.isFile() && !info.isSymbolicLink(),
      `${relativePath} is not a regular file`,
    );
    const contents = await requireRegularFile(relativePath, `Store asset ${asset.name}`);
    const size = parsePngSize(contents, relativePath);
    assert(
      size.width === asset.width && size.height === asset.height,
      `${relativePath} must be ${asset.width}x${asset.height}, got ${size.width}x${size.height}`,
    );
    console.log(
      `[cubidock] Store asset ${asset.name}: ${size.width}x${size.height}, ${contents.length} bytes, SHA-256 ${createHash('sha256').update(contents).digest('hex')}`,
    );
  }
}

async function validateConfig(pkg) {
  const build = pkg.build;
  assert(build && typeof build === 'object', 'package.json build config is missing');
  assert(build.appId === 'com.cubidock.app', 'appId must be com.cubidock.app');
  assert(build.productName === 'CubiDock', 'productName must be CubiDock');
  assert(
    build.artifactName === UNSIGNED_ARTIFACT_TEMPLATE,
    'top-level artifactName must stay the unsigned installer name',
  );
  assert(build.directories?.output === 'release', 'build output directory must be release');
  assert(build.asar === true, 'asar must be enabled');
  assert(!('publish' in build), 'publish config must not be set (local-only, no auto-publish)');

  // The NSIS unsigned path must stay untouched.
  assert(build.win?.icon === 'build/icon.ico', 'win.icon must be build/icon.ico');
  assert(
    build.win?.artifactName === UNSIGNED_ARTIFACT_TEMPLATE,
    'win.artifactName must stay the unsigned installer name',
  );
  assert(
    build.win?.requestedExecutionLevel === 'asInvoker',
    'win.requestedExecutionLevel must be asInvoker',
  );
  const targets = build.win?.target;
  assert(Array.isArray(targets) && targets.length === 1, 'win target must stay nsis x64 only');
  assert(targets[0]?.target === 'nsis', 'win target must stay nsis');
  assert(
    Array.isArray(targets[0]?.arch) &&
      targets[0].arch.length === 1 &&
      targets[0].arch[0] === 'x64',
    'win target architecture must stay x64 only',
  );
  const nsis = build.nsis;
  assert(nsis?.artifactName === UNSIGNED_ARTIFACT_TEMPLATE, 'nsis.artifactName must stay the unsigned installer name');

  // Microsoft Store (Partner Center) identity values.
  const appx = build.appx;
  assert(appx && typeof appx === 'object', 'build.appx config is missing');
  assert(appx.identityName === 'CubiDock.CubiDock', 'appx.identityName must be CubiDock.CubiDock');
  assert(
    appx.publisher === 'CN=49AB26FD-49BE-4A13-9447-A35068DFB0B9',
    'appx.publisher must be the Partner Center publisher CN=49AB26FD-49BE-4A13-9447-A35068DFB0B9',
  );
  assert(
    appx.publisherDisplayName === 'CubiDock',
    'appx.publisherDisplayName must be exactly CubiDock',
  );
  assert(appx.displayName === 'CubiDock', 'appx.displayName must be CubiDock');
  assert(appx.applicationId === 'CubiDock', 'appx.applicationId must be CubiDock');
  assert(
    Array.isArray(appx.languages) &&
      appx.languages.length === 1 &&
      appx.languages[0] === 'en-US',
    'appx.languages must be exactly ["en-US"]',
  );
  assert(
    Array.isArray(appx.capabilities) &&
      appx.capabilities.length === 1 &&
      appx.capabilities[0] === 'runFullTrust',
    'appx.capabilities must be exactly ["runFullTrust"]',
  );
  assert(
    appx.artifactName === STORE_ARTIFACT_TEMPLATE,
    'appx.artifactName must be CubiDock-${version}-windows-x64-store.appx',
  );
  assert(
    /^[A-Za-z0-9.-]{3,50}$/.test(appx.identityName),
    'appx.identityName must be 3-50 characters [A-Za-z0-9.-]',
  );
  assert(
    /^([A-Za-z][A-Za-z0-9]*)(\.[A-Za-z][A-Za-z0-9]*)*$/.test(appx.applicationId),
    'appx.applicationId has an invalid format',
  );

  const builderPkg = JSON.parse(
    await readFile(path.join(rootDir, 'node_modules', 'electron-builder', 'package.json'), 'utf8'),
  );
  assert(builderPkg.version === '26.18.1', 'electron-builder must be exact 26.18.1');
  assert(builderPkg.license === 'MIT', 'electron-builder license expected MIT');
  return builderPkg;
}

async function preflight(requireDistFiles) {
  const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
  const builderPkg = await validateConfig(pkg);
  const requiredFiles = [
    ['LICENSE', 'project license'],
    ['THIRD-PARTY-NOTICES', 'third-party notices'],
  ];
  if (requireDistFiles) {
    // Build outputs and the Electron Chromium notices are only available after
    // npm run build and require('electron') (the real build always passes true).
    requiredFiles.unshift(
      ['dist/main/index.js', 'main build output'],
      ['dist/preload/index.js', 'preload build output'],
      ['dist/renderer/index.html', 'renderer build output'],
      ['node_modules/electron/dist/LICENSES.chromium.html', 'Electron Chromium notices'],
    );
  }
  for (const [relativePath, label] of requiredFiles) {
    await requireRegularFile(relativePath, label);
  }
  validateIcon(await requireRegularFile('build/icon.ico', 'application icon'));
  await validateStoreAssets();
  console.log(
    `[cubidock] Store packaging preflight passed: identityName=${pkg.build.appx.identityName}, publisher=${pkg.build.appx.publisher}, artifact=CubiDock-${pkg.version}-windows-x64-store.appx, electron-builder=${builderPkg.version}`,
  );
  console.log(
    '[cubidock] The appx is built unsigned for Microsoft Store submission; Partner Center re-signs certified packages. No Store submission has been made.',
  );
  console.log(
    '[cubidock] No Minecraft server files, Java, Bedrock or Playit binaries are bundled; users download them outside the package into user folders.',
  );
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
      [cliPath, '--win', 'appx', '--x64', '--publish', 'never'],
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
  await preflight(requireDist);
  if (!requireDist) {
    console.log(
      "[cubidock] --check did not require dist/ build outputs or node_modules/electron/dist/LICENSES.chromium.html (written by require('electron')); use --check --require-dist after npm run build and Electron materialization to verify them.",
    );
  }
  console.log('[cubidock] --check did not run a Windows AppX build.');
  if (process.platform !== 'win32') {
    console.log(
      `[cubidock] NOT VERIFIED on ${process.platform}: the AppX build requires Windows 10/11 with the Windows SDK makeappx tool (electron-builder AppX target is Windows/macOS only).`,
    );
  }
  process.exit(0);
}
if (process.platform !== 'win32') {
  fail(
    `Microsoft Store AppX packaging requires Windows 10/11; current host is ${process.platform}. Use --check on non-Windows hosts.`,
  );
}
require('electron');
if (!(await exists(path.join(rootDir, 'node_modules/electron/dist/LICENSES.chromium.html')))) {
  fail('Electron Chromium notices are still missing after materializing Electron');
}
const pkg = await preflight(true);
const builderPkg = await validateConfig(pkg);
const exitCode = await runBuilder(builderPkg);
if (exitCode !== 0) {
  console.error(`[cubidock] electron-builder failed with exit code ${String(exitCode)}`);
  process.exit(exitCode);
}
console.log(
  `[cubidock] Built Store AppX package: release/CubiDock-${pkg.version}-windows-x64-store.appx (not signed locally, not submitted to Partner Center).`,
);
console.log(
  '[cubidock] Partner Center acceptance and Windows 11 Store installation are NOT VERIFIED on this host.',
);
