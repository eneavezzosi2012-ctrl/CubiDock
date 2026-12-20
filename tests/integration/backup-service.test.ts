import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { verifyBackupArchive } from '../../src/modules/backups/archive';
import {
  createBackup,
  deleteBackup,
  listBackups,
  restoreBackup,
} from '../../src/modules/backups/backup-service';
import {
  deleteEntry,
  listDirectory,
  readTextFile,
  saveTextFile,
} from '../../src/modules/file-management/file-service';
import type { ServerRecordV1 } from '../../src/shared/server-registry';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-backup-'));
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

const FIXED_NOW = () => new Date('2026-12-20T10:15:30.000Z');

function makeRecord(directory: string): ServerRecordV1 {
  return {
    id: '123e4567-e89b-12d3-a456-426614174000',
    name: 'Backup Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory,
    javaExecutablePath: '/usr/bin/java',
    ramMinMb: 512,
    ramMaxMb: 2048,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'customworld',
    port: 25565,
    motd: 'Test',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
  };
}

async function setupServer(): Promise<string> {
  const dir = await makeTempDir();
  await writeFile(path.join(dir, 'server.properties'), 'level-name=customworld\nserver-port=25565\n', 'utf8');
  await writeFile(path.join(dir, 'eula.txt'), 'eula=true\n', 'utf8');
  await writeFile(path.join(dir, 'whitelist.json'), '[]\n', 'utf8');
  await writeFile(path.join(dir, 'server.jar'), 'jar-bytes', 'utf8');
  await mkdir(path.join(dir, 'logs'), { recursive: true });
  await writeFile(path.join(dir, 'logs', 'latest.log'), 'log line\n', 'utf8');
  await mkdir(path.join(dir, 'crash-reports'), { recursive: true });
  await writeFile(path.join(dir, 'crash-reports', 'crash.txt'), 'crash\n', 'utf8');
  await mkdir(path.join(dir, 'customworld', 'region'), { recursive: true });
  await writeFile(path.join(dir, 'customworld', 'level.dat'), 'level-data-v1', 'utf8');
  await writeFile(path.join(dir, 'customworld', 'region', 'r.0.0.mca'), 'region-v1', 'utf8');
  await mkdir(path.join(dir, 'customworld', 'empty-dir'), { recursive: true });
  await writeFile(path.join(dir, 'outside.txt'), 'keep me\n', 'utf8');
  return dir;
}

describe('backup service integration', () => {
  it('creates a verified backup and lists it with date and size', async () => {
    const dir = await setupServer();
    const record = makeRecord(dir);
    const created = await createBackup({ server: record, status: 'stopped', platform: 'posix', now: FIXED_NOW });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.backup.fileName).toBe('backup-20261220-101530.tar.gz');
    expect(created.backup.createdAt).toBe('2026-12-20T10:15:30.000Z');
    expect(created.backup.readable).toBe(true);
    expect(created.backup.sizeBytes).toBeGreaterThan(0);
    const archivePath = path.join(dir, 'backups', created.backup.fileName);
    expect((await lstat(archivePath)).isFile()).toBe(true);

    const verified = await verifyBackupArchive(archivePath, 'posix');
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      const paths = verified.manifest.files.map((file) => file.path).sort();
      expect(paths).toEqual([
        'customworld/level.dat',
        'customworld/region/r.0.0.mca',
        'eula.txt',
        'server.properties',
        'whitelist.json',
      ]);
      for (const forbidden of ['server.jar', 'logs/latest.log', 'crash-reports/crash.txt', 'backups']) {
        expect(paths.some((item) => item === forbidden || item.startsWith(`${forbidden}/`))).toBe(false);
      }
      for (const file of verified.manifest.files) {
        expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }

    const listed = await listBackups(dir, { platform: 'posix', now: FIXED_NOW });
    expect(listed).toEqual({ ok: true, backups: [created.backup] });

    // A second backup in the same second gets a unique name and is listed first.
    const second = await createBackup({ server: record, status: 'crashed', platform: 'posix', now: FIXED_NOW });
    expect(second.ok).toBe(true);
    if (second.ok) {
      expect(second.backup.fileName).toBe('backup-20261220-101530-1.tar.gz');
      const listedAgain = await listBackups(dir, { platform: 'posix' });
      expect(listedAgain.ok).toBe(true);
      if (listedAgain.ok) {
        expect(listedAgain.backups.map((item) => item.fileName).sort()).toEqual([
          'backup-20261220-101530-1.tar.gz',
          'backup-20261220-101530.tar.gz',
        ]);
      }
    }
  });

  it('refuses backups while running, without world, with unsafe world names or symlinks', async () => {
    const dir = await setupServer();
    const record = makeRecord(dir);
    expect(await createBackup({ server: record, status: 'running', platform: 'posix' })).toEqual({
      ok: false,
      error: { code: 'server_active' },
    });
    expect(await createBackup({ server: record, status: 'starting', platform: 'posix' })).toEqual({
      ok: false,
      error: { code: 'server_active' },
    });

    const missingDir = await makeTempDir();
    await writeFile(path.join(missingDir, 'server.properties'), 'level-name=world\n', 'utf8');
    expect(
      await createBackup({ server: makeRecord(missingDir), status: 'stopped', platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'world_missing' } });

    await writeFile(path.join(missingDir, 'server.properties'), 'level-name=../escape\n', 'utf8');
    expect(
      await createBackup({ server: makeRecord(missingDir), status: 'stopped', platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'invalid_world_name' } });

    await writeFile(path.join(missingDir, 'server.properties'), 'level-name=backups\n', 'utf8');
    expect(
      await createBackup({ server: makeRecord(missingDir), status: 'stopped', platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'invalid_world_name' } });

    // Fallback world name when server.properties is absent.
    const fallbackDir = await makeTempDir();
    await mkdir(path.join(fallbackDir, 'world'));
    await writeFile(path.join(fallbackDir, 'world', 'level.dat'), 'x', 'utf8');
    const fallback = await createBackup({
      server: makeRecord(fallbackDir),
      status: 'stopped',
      platform: 'posix',
      now: FIXED_NOW,
    });
    expect(fallback.ok).toBe(true);
    if (fallback.ok) {
      expect(fallback.backup.worldDirectory).toBe('world');
    }

    const symlinkDir = await setupServer();
    const external = path.join(await makeTempDir(), 'external.txt');
    await writeFile(external, 'secret', 'utf8');
    await symlink(external, path.join(symlinkDir, 'customworld', 'link.txt'));
    expect(
      await createBackup({ server: makeRecord(symlinkDir), status: 'stopped', platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'unsupported_file' } });

    // Symlinked server.properties is refused before reading (O_NOFOLLOW path).
    const propsLinkDir = await setupServer();
    const externalProps = path.join(await makeTempDir(), 'external.properties');
    await writeFile(externalProps, 'level-name=customworld\n', 'utf8');
    await unlink(path.join(propsLinkDir, 'server.properties'));
    await symlink(externalProps, path.join(propsLinkDir, 'server.properties'));
    expect(
      await createBackup({ server: makeRecord(propsLinkDir), status: 'stopped', platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'unsupported_file' } });
  });

  it('restores the world and config files cleanly with an automatic safety backup', async () => {
    const dir = await setupServer();
    const record = makeRecord(dir);
    const created = await createBackup({
      server: record,
      status: 'stopped',
      platform: 'posix',
      now: () => new Date('2026-12-20T10:00:00.000Z'),
    });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const fileName = created.backup.fileName;

    // Change the live files after the backup: edit world, add stale file, edit config.
    await writeFile(path.join(dir, 'customworld', 'level.dat'), 'level-data-v2', 'utf8');
    await writeFile(path.join(dir, 'customworld', 'stale.txt'), 'stale', 'utf8');
    await unlink(path.join(dir, 'customworld', 'region', 'r.0.0.mca'));
    await writeFile(path.join(dir, 'server.properties'), 'level-name=customworld\nmotd=changed\n', 'utf8');

    expect(
      await restoreBackup({
        server: record,
        status: 'running',
        fileName,
        confirmed: true,
        platform: 'posix',
      }),
    ).toEqual({ ok: false, error: { code: 'server_active' } });
    expect(
      await restoreBackup({
        server: record,
        status: 'stopped',
        fileName,
        confirmed: false,
        platform: 'posix',
      }),
    ).toEqual({ ok: false, error: { code: 'validation' } });

    const restored = await restoreBackup({
      server: record,
      status: 'stopped',
      fileName,
      confirmed: true,
      platform: 'posix',
      now: () => new Date('2026-12-20T11:00:00.000Z'),
    });
    expect(restored.ok).toBe(true);
    if (!restored.ok) {
      return;
    }
    expect(restored.backup.fileName).toBe(fileName);
    expect(restored.safetyBackup.fileName).toBe('backup-20261220-110000.tar.gz');
    expect(restored.safetyBackup.readable).toBe(true);

    // World is restored exactly: old content back, stale file gone, deleted file back.
    expect(await readFile(path.join(dir, 'customworld', 'level.dat'), 'utf8')).toBe('level-data-v1');
    expect(await readFile(path.join(dir, 'customworld', 'region', 'r.0.0.mca'), 'utf8')).toBe('region-v1');
    await expect(lstat(path.join(dir, 'customworld', 'stale.txt'))).rejects.toThrow();
    expect((await lstat(path.join(dir, 'customworld', 'empty-dir'))).isDirectory()).toBe(true);
    expect(await readFile(path.join(dir, 'server.properties'), 'utf8')).toBe(
      'level-name=customworld\nserver-port=25565\n',
    );
    // Untouched files stay intact.
    expect(await readFile(path.join(dir, 'server.jar'), 'utf8')).toBe('jar-bytes');
    expect(await readFile(path.join(dir, 'logs', 'latest.log'), 'utf8')).toBe('log line\n');
    expect(await readFile(path.join(dir, 'outside.txt'), 'utf8')).toBe('keep me\n');
    // Both archives remain in backups/; no staging directory remains.
    const backupFiles = (await readdir(path.join(dir, 'backups'))).sort();
    expect(backupFiles).toEqual([fileName, restored.safetyBackup.fileName].sort());
    const topLevel = await readdir(dir);
    expect(topLevel.some((name) => name.startsWith('.cubidock-restore-'))).toBe(false);

    // The safety backup contains the pre-restore state.
    const safetyManifest = await verifyBackupArchive(
      path.join(dir, 'backups', restored.safetyBackup.fileName),
      'posix',
    );
    expect(safetyManifest.ok).toBe(true);
  });

  it('detects corrupted archives before restore and leaves the server unchanged', async () => {
    const dir = await setupServer();
    const record = makeRecord(dir);
    const created = await createBackup({ server: record, status: 'stopped', platform: 'posix' });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const archivePath = path.join(dir, 'backups', created.backup.fileName);
    await writeFile(archivePath, 'not a gzip archive at all', 'utf8');
    await writeFile(path.join(dir, 'customworld', 'level.dat'), 'live-v2', 'utf8');

    const restored = await restoreBackup({
      server: record,
      status: 'stopped',
      fileName: created.backup.fileName,
      confirmed: true,
      platform: 'posix',
    });
    expect(restored).toEqual({ ok: false, error: { code: 'corrupt_archive' } });
    expect(await readFile(path.join(dir, 'customworld', 'level.dat'), 'utf8')).toBe('live-v2');
    const listed = await listBackups(dir, { platform: 'posix' });
    expect(listed.ok).toBe(true);
    if (listed.ok) {
      expect(listed.backups[0]?.readable).toBe(false);
    }
  });

  it('deletes backups only with confirmation and a valid file name', async () => {
    const dir = await setupServer();
    const record = makeRecord(dir);
    const created = await createBackup({ server: record, status: 'stopped', platform: 'posix' });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const fileName = created.backup.fileName;
    expect(
      await deleteBackup({ serverDir: dir, fileName, confirmed: false, platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    for (const bad of ['../x.tar.gz', '/etc/passwd', 'backup-20261220-101530.zip', 'x']) {
      expect(
        await deleteBackup({ serverDir: dir, fileName: bad, confirmed: true, platform: 'posix' }),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(
      await deleteBackup({
        serverDir: dir,
        fileName: 'backup-20991231-235959.tar.gz',
        confirmed: true,
        platform: 'posix',
      }),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(
      await deleteBackup({ serverDir: dir, fileName, confirmed: true, platform: 'posix' }),
    ).toEqual({ ok: true });
    expect(await readdir(path.join(dir, 'backups'))).toEqual([]);
  });

  it('protects the backups folder from the generic file manager', async () => {
    const dir = await setupServer();
    const record = makeRecord(dir);
    const created = await createBackup({ server: record, status: 'stopped', platform: 'posix' });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    const fileName = created.backup.fileName;

    const rootListing = await listDirectory(dir, '', { platform: 'posix' });
    expect(rootListing.ok).toBe(true);
    if (rootListing.ok) {
      const backupsEntry = rootListing.entries.find((entry) => entry.name === 'backups');
      expect(backupsEntry).toMatchObject({ kind: 'directory', protected: true, editable: false });
    }
    expect(await listDirectory(dir, 'backups', { platform: 'posix' })).toEqual({
      ok: false,
      error: { code: 'protected_directory' },
    });
    expect(await readTextFile(dir, `backups/${fileName}`, { platform: 'posix' })).toEqual({
      ok: false,
      error: { code: 'protected_directory' },
    });
    expect(
      await saveTextFile(dir, `backups/${fileName}`, 'overwrite', { platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'protected_directory' } });
    expect(
      await deleteEntry(dir, `backups/${fileName}`, true, { platform: 'posix' }),
    ).toEqual({ ok: false, error: { code: 'protected_directory' } });
    expect(await deleteEntry(dir, 'backups', true, { platform: 'posix' })).toEqual({
      ok: false,
      error: { code: 'protected_directory' },
    });
    // Case-insensitive protection also blocks alternate casing.
    expect(await listDirectory(dir, 'BACKUPS', { platform: 'posix' })).toEqual({
      ok: false,
      error: { code: 'protected_directory' },
    });
    // The archive is still intact.
    expect(
      (await lstat(path.join(dir, 'backups', fileName))).size,
    ).toBe(created.backup.sizeBytes);
  });
});
