import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const REQUIRED_ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];
const SHIPPED_NOTICES = [
  { source: 'LICENSE', resource: 'LICENSE' },
  { source: 'THIRD-PARTY-NOTICES', resource: 'THIRD-PARTY-NOTICES' },
  {
    source: 'node_modules/electron/dist/LICENSES.chromium.html',
    resource: 'LICENSES.chromium.html',
  },
];

function fail(message) {
  console.error(`[cubidock] Package verification failed: ${message}`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function normalizeEntry(entry) {
  return entry.replaceAll('\\', '/').replace(/^\/+/, '');
}

function isForbiddenServerPath(entry) {
  const normalized = normalizeEntry(entry).toLowerCase();
  const segments = normalized.split('/').filter((segment) => segment.length > 0);
  const base = segments.at(-1) ?? '';
  if (
    base === 'server.jar' ||
    base.endsWith('.jar') ||
    base === 'eula.txt' ||
    base === 'server.properties' ||
    base === 'level.dat' ||
    base === 'level.dat_old' ||
    base === 'session.lock' ||
    base === 'ops.json' ||
    base === 'whitelist.json' ||
    /^banned-[^/]*\.json$/.test(base) ||
    base === 'bedrock_server' ||
    base === 'bedrock_server.exe' ||
    base === 'bedrock_server.pdb' ||
    base === 'bedrock_server_symbols.pdb' ||
    /^bedrock-server[^/]*\.zip$/.test(base) ||
    base.endsWith('.mca') ||
    base.endsWith('.mcr')
  ) {
    return true;
  }
  return segments.some(
    (segment) =>
      segment === 'world' ||
      segment === 'worlds' ||
      segment === 'mods' ||
      segment === 'plugins' ||
      segment === 'libraries' ||
      segment === 'bedrock-server' ||
      segment === 'bedrock_server',
  );
}

function sha256(contents) {
  return createHash('sha256').update(contents).digest('hex');
}

async function readRegularFile(filePath, label) {
  let info;
  try {
    info = await lstat(filePath);
  } catch {
    fail(`${label} is missing: ${filePath}`);
  }
  assert(info.isFile() && !info.isSymbolicLink(), `${label} is not a regular file: ${filePath}`);
  const contents = await readFile(filePath);
  assert(contents.length > 0, `${label} is empty: ${filePath}`);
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

async function verifySourceTree() {
  const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
  for (const relativePath of [
    'LICENSE',
    'THIRD-PARTY-NOTICES',
    'node_modules/electron/dist/LICENSES.chromium.html',
    'build/icon.ico',
    'scripts/generate-icon.mjs',
  ]) {
    await readRegularFile(path.join(rootDir, relativePath), relativePath);
  }
  validateIcon(await readFile(path.join(rootDir, 'build/icon.ico')));
  const notices = await readFile(path.join(rootDir, 'THIRD-PARTY-NOTICES'), 'utf8');
  for (const required of [
    'LICENSES.chromium.html',
    'electron-builder',
    'electron@45.7.0',
    'react-dom',
  ]) {
    assert(
      notices.includes(required),
      `THIRD-PARTY-NOTICES does not mention required item: ${required}`,
    );
  }
  assert(
    typeof pkg.version === 'string' && pkg.version.length > 0,
    'package.json version is missing',
  );

  let tracked;
  try {
    tracked = execFileSync(
      'git',
      ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
      { cwd: rootDir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
    );
  } catch (error) {
    fail(`cannot list repository files with git: ${error.message}`);
  }
  const files = tracked.split('\0').filter((entry) => entry.length > 0);
  const forbidden = files.filter(isForbiddenServerPath);
  assert(
    forbidden.length === 0,
    `Minecraft server files found in the source tree: ${forbidden.join(', ')}`,
  );
  const sourceJars = files.filter((entry) => entry.toLowerCase().endsWith('.jar'));
  assert(sourceJars.length === 0, `JAR files found in the source tree: ${sourceJars.join(', ')}`);

  console.log(
    `[cubidock] Source verification passed: ${files.length} repository files scanned; no Minecraft server files or JARs; required notices, Electron Chromium notices, icon and license files present.`,
  );
  console.log(
    '[cubidock] Packaged Windows application verification was NOT executed in --source mode.',
  );
}

async function walkNames(directory, prefix, results) {
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const relative = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(`${relative}/`);
      await walkNames(path.join(directory, entry.name), relative, results);
    } else {
      results.push(relative);
    }
  }
}

async function verifyPackagedDirectory(directory) {
  const target = path.resolve(process.cwd(), directory);
  let info;
  try {
    info = await lstat(target);
  } catch {
    fail(`packaged directory is missing: ${target}`);
  }
  assert(info.isDirectory() && !info.isSymbolicLink(), `not a directory: ${target}`);

  const exePath = path.join(target, 'CubiDock.exe');
  const exeContents = await readRegularFile(exePath, 'CubiDock.exe');
  assert(exeContents.length > 1024 * 1024, 'CubiDock.exe looks too small to be an Electron app');
  const resourcesDir = path.join(target, 'resources');
  const asarPath = path.join(resourcesDir, 'app.asar');
  await readRegularFile(asarPath, 'resources/app.asar');

  for (const notice of SHIPPED_NOTICES) {
    const sourcePath = path.join(rootDir, notice.source);
    const resourcePath = path.join(resourcesDir, notice.resource);
    const sourceContents = await readRegularFile(sourcePath, notice.source);
    const resourceContents = await readRegularFile(
      resourcePath,
      `packaged ${notice.resource}`,
    );
    assert(
      Buffer.compare(sourceContents, resourceContents) === 0,
      `packaged ${notice.resource} does not match the source file byte-for-byte`,
    );
    console.log(
      `[cubidock] Packaged ${notice.resource}: ${resourceContents.length} bytes, SHA-256 ${sha256(resourceContents)} (matches source)`,
    );
  }

  const asar = require('@electron/asar');
  const asarEntries = asar.listPackage(asarPath).map(normalizeEntry);
  const asarSet = new Set(asarEntries);
  for (const required of [
    'package.json',
    'dist/main/index.js',
    'dist/preload/index.js',
    'dist/renderer/index.html',
  ]) {
    assert(asarSet.has(required), `resources/app.asar is missing ${required}`);
  }
  const asarForbidden = asarEntries.filter(isForbiddenServerPath);
  assert(
    asarForbidden.length === 0,
    `Minecraft server files found inside app.asar: ${asarForbidden.join(', ')}`,
  );
  const forbiddenTopLevel = asarEntries.filter((entry) =>
    /^(tests|scripts|docs|build|release|\.github|\.agents)\//.test(entry),
  );
  assert(
    forbiddenTopLevel.length === 0,
    `unexpected development files found inside app.asar: ${forbiddenTopLevel.slice(0, 10).join(', ')}`,
  );
  const packagedJson = JSON.parse(
    asar.extractFile(asarPath, 'package.json').toString('utf8'),
  );
  assert(packagedJson.name === 'cubidock', 'app.asar package.json name is not cubidock');
  assert(
    packagedJson.main === 'dist/main/index.js',
    'app.asar package.json main entry is not dist/main/index.js',
  );

  const treeEntries = [];
  await walkNames(target, '', treeEntries);
  const treeForbidden = treeEntries.filter(isForbiddenServerPath);
  assert(
    treeForbidden.length === 0,
    `Minecraft server files found in the packaged tree: ${treeForbidden.join(', ')}`,
  );
  const jarFiles = treeEntries.filter((entry) => entry.toLowerCase().endsWith('.jar'));
  assert(jarFiles.length === 0, `JAR files found in the packaged tree: ${jarFiles.join(', ')}`);

  console.log(
    `[cubidock] Packaged application verification passed: ${target}`,
  );
  console.log(
    `[cubidock] app.asar has ${asarEntries.length} entries; no Minecraft server files, JARs or development folders; required notices and Electron Chromium notices verified.`,
  );
  if (process.platform !== 'win32') {
    console.log(
      '[cubidock] Authenticode signature verification is Windows-only and NOT VERIFIED on this host.',
    );
  }
}

const args = process.argv.slice(2);
let sourceMode = false;
let winUnpacked = null;
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--source') {
    sourceMode = true;
  } else if (arg === '--win-unpacked') {
    const next = args[index + 1];
    if (next === undefined) {
      fail('Missing value for --win-unpacked');
    }
    winUnpacked = next;
    index += 1;
  } else {
    fail(`Unknown argument: ${arg}`);
  }
}
if (sourceMode === (winUnpacked !== null)) {
  fail('Use exactly one of --source or --win-unpacked <directory>');
}
if (sourceMode) {
  await verifySourceTree();
} else {
  await verifyPackagedDirectory(winUnpacked);
}
