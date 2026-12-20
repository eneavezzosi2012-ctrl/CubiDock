import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`[cubidock] Checksum generation failed: ${message}`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

const args = process.argv.slice(2);
let installerArg = null;
let outputArg = null;
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--installer' || arg === '--output') {
    const next = args[index + 1];
    if (next === undefined) {
      fail(`Missing value for ${arg}`);
    }
    if (arg === '--installer') {
      installerArg = next;
    } else {
      outputArg = next;
    }
    index += 1;
  } else {
    fail(`Unknown argument: ${arg}`);
  }
}

async function hashFile(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
const expectedName = `CubiDock-${pkg.version}-windows-x64-unsigned-setup.exe`;
const installerPath =
  installerArg === null
    ? path.join(rootDir, 'release', expectedName)
    : path.resolve(process.cwd(), installerArg);
const installerName = path.basename(installerPath);
assert(
  installerName === expectedName,
  `installer filename must be "${expectedName}" (got "${installerName}")`,
);
let installerInfo;
try {
  installerInfo = await lstat(installerPath);
} catch {
  fail(`installer is missing: ${installerPath}`);
}
assert(
  installerInfo.isFile() && !installerInfo.isSymbolicLink(),
  `installer is not a regular file: ${installerPath}`,
);
assert(installerInfo.size > 0, 'installer is empty');

const outputPath =
  outputArg === null
    ? path.join(path.dirname(installerPath), 'SHA256SUMS.txt')
    : path.resolve(process.cwd(), outputArg);
const hash = await hashFile(installerPath);
const line = `${hash}  ${installerName}\n`;
await mkdir(path.dirname(outputPath), { recursive: true });
const temporaryPath = `${outputPath}.tmp-${String(process.pid)}`;
await writeFile(temporaryPath, line, 'utf8');
await rename(temporaryPath, outputPath);

const written = await readFile(outputPath, 'utf8');
assert(written === line, 'SHA256SUMS.txt content changed after write');
const parts = written.trimEnd().split('  ');
assert(parts.length === 2, 'SHA256SUMS.txt has an invalid line format');
assert(parts[0] === hash, 'SHA256SUMS.txt hash does not match computed hash');
assert(parts[1] === installerName, 'SHA256SUMS.txt filename does not match installer');
const verificationHash = await hashFile(installerPath);
assert(verificationHash === hash, 'installer changed while writing the checksum file');

console.log(`[cubidock] wrote and verified ${outputPath}`);
console.log(line.trimEnd());
