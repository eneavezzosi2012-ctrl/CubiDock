import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function fail(message) {
  console.error(`[cubidock] Release notes generation failed: ${message}`);
  process.exit(1);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

const args = process.argv.slice(2);
let outputDir = path.join(rootDir, 'release');
for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === '--output-dir') {
    const next = args[index + 1];
    if (next === undefined) {
      fail('Missing value for --output-dir');
    }
    outputDir = path.resolve(process.cwd(), next);
    index += 1;
  } else {
    fail(`Unknown argument: ${arg}`);
  }
}

const pkg = JSON.parse(await readFile(path.join(rootDir, 'package.json'), 'utf8'));
assert(
  typeof pkg.version === 'string' && pkg.version.length > 0,
  'package.json version is missing',
);
const version = pkg.version;
const installerName = `CubiDock-${version}-windows-x64-unsigned-setup.exe`;
const checksumFile = 'SHA256SUMS.txt';
const templatePath = path.join(rootDir, 'docs', 'RELEASE_NOTES_TEMPLATE.md');
const template = await readFile(templatePath, 'utf8');
assert(
  template.includes('UNSIGNED BUILD'),
  'release notes template must contain the UNSIGNED BUILD label',
);
assert(
  template.includes('{{VERSION}}') &&
    template.includes('{{INSTALLER_NAME}}') &&
    template.includes('{{CHECKSUM_FILE}}'),
  'release notes template is missing required placeholders',
);

const notes = template
  .replaceAll('{{VERSION}}', version)
  .replaceAll('{{INSTALLER_NAME}}', installerName)
  .replaceAll('{{CHECKSUM_FILE}}', checksumFile);
assert(!/\{\{[^}]+\}\}/.test(notes), 'release notes still contain unresolved placeholders');
assert(notes.includes('UNSIGNED BUILD'), 'generated release notes lack UNSIGNED BUILD');

await mkdir(outputDir, { recursive: true });
const outputPath = path.join(
  outputDir,
  `CubiDock-${version}-UNSIGNED-RELEASE-NOTES.md`,
);
await writeFile(outputPath, notes.endsWith('\n') ? notes : `${notes}\n`, 'utf8');
console.log(`[cubidock] wrote ${outputPath} (UNSIGNED BUILD release notes)`);
