import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function runScript(script: string, args: string[]): ReturnType<typeof spawnSync> {
  return spawnSync(process.execPath, [path.join(rootDir, 'scripts', script), ...args], {
    cwd: rootDir,
    encoding: 'utf8',
  });
}

async function withTempDir(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'cubidock-release-test-'));
  try {
    await run(directory);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function packageVersion(): Promise<string> {
  const pkg = JSON.parse(
    await readFile(path.join(rootDir, 'package.json'), 'utf8'),
  ) as { version: string };
  return pkg.version;
}

describe('M7 release tooling', () => {
  it('generates a valid multi-size ICO with original geometric icon data', async () => {
    await withTempDir(async (directory) => {
      const output = path.join(directory, 'icon.ico');
      const result = runScript('generate-icon.mjs', ['--output', output]);
      expect(result.status).toBe(0);
      const icon = await readFile(output);
      expect(icon.readUInt16LE(0)).toBe(0);
      expect(icon.readUInt16LE(2)).toBe(1);
      const count = icon.readUInt16LE(4);
      expect(count).toBe(7);
      const sizes: number[] = [];
      for (let index = 0; index < count; index += 1) {
        const base = 6 + index * 16;
        const rawWidth = icon[base] ?? 0;
        const rawHeight = icon[base + 1] ?? 0;
        const width = rawWidth === 0 ? 256 : rawWidth;
        const height = rawHeight === 0 ? 256 : rawHeight;
        expect(width).toBe(height);
        sizes.push(width);
        const bytes = icon.readUInt32LE(base + 8);
        const offset = icon.readUInt32LE(base + 12);
        expect(offset + bytes).toBeLessThanOrEqual(icon.length);
        if (width === 256) {
          expect(icon.subarray(offset, offset + 8).toString('hex')).toBe(
            '89504e470d0a1a0a',
          );
        }
      }
      expect(sizes).toEqual([16, 24, 32, 48, 64, 128, 256]);
    });
  });

  it('writes and verifies SHA256SUMS.txt and rejects a non-unsigned filename', async () => {
    await withTempDir(async (directory) => {
      const version = await packageVersion();
      const installerName = `CubiDock-${version}-windows-x64-unsigned-setup.exe`;
      const installerPath = path.join(directory, installerName);
      const payload = Buffer.from('synthetic unsigned installer payload for checksum test\n');
      await writeFile(installerPath, payload);
      const result = runScript('generate-checksums.mjs', ['--installer', installerPath]);
      expect(result.status).toBe(0);
      const expectedHash = createHash('sha256').update(payload).digest('hex');
      const checksums = await readFile(path.join(directory, 'SHA256SUMS.txt'), 'utf8');
      expect(checksums).toBe(`${expectedHash}  ${installerName}\n`);

      const wrongInstaller = path.join(directory, 'CubiDock-wrong-setup.exe');
      await writeFile(wrongInstaller, 'wrong name');
      const rejected = runScript('generate-checksums.mjs', ['--installer', wrongInstaller]);
      expect(rejected.status).not.toBe(0);
      expect(String(rejected.stderr)).toContain('installer filename must be');
    });
  });

  it('generates release notes clearly labeled UNSIGNED BUILD with no unresolved placeholders', async () => {
    await withTempDir(async (directory) => {
      const version = await packageVersion();
      const result = runScript('generate-release-notes.mjs', ['--output-dir', directory]);
      expect(result.status).toBe(0);
      const notesPath = path.join(
        directory,
        `CubiDock-${version}-UNSIGNED-RELEASE-NOTES.md`,
      );
      const notes = await readFile(notesPath, 'utf8');
      expect(notes).toContain(`# CubiDock ${version} — UNSIGNED BUILD`);
      expect(notes).toContain('**UNSIGNED BUILD.**');
      expect(notes).toContain(`CubiDock-${version}-windows-x64-unsigned-setup.exe`);
      expect(notes).toContain('SHA256SUMS.txt');
      expect(notes).toContain('not production-ready');
      expect(notes).not.toMatch(/\{\{[^}]+\}\}/);
    });
  });
});
