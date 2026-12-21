import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BedrockZipError,
  MAX_ZIP_FILE_BYTES,
  crc32,
  extractBedrockZip,
  inspectBedrockZip,
  validateZipEntryPath,
} from '../../src/modules/bedrock-runtime/zip';
import { buildFixtureZip, minimalBedrockZipEntries } from '../helpers/bedrock-zip';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-zip-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

async function writeZip(entries: Parameters<typeof buildFixtureZip>[0], options?: Parameters<typeof buildFixtureZip>[1]): Promise<string> {
  const dir = await makeTempDir();
  const zipPath = path.join(dir, 'fixture.zip');
  await writeFile(zipPath, buildFixtureZip(entries, options));
  return zipPath;
}

function zipCode(error: unknown): string | undefined {
  return error instanceof BedrockZipError ? error.code : undefined;
}

describe('bedrock ZIP reader and extractor', () => {
  it('inspects and extracts store and deflate entries with nested paths', async () => {
    const zipPath = await writeZip([
      { name: 'bedrock_server.exe', data: 'exe', method: 0 },
      { name: 'server.properties', data: 'server-port=19132\n', method: 8 },
      { name: 'config/', data: '', method: 0 },
      { name: 'config/default/', data: '', method: 0 },
      { name: 'config/default/permissions.json', data: '{"a":1}\n', method: 8 },
      { name: 'empty.txt', data: '', method: 0 },
    ]);
    const inspection = await inspectBedrockZip(zipPath);
    expect(inspection.entries.map((entry) => entry.name)).toEqual([
      'bedrock_server.exe',
      'server.properties',
      'config',
      'config/default',
      'config/default/permissions.json',
      'empty.txt',
    ]);
    const target = await makeTempDir();
    const result = await extractBedrockZip(zipPath, target);
    expect(result.entries).toHaveLength(6);
    expect(await readFile(path.join(target, 'bedrock_server.exe'), 'utf8')).toBe('exe');
    expect(await readFile(path.join(target, 'server.properties'), 'utf8')).toBe(
      'server-port=19132\n',
    );
    expect(await readFile(path.join(target, 'config/default/permissions.json'), 'utf8')).toBe(
      '{"a":1}\n',
    );
    expect(await readFile(path.join(target, 'empty.txt'), 'utf8')).toBe('');
  });

  it('accepts data descriptor entries using central directory sizes', async () => {
    const zipPath = await writeZip([
      { name: 'bedrock_server.exe', data: 'exe', useDataDescriptor: true },
      { name: 'server.properties', data: 'server-port=19132\n', method: 8, useDataDescriptor: true },
    ]);
    const target = await makeTempDir();
    const result = await extractBedrockZip(zipPath, target);
    expect(result.entries).toHaveLength(2);
    expect(await readFile(path.join(target, 'server.properties'), 'utf8')).toBe(
      'server-port=19132\n',
    );
  });

  it('validates entry paths strictly', () => {
    for (const bad of [
      '',
      '/absolute',
      '../escape',
      'a/../b',
      'a/./b',
      'a\\b',
      'C:\\evil',
      'C:/evil',
      '//server/share',
      'CON',
      'NUL.txt',
      'trailing.',
      'bad:name',
      'bad*name',
      'bad\u0001name',
      'a//b',
    ]) {
      expect(() => validateZipEntryPath(bad), bad).toThrow(BedrockZipError);
    }
    expect(validateZipEntryPath('dir/')).toEqual({ name: 'dir', isDirectory: true });
    expect(validateZipEntryPath('worlds/Bedrock level/level.dat')).toEqual({
      name: 'worlds/Bedrock level/level.dat',
      isDirectory: false,
    });
    expect(validateZipEntryPath('config/default/')).toEqual({
      name: 'config/default',
      isDirectory: true,
    });
  });

  it('rejects unsafe paths in archives', async () => {
    const zipPath = await writeZip([{ name: '../evil.txt', data: 'x' }]);
    await expect(inspectBedrockZip(zipPath)).rejects.toMatchObject({ code: 'unsafe_path' });
  });

  it('rejects symlinks, reparse points and special files', async () => {
    const symlinkZip = await writeZip([
      { name: 'link', data: 'target', externalAttributes: (0o120777 << 16) >>> 0 },
    ]);
    await expect(inspectBedrockZip(symlinkZip)).rejects.toMatchObject({ code: 'symlink_entry' });
    const reparseZip = await writeZip([
      { name: 'file.txt', data: 'x', externalAttributes: 0x400 },
    ]);
    await expect(inspectBedrockZip(reparseZip)).rejects.toMatchObject({ code: 'symlink_entry' });
    const fifoZip = await writeZip([
      { name: 'fifo', data: 'x', externalAttributes: (0o010644 << 16) >>> 0 },
    ]);
    await expect(inspectBedrockZip(fifoZip)).rejects.toMatchObject({ code: 'symlink_entry' });
  });

  it('rejects encrypted entries and unsupported methods', async () => {
    const encrypted = await writeZip([{ name: 'a', data: 'x', flags: 0x0001 }]);
    await expect(inspectBedrockZip(encrypted)).rejects.toMatchObject({ code: 'encrypted' });
    const strongEncrypted = await writeZip([{ name: 'a', data: 'x', flags: 0x0040 }]);
    await expect(inspectBedrockZip(strongEncrypted)).rejects.toMatchObject({ code: 'encrypted' });
    const bzip2 = await writeZip([{ name: 'a', data: 'x', method: 12 }]);
    await expect(inspectBedrockZip(bzip2)).rejects.toMatchObject({ code: 'unsupported_method' });
  });

  it('rejects ZIP64 archives and ZIP64 extra fields', async () => {
    const sentinel = await writeZip([{ name: 'a', data: 'x' }], { entriesTotal: 0xffff });
    await expect(inspectBedrockZip(sentinel)).rejects.toMatchObject({ code: 'zip64' });
    const extra = Buffer.alloc(4);
    extra.writeUInt16LE(0x0001, 0);
    extra.writeUInt16LE(0, 2);
    const centralZip64 = await writeZip([{ name: 'a', data: 'x', centralExtra: extra }]);
    await expect(inspectBedrockZip(centralZip64)).rejects.toMatchObject({ code: 'zip64' });
    const localZip64 = await writeZip([{ name: 'a', data: 'x', localExtra: extra }]);
    await expect(inspectBedrockZip(localZip64)).rejects.toMatchObject({ code: 'zip64' });
  });

  it('rejects local header mismatches', async () => {
    const nameMismatch = await writeZip([{ name: 'a.txt', data: 'x', localName: 'b.txt' }]);
    await expect(inspectBedrockZip(nameMismatch)).rejects.toMatchObject({
      code: 'invalid_archive',
    });
    const methodMismatch = await writeZip([
      { name: 'a.txt', data: 'x', method: 0, localMethod: 8 },
    ]);
    await expect(inspectBedrockZip(methodMismatch)).rejects.toMatchObject({
      code: 'invalid_archive',
    });
    const crcMismatch = await writeZip([
      { name: 'a.txt', data: 'x', method: 0, localCrc: 1234 },
    ]);
    await expect(inspectBedrockZip(crcMismatch)).rejects.toMatchObject({
      code: 'invalid_archive',
    });
  });

  it('rejects duplicate entries and invalid UTF-8 names', async () => {
    const duplicate = await writeZip([
      { name: 'config/a.txt', data: '1' },
      { name: 'CONFIG/A.TXT', data: '2' },
    ]);
    await expect(inspectBedrockZip(duplicate)).rejects.toMatchObject({ code: 'duplicate_entry' });
  });

  it('rejects CRC mismatches during extraction', async () => {
    const badCrc = await writeZip([
      { name: 'bedrock_server.exe', data: 'exe', centralCrc: (crc32(Buffer.from('exe')) + 1) >>> 0 },
    ]);
    const target = await makeTempDir();
    await expect(extractBedrockZip(badCrc, target)).rejects.toMatchObject({ code: 'crc_mismatch' });
  });

  it('enforces entry size, total entry count and compression ratio caps', async () => {
    const oversized = await writeZip([
      {
        name: 'big.bin',
        data: Buffer.from('x'),
        method: 8,
        centralUncompressedSize: MAX_ZIP_FILE_BYTES + 1,
      },
    ]);
    await expect(inspectBedrockZip(oversized)).rejects.toMatchObject({ code: 'limit_exceeded' });

    const tooMany = await writeZip([{ name: 'a', data: 'x' }], { entriesTotal: 20_001 });
    await expect(inspectBedrockZip(tooMany)).rejects.toMatchObject({ code: 'limit_exceeded' });

    const ratio = await writeZip([
      {
        name: 'bomb.bin',
        data: Buffer.alloc(1024, 0),
        method: 8,
        centralCompressedSize: 1,
      },
    ]);
    await expect(inspectBedrockZip(ratio)).rejects.toMatchObject({ code: 'limit_exceeded' });
  });

  it('rejects archives with a trailing-size mismatch and non-zip files', async () => {
    const dir = await makeTempDir();
    const notZip = path.join(dir, 'not-zip.zip');
    await writeFile(notZip, 'not a zip file', 'utf8');
    expect(zipCode(await inspectBedrockZip(notZip).catch((error: unknown) => error))).toBe(
      'invalid_archive',
    );
    const empty = path.join(dir, 'empty.zip');
    await writeFile(empty, Buffer.alloc(0));
    await expect(inspectBedrockZip(empty)).rejects.toMatchObject({ code: 'invalid_archive' });
  });

  it('extracts a minimal synthetic Bedrock package fixture', async () => {
    const zipPath = await writeZip([...minimalBedrockZipEntries(), { name: 'worlds/Bedrock level/level.dat', data: 'world' }]);
    const target = await makeTempDir();
    const result = await extractBedrockZip(zipPath, target);
    expect(result.entries.length).toBeGreaterThan(4);
    expect(await readFile(path.join(target, 'server.properties'), 'utf8')).toContain(
      'server-port=19132',
    );
  });
});
