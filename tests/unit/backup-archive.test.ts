import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdir, mkdtemp, readFile, readdir, readlink, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ArchiveError,
  extractBackupArchive,
  hashFileSha256,
  readBackupManifest,
  readTarGzArchive,
  scanBackupSourceFile,
  validateArchivePath,
  verifyBackupArchive,
  writeTarGzArchive,
  type ArchiveSourceEntry,
} from '../../src/modules/backups/archive';
import type { BackupManifestV1 } from '../../src/shared/backups';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-archive-'));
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

function sha256HexOf(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function rawHeader(options: {
  name: string;
  typeflag: string;
  size: number;
  linkname?: string;
}): Buffer {
  const block = Buffer.alloc(512, 0);
  block.write(options.name, 0, 100, 'utf8');
  block.write('0000644\0', 100, 'ascii');
  block.write('0000000\0', 108, 'ascii');
  block.write('0000000\0', 116, 'ascii');
  block.write(`${options.size.toString(8).padStart(11, '0')}\0`, 124, 'ascii');
  block.write('00000000000\0', 136, 'ascii');
  block.write('        ', 148, 8, 'ascii');
  block.write(options.typeflag, 156, 1, 'ascii');
  block.write(options.linkname ?? '', 157, 100, 'utf8');
  block.write('ustar', 257, 5, 'ascii');
  block[262] = 0;
  block.write('00', 263, 2, 'ascii');
  let sum = 0;
  for (const byte of block) {
    sum += byte;
  }
  block.write(sum.toString(8).padStart(6, '0'), 148, 6, 'ascii');
  block[154] = 0;
  block[155] = 0x20;
  return block;
}

function padBlock(data: Buffer): Buffer {
  const remainder = data.length % 512;
  return remainder === 0 ? data : Buffer.concat([data, Buffer.alloc(512 - remainder)]);
}

function craftedTarGz(entries: Array<{ name: string; typeflag: string; content?: string; linkname?: string }>): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    const content = Buffer.from(entry.content ?? '', 'utf8');
    parts.push(
      rawHeader({
        name: entry.name,
        typeflag: entry.typeflag,
        size: entry.typeflag === '0' ? content.length : 0,
        linkname: entry.linkname,
      }),
    );
    if (entry.typeflag === '0') {
      parts.push(padBlock(content));
    }
  }
  parts.push(Buffer.alloc(1024));
  return gzipSync(Buffer.concat(parts));
}

function manifestFor(world: string, files: Array<{ path: string; content: string }>): BackupManifestV1 {
  return {
    formatVersion: 1,
    createdAt: '2026-12-20T10:00:00.000Z',
    serverId: '123e4567-e89b-12d3-a456-426614174000',
    serverName: 'Test Server',
    worldDirectory: world,
    files: files.map((file) => ({
      path: file.path,
      size: Buffer.byteLength(file.content, 'utf8'),
      sha256: sha256HexOf(file.content),
    })),
  };
}

async function writeArchive(
  archivePath: string,
  manifest: BackupManifestV1,
  files: Array<{ path: string; content: string }>,
  extraEntries: ArchiveSourceEntry[] = [],
): Promise<void> {
  const manifestBuffer = Buffer.from(JSON.stringify(manifest), 'utf8');
  const entries: ArchiveSourceEntry[] = [
    { path: 'manifest.json', type: 'file', buffer: manifestBuffer, size: manifestBuffer.length },
    ...extraEntries,
    ...files.map<ArchiveSourceEntry>((file) => ({
      path: file.path,
      type: 'file',
      buffer: Buffer.from(file.content, 'utf8'),
      size: Buffer.byteLength(file.content, 'utf8'),
    })),
  ];
  await writeTarGzArchive(archivePath, entries);
}

describe('backup archive engine', () => {
  it('writes, verifies and extracts a manifest archive round-trip', async () => {
    const dir = await makeTempDir();
    const archivePath = path.join(dir, 'backup.tar.gz');
    const files = [
      { path: 'server.properties', content: 'level-name=world\nserver-port=25565\n' },
      { path: 'eula.txt', content: 'eula=true\n' },
      { path: 'world/level.dat', content: 'binary-ish\u0001\u0002 data' },
      {
        path: `world/very/long/${'nested-'.repeat(12)}path/file.txt`,
        content: 'long path content',
      },
    ];
    const manifest = manifestFor('world', files);
    await writeArchive(archivePath, manifest, files, [
      { path: 'world', type: 'directory' },
      { path: 'world/empty', type: 'directory' },
    ]);

    const verified = await verifyBackupArchive(archivePath, 'posix');
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.manifest).toEqual(manifest);
    }
    const readManifest = await readBackupManifest(archivePath, 'posix');
    expect(readManifest).toEqual(manifest);

    const staging = path.join(dir, 'staging');
    await mkdir(staging);
    const extracted = await extractBackupArchive(archivePath, staging, 'posix');
    expect(extracted).toEqual({ ok: true, manifest });
    for (const file of files) {
      expect(await readFile(path.join(staging, file.path), 'utf8')).toBe(file.content);
    }
    const emptyInfo = await stat(path.join(staging, 'world/empty'));
    expect(emptyInfo.isDirectory()).toBe(true);
    // The manifest itself is not extracted into the staging tree.
    await expect(stat(path.join(staging, 'manifest.json'))).rejects.toThrow();

    const visited: string[] = [];
    await readTarGzArchive(
      archivePath,
      {
        onEntry(header) {
          visited.push(header.path);
          return null;
        },
      },
      { platform: 'posix' },
    );
    expect(visited).toContain('manifest.json');
    expect(visited).toContain('world/level.dat');
  });

  it('rejects unsafe paths before writing', async () => {
    const dir = await makeTempDir();
    const archivePath = path.join(dir, 'bad.tar.gz');
    for (const bad of ['../escape.txt', '/abs.txt', 'world/../x', 'C:/x', 'world\\x', 'a//b']) {
      await expect(
        writeTarGzArchive(archivePath, [
          { path: bad, type: 'file', buffer: Buffer.from('x'), size: 1 },
        ]),
      ).rejects.toMatchObject({ code: 'unsafe_path' });
    }
    expect(() => validateArchivePath('world/ok.txt')).not.toThrow();
  });

  it('detects corrupted and tampered archives', async () => {
    const dir = await makeTempDir();
    const archivePath = path.join(dir, 'backup.tar.gz');
    const files = [{ path: 'world/level.dat', content: 'original' }];
    await writeArchive(archivePath, manifestFor('world', files), files);

    // Truncated gzip data.
    const truncated = path.join(dir, 'truncated.tar.gz');
    const raw = await readFile(archivePath);
    await writeFile(truncated, raw.subarray(0, raw.length - 8));
    expect(await verifyBackupArchive(truncated, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });

    // Content does not match the manifest hash.
    const tampered = path.join(dir, 'tampered.tar.gz');
    const manifest = manifestFor('world', files);
    await writeArchive(tampered, manifest, [{ path: 'world/level.dat', content: 'changed!' }]);
    expect(await verifyBackupArchive(tampered, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });
    const staging = path.join(dir, 'staging');
    await mkdir(staging);
    expect(await extractBackupArchive(tampered, staging, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });

    // File not listed in the manifest.
    const extra = path.join(dir, 'extra.tar.gz');
    const extraManifest = manifestFor('world', files);
    const extraBuffer = Buffer.from(JSON.stringify(extraManifest), 'utf8');
    await writeTarGzArchive(extra, [
      { path: 'manifest.json', type: 'file', buffer: extraBuffer, size: extraBuffer.length },
      { path: 'world/level.dat', type: 'file', buffer: Buffer.from('original'), size: 8 },
      { path: 'world/sneaky.txt', type: 'file', buffer: Buffer.from('x'), size: 1 },
    ]);
    expect(await verifyBackupArchive(extra, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });

    // Manifest path outside the allowed scope.
    const outside = path.join(dir, 'outside.tar.gz');
    const badManifest = manifestFor('world', [{ path: 'server.jar', content: 'x' }]);
    await writeArchive(outside, badManifest, [{ path: 'server.jar', content: 'x' }]);
    expect(await verifyBackupArchive(outside, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });
    expect(await readBackupManifest(outside, 'posix')).toBeNull();
  });

  it('rejects traversal entries, symlinks and special files in crafted archives', async () => {
    const dir = await makeTempDir();
    const cases: Array<{ name: string; typeflag: string; linkname?: string }> = [
      { name: '../escape.txt', typeflag: '0' },
      { name: '/abs.txt', typeflag: '0' },
      { name: 'world/link', typeflag: '2', linkname: '/etc/passwd' },
      { name: 'world/hardlink', typeflag: '1', linkname: 'world/file' },
      { name: 'world/fifo', typeflag: '6' },
      { name: 'world/chr', typeflag: '3' },
    ];
    for (const [index, entry] of cases.entries()) {
      const archivePath = path.join(dir, `crafted-${String(index)}.tar.gz`);
      await writeFile(
        archivePath,
        craftedTarGz([{ ...entry, content: entry.typeflag === '0' ? 'x' : undefined }]),
      );
      const staging = path.join(dir, `staging-${String(index)}`);
      await mkdir(staging);
      const verified = await verifyBackupArchive(archivePath, 'posix');
      expect(verified.ok).toBe(false);
      const extracted = await extractBackupArchive(archivePath, staging, 'posix');
      expect(extracted.ok).toBe(false);
    }
    // Nothing was written outside the staging directory.
    await expect(stat(path.join(dir, 'escape.txt'))).rejects.toThrow();

    const badManifest = craftedTarGz([
      { name: 'manifest.json', typeflag: '0', content: '{"formatVersion":1}' },
    ]);
    const badPath = path.join(dir, 'bad-manifest.tar.gz');
    await writeFile(badPath, badManifest);
    expect(await readBackupManifest(badPath, 'posix')).toBeNull();

    expect(() => validateArchivePath('../x')).toThrow(ArchiveError);
  });

  it('caps total decompressed bytes across headers, payloads, padding and the zero tail', async () => {
    const dir = await makeTempDir();
    const bombPath = path.join(dir, 'zero-bomb.tar.gz');
    await writeFile(bombPath, gzipSync(Buffer.alloc(256 * 1024)));
    const visited: string[] = [];
    await expect(
      readTarGzArchive(
        bombPath,
        {
          onEntry(header) {
            visited.push(header.path);
            return null;
          },
        },
        { platform: 'posix', maxDecompressedBytes: 32 * 1024 },
      ),
    ).rejects.toMatchObject({ code: 'limit_exceeded' });
    expect(visited).toEqual([]);

    const validPath = path.join(dir, 'valid.tar.gz');
    const files = [{ path: 'world/level.dat', content: 'x'.repeat(2048) }];
    await writeArchive(validPath, manifestFor('world', files), files);
    await expect(
      readTarGzArchive(
        validPath,
        {
          onEntry() {
            return null;
          },
        },
        { platform: 'posix', maxDecompressedBytes: 1024 },
      ),
    ).rejects.toMatchObject({ code: 'limit_exceeded' });
  });

  it('requires manifest.json as the first non-PAX entry without scanning later entries', async () => {
    const dir = await makeTempDir();
    const files = [{ path: 'world/level.dat', content: 'data' }];
    const manifest = manifestFor('world', files);
    const archivePath = path.join(dir, 'manifest-second.tar.gz');
    await writeFile(
      archivePath,
      craftedTarGz([
        { name: 'world/level.dat', typeflag: '0', content: 'data' },
        { name: 'manifest.json', typeflag: '0', content: JSON.stringify(manifest) },
      ]),
    );
    const visited: string[] = [];
    await expect(
      readTarGzArchive(
        archivePath,
        {
          onEntry(header) {
            visited.push(header.path);
            return null;
          },
        },
        { platform: 'posix' },
      ),
    ).rejects.toMatchObject({
      code: 'invalid_archive',
      message: expect.stringContaining('manifest.json'),
    });
    expect(visited).toEqual([]);
    expect(await verifyBackupArchive(archivePath, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });
    expect(await readBackupManifest(archivePath, 'posix')).toBeNull();
    const staging = path.join(dir, 'staging');
    await mkdir(staging);
    expect(await extractBackupArchive(archivePath, staging, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });
  });

  it('refuses symlink sources for hashing and tar writing (O_NOFOLLOW)', async () => {
    const dir = await makeTempDir();
    const outside = path.join(dir, 'outside.txt');
    await writeFile(outside, 'secret', 'utf8');
    const link = path.join(dir, 'link.txt');
    await symlink(outside, link);
    await expect(hashFileSha256(link)).rejects.toMatchObject({ code: 'unsupported_entry' });
    await expect(
      scanBackupSourceFile(link, 'world/link.txt', { count: 0, bytes: 0 }),
    ).rejects.toMatchObject({ code: 'unsupported_entry' });
    const archivePath = path.join(dir, 'bad.tar.gz');
    await expect(
      writeTarGzArchive(archivePath, [
        { path: 'world/link.txt', type: 'file', sourcePath: link, size: 6 },
      ]),
    ).rejects.toMatchObject({ code: 'unsupported_entry' });
    expect(await readdir(dir)).not.toContain('bad.tar.gz');
  });

  it('returns io for filesystem failures and closes file handles on stream errors', async () => {
    const dir = await makeTempDir();
    const files = [{ path: 'world/level.dat', content: 'payload' }];
    const manifest = manifestFor('world', files);
    const validPath = path.join(dir, 'valid.tar.gz');
    await writeArchive(validPath, manifest, files);

    const blockedStaging = path.join(dir, 'blocked-staging');
    await mkdir(blockedStaging);
    await writeFile(path.join(blockedStaging, 'world'), 'not a directory', 'utf8');
    expect(await extractBackupArchive(validPath, blockedStaging, 'posix')).toEqual({
      ok: false,
      error: { code: 'io' },
    });

    const manifestBuffer = Buffer.from(JSON.stringify(manifest), 'utf8');
    const truncatedPath = path.join(dir, 'truncated.tar.gz');
    await writeFile(
      truncatedPath,
      gzipSync(
        Buffer.concat([
          rawHeader({ name: 'manifest.json', typeflag: '0', size: manifestBuffer.length }),
          padBlock(manifestBuffer),
          rawHeader({ name: 'world/level.dat', typeflag: '0', size: 100 }),
          Buffer.from('partial'),
        ]),
      ),
    );
    const staging = path.join(dir, 'staging');
    await mkdir(staging);
    expect(await extractBackupArchive(truncatedPath, staging, 'posix')).toEqual({
      ok: false,
      error: { code: 'corrupt_archive' },
    });
    if (process.platform === 'linux') {
      const openUnderStaging: string[] = [];
      for (const fd of await readdir('/proc/self/fd')) {
        try {
          const target = await readlink(`/proc/self/fd/${fd}`);
          if (target.startsWith(`${staging}${path.sep}`)) {
            openUnderStaging.push(target);
          }
        } catch {
          // The descriptor may close between listing and reading the link.
        }
      }
      expect(openUnderStaging).toEqual([]);
    }
  });
});
