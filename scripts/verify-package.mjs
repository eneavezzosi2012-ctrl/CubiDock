import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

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

function isForbiddenStoreEntry(entry) {
  const normalized = normalizeEntry(entry).toLowerCase();
  const segments = normalized.split('/').filter((segment) => segment.length > 0);
  const base = segments.at(-1) ?? '';
  if (isForbiddenServerPath(entry)) {
    return true;
  }
  return (
    base.endsWith('.jar') ||
    base.startsWith('playit') ||
    base.includes('bedrock') ||
    segments.some((segment) => segment.startsWith('playit') || segment.includes('bedrock'))
  );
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

function readUInt64Safe(buffer, offset, label, field) {
  assert(offset + 8 <= buffer.length, `${label} is truncated while reading ${field}`);
  const value = buffer.readBigUInt64LE(offset);
  assert(
    value <= BigInt(Number.MAX_SAFE_INTEGER),
    `${label} ${field} is too large to verify safely`,
  );
  return Number(value);
}

function readZipEntries(contents, label) {
  assert(contents.length >= 22, `${label} is too small to be a ZIP archive`);
  let eocd = -1;
  const stop = Math.max(0, contents.length - 22 - 0xffff);
  for (let index = contents.length - 22; index >= stop; index -= 1) {
    if (contents.readUInt32LE(index) === 0x06054b50) {
      eocd = index;
      break;
    }
  }
  assert(eocd >= 0, `${label} is not a valid ZIP archive (no end of central directory)`);
  const eocdEntryCount = contents.readUInt16LE(eocd + 10);
  const eocdDirectorySize = contents.readUInt32LE(eocd + 12);
  const eocdDirectoryOffset = contents.readUInt32LE(eocd + 16);
  const hasZip64Locator =
    eocd >= 20 && contents.readUInt32LE(eocd - 20) === 0x07064b50;
  const usesZip64Sentinel =
    eocdEntryCount === 0xffff ||
    eocdDirectorySize === 0xffffffff ||
    eocdDirectoryOffset === 0xffffffff;
  assert(
    !usesZip64Sentinel || hasZip64Locator,
    `${label} uses ZIP64 fields without a ZIP64 end of central directory locator`,
  );
  let entryCount;
  let directorySize;
  let directoryOffset;
  if (hasZip64Locator) {
    const locator = eocd - 20;
    assert(
      contents.readUInt32LE(locator + 4) === 0 && contents.readUInt32LE(locator + 16) === 1,
      `${label} is a multi-disk ZIP archive, which this verifier does not support`,
    );
    const zip64EocdOffset = readUInt64Safe(contents, locator + 8, label, 'ZIP64 EOCD offset');
    assert(
      zip64EocdOffset + 56 <= contents.length &&
        contents.readUInt32LE(zip64EocdOffset) === 0x06064b50,
      `${label} has an invalid ZIP64 end of central directory record`,
    );
    const recordSize = readUInt64Safe(contents, zip64EocdOffset + 4, label, 'ZIP64 EOCD size');
    assert(
      recordSize >= 44 && zip64EocdOffset + 12 + recordSize <= eocd,
      `${label} has a ZIP64 end of central directory record out of bounds`,
    );
    assert(
      contents.readUInt32LE(zip64EocdOffset + 16) === 0 &&
        contents.readUInt32LE(zip64EocdOffset + 20) === 0,
      `${label} is a multi-disk ZIP archive, which this verifier does not support`,
    );
    const entriesOnDisk = readUInt64Safe(
      contents,
      zip64EocdOffset + 24,
      label,
      'ZIP64 entries on disk',
    );
    entryCount = readUInt64Safe(contents, zip64EocdOffset + 32, label, 'ZIP64 entry count');
    assert(
      entriesOnDisk === entryCount,
      `${label} is a multi-disk ZIP archive, which this verifier does not support`,
    );
    directorySize = readUInt64Safe(contents, zip64EocdOffset + 40, label, 'ZIP64 directory size');
    directoryOffset = readUInt64Safe(
      contents,
      zip64EocdOffset + 48,
      label,
      'ZIP64 directory offset',
    );
  } else {
    entryCount = eocdEntryCount;
    directorySize = eocdDirectorySize;
    directoryOffset = eocdDirectoryOffset;
  }
  assert(
    entryCount * 46 <= directorySize,
    `${label} has a central directory too small for its entry count`,
  );
  assert(
    directoryOffset + directorySize <= contents.length,
    `${label} has a central directory out of bounds`,
  );
  const entries = [];
  let offset = directoryOffset;
  for (let index = 0; index < entryCount; index += 1) {
    assert(
      offset + 46 <= directoryOffset + directorySize &&
        offset + 46 <= contents.length &&
        contents.readUInt32LE(offset) === 0x02014b50,
      `${label} has an invalid central directory entry at index ${index}`,
    );
    const method = contents.readUInt16LE(offset + 10);
    let compressedSize = contents.readUInt32LE(offset + 20);
    const uncompressedSize = contents.readUInt32LE(offset + 24);
    const nameLength = contents.readUInt16LE(offset + 28);
    const extraLength = contents.readUInt16LE(offset + 30);
    const commentLength = contents.readUInt16LE(offset + 32);
    let localOffset = contents.readUInt32LE(offset + 42);
    const nameStart = offset + 46;
    const extraStart = nameStart + nameLength;
    const extraEnd = extraStart + extraLength;
    const entryEnd = extraEnd + commentLength;
    assert(
      entryEnd <= directoryOffset + directorySize && entryEnd <= contents.length,
      `${label} has a central directory entry out of bounds at index ${index}`,
    );
    if (
      compressedSize === 0xffffffff ||
      uncompressedSize === 0xffffffff ||
      localOffset === 0xffffffff
    ) {
      let extraOffset = extraStart;
      let zip64Start = -1;
      let zip64End = -1;
      while (extraOffset < extraEnd) {
        assert(
          extraOffset + 4 <= extraEnd,
          `${label} has a truncated extra field at central directory index ${index}`,
        );
        const headerId = contents.readUInt16LE(extraOffset);
        const dataSize = contents.readUInt16LE(extraOffset + 2);
        const dataStart = extraOffset + 4;
        const dataEnd = dataStart + dataSize;
        assert(
          dataEnd <= extraEnd,
          `${label} has an extra field out of bounds at central directory index ${index}`,
        );
        if (headerId === 0x0001) {
          zip64Start = dataStart;
          zip64End = dataEnd;
          break;
        }
        extraOffset = dataEnd;
      }
      assert(
        zip64Start >= 0,
        `${label} central directory entry ${index} needs a ZIP64 extra field`,
      );
      let cursor = zip64Start;
      const takeField = (field) => {
        assert(
          cursor + 8 <= zip64End,
          `${label} ZIP64 extra field is too short for ${field} at central directory index ${index}`,
        );
        const value = readUInt64Safe(contents, cursor, label, `ZIP64 ${field}`);
        cursor += 8;
        return value;
      };
      if (uncompressedSize === 0xffffffff) {
        takeField('uncompressed size');
      }
      if (compressedSize === 0xffffffff) {
        compressedSize = takeField('compressed size');
      }
      if (localOffset === 0xffffffff) {
        localOffset = takeField('local header offset');
      }
    }
    const name = contents.subarray(nameStart, extraStart).toString('utf8');
    entries.push({
      name: normalizeEntry(name),
      method,
      compressedSize,
      localOffset,
    });
    offset = entryEnd;
  }
  const readEntry = (entry) => {
    const local = entry.localOffset;
    assert(
      local + 30 <= contents.length && contents.readUInt32LE(local) === 0x04034b50,
      `${label} has an invalid local file header for ${entry.name}`,
    );
    const localNameLength = contents.readUInt16LE(local + 26);
    const localExtraLength = contents.readUInt16LE(local + 28);
    const dataStart = local + 30 + localNameLength + localExtraLength;
    const dataEnd = dataStart + entry.compressedSize;
    assert(dataEnd <= contents.length, `${label} entry ${entry.name} is truncated`);
    const data = contents.subarray(dataStart, dataEnd);
    if (entry.method === 0) {
      return Buffer.from(data);
    }
    if (entry.method === 8) {
      try {
        return inflateRawSync(data);
      } catch (error) {
        fail(`${label} entry ${entry.name} could not be inflated: ${error.message}`);
      }
    }
    fail(`${label} entry ${entry.name} uses unsupported compression method ${String(entry.method)}`);
  };
  return {
    names: entries.map((entry) => entry.name),
    readEntry: (name) => {
      const entry = entries.find((item) => item.name === name);
      assert(entry !== undefined, `${label} is missing ${name}`);
      return readEntry(entry);
    },
  };
}

function xmlAttribute(tag, name) {
  const match = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return match === null ? null : match[1];
}

async function verifyAppx(appxPath) {
  const target = path.resolve(process.cwd(), appxPath);
  const contents = await readRegularFile(target, 'Store appx package');
  const zip = readZipEntries(contents, 'Store appx package');
  assert(
    zip.names.includes('AppxManifest.xml'),
    'Store appx package is missing AppxManifest.xml',
  );
  const manifest = zip.readEntry('AppxManifest.xml').toString('utf8');
  const identity = /<Identity\b[^>]*>/.exec(manifest);
  assert(identity !== null, 'AppxManifest.xml is missing the Identity element');
  assert(
    xmlAttribute(identity[0], 'Name') === 'CubiDock.CubiDock',
    'AppxManifest.xml Identity Name must be CubiDock.CubiDock',
  );
  assert(
    xmlAttribute(identity[0], 'Publisher') === 'CN=49AB26FD-49BE-4A13-9447-A35068DFB0B9',
    'AppxManifest.xml Identity Publisher must be CN=49AB26FD-49BE-4A13-9447-A35068DFB0B9',
  );
  assert(
    xmlAttribute(identity[0], 'ProcessorArchitecture') === 'x64',
    'AppxManifest.xml Identity ProcessorArchitecture must be x64',
  );
  const publisherDisplayName = /<PublisherDisplayName>([^<]*)<\/PublisherDisplayName>/.exec(manifest);
  assert(
    publisherDisplayName !== null && publisherDisplayName[1].trim() === 'CubiDock',
    'AppxManifest.xml PublisherDisplayName must be CubiDock',
  );
  const application = /<Application\b[^>]*>/.exec(manifest);
  assert(application !== null, 'AppxManifest.xml is missing the Application element');
  assert(
    xmlAttribute(application[0], 'Id') === 'CubiDock',
    'AppxManifest.xml Application Id must be CubiDock',
  );
  assert(
    /<(?:[A-Za-z0-9]+:)?Capability\b[^>]*\bName="runFullTrust"[^>]*(?:\/>|>\s*<\/(?:[A-Za-z0-9]+:)?Capability\s*>)/.test(
      manifest,
    ),
    'AppxManifest.xml must declare the runFullTrust capability',
  );
  const forbidden = zip.names.filter(isForbiddenStoreEntry);
  assert(
    forbidden.length === 0,
    `Minecraft/JAR/Bedrock/Playit files found inside the appx: ${forbidden.join(', ')}`,
  );
  console.log(
    `[cubidock] Store AppX verification passed: ${target} (${zip.names.length} entries, SHA-256 ${sha256(contents)}); Identity Name/Publisher/ProcessorArchitecture, PublisherDisplayName, Application Id and runFullTrust verified; no Minecraft/JAR/Bedrock/Playit files.`,
  );
  console.log(
    '[cubidock] Store upload acceptance, certification, Store re-signing and Windows 11 install are NOT VERIFIED by this check.',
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
let appxPath = null;
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--source') {
    sourceMode = true;
  } else if (arg === '--win-unpacked' || arg === '--appx') {
    const next = args[index + 1];
    if (next === undefined) {
      fail(`Missing value for ${arg}`);
    }
    if (arg === '--win-unpacked') {
      winUnpacked = next;
    } else {
      appxPath = next;
    }
    index += 1;
  } else {
    fail(`Unknown argument: ${arg}`);
  }
}
const modeCount = [sourceMode, winUnpacked !== null, appxPath !== null].filter(Boolean).length;
if (modeCount !== 1) {
  fail('Use exactly one of --source, --win-unpacked <directory> or --appx <file>');
}
if (sourceMode) {
  await verifySourceTree();
} else if (appxPath !== null) {
  await verifyAppx(appxPath);
} else {
  await verifyPackagedDirectory(winUnpacked);
}
