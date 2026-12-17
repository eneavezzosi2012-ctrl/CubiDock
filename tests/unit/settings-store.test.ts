import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSettingsStore, type SettingsStore } from '../../src/modules/configuration/settings-store';
import type { SettingsPatch } from '../../src/shared/settings';

const DIR_DEFAULTS = {
  defaultServerDirectory: '/home/user/Documents/CubiDock/servers',
  downloadDirectory: '/home/user/Downloads/CubiDock',
};

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-settings-'));
  tempDirs.push(dir);
  return dir;
}

function makeStore(directory: string, now?: () => Date): SettingsStore {
  return createSettingsStore({
    directory,
    defaults: DIR_DEFAULTS,
    platform: 'posix',
    now,
  });
}

function settingsPath(directory: string): string {
  return path.join(directory, 'settings.json');
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('settings store load', () => {
  it('returns safe defaults when the file is missing and does not create it', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    const result = await store.load();
    expect(result.settings).toEqual({
      schemaVersion: 1,
      theme: 'light',
      defaultServerDirectory: DIR_DEFAULTS.defaultServerDirectory,
      downloadDirectory: DIR_DEFAULTS.downloadDirectory,
      ram: { minRamMb: 512, maxRamMb: 2048 },
      notifications: true,
      logRetentionDays: 14,
      language: 'en',
    });
    expect(result.recovery).toBeNull();
    expect(result.settingsFilePath).toBe(settingsPath(dir));
    expect(await readdir(dir)).toEqual([]);
  });

  it('loads valid persisted settings', async () => {
    const dir = await makeTempDir();
    const first = makeStore(dir);
    const saved = await first.update({ theme: 'dark' });
    expect(saved.ok).toBe(true);

    const second = makeStore(dir);
    const loaded = await second.load();
    expect(loaded.recovery).toBeNull();
    expect(loaded.settings.theme).toBe('dark');
  });

  it('preserves corrupted JSON as a backup and loads defaults', async () => {
    const dir = await makeTempDir();
    const original = '{ this is not valid json';
    await writeFile(settingsPath(dir), original, 'utf8');
    const store = makeStore(dir, () => new Date('2026-12-16T12:00:00.000Z'));

    const result = await store.load();
    expect(result.settings.theme).toBe('light');
    expect(result.recovery).not.toBeNull();
    expect(result.recovery?.kind).toBe('corrupted');
    const backupPath = result.recovery?.backupPath ?? '';
    expect(backupPath).toBe(path.join(dir, 'settings.corrupt-2026-12-16T12-00-00-000Z.json'));
    expect(await readFile(backupPath, 'utf8')).toBe(original);
    expect(await readdir(dir)).toEqual(['settings.corrupt-2026-12-16T12-00-00-000Z.json']);
  });

  it('preserves schema-invalid JSON as a backup and loads defaults', async () => {
    const dir = await makeTempDir();
    const original = JSON.stringify({ theme: 'neon' });
    await writeFile(settingsPath(dir), original, 'utf8');
    const store = makeStore(dir, () => new Date('2026-12-16T12:00:00.000Z'));

    const result = await store.load();
    expect(result.settings).toEqual(expect.objectContaining({ theme: 'light' }));
    expect(result.recovery?.kind).toBe('corrupted');
    expect(await readFile(result.recovery?.backupPath ?? '', 'utf8')).toBe(original);
  });

  it('picks a unique backup name when the timestamped file already exists', async () => {
    const dir = await makeTempDir();
    await writeFile(settingsPath(dir), 'bad json', 'utf8');
    const existing = path.join(dir, 'settings.corrupt-2026-12-16T12-00-00-000Z.json');
    await writeFile(existing, 'older backup', 'utf8');
    const store = makeStore(dir, () => new Date('2026-12-16T12:00:00.000Z'));

    const result = await store.load();
    expect(result.recovery?.backupPath).toBe(
      path.join(dir, 'settings.corrupt-2026-12-16T12-00-00-000Z-1.json'),
    );
    expect(result.recovery).not.toBeNull();
  });

  it('reports an unreadable settings path without deleting it', async () => {
    const dir = await makeTempDir();
    await mkdir(settingsPath(dir));
    await writeFile(path.join(settingsPath(dir), 'marker.txt'), 'keep me', 'utf8');
    const store = makeStore(dir);

    const result = await store.load();
    expect(result.settings.theme).toBe('light');
    expect(result.recovery?.kind).toBe('unreadable');
    expect(result.recovery?.backupPath).toBeNull();
    expect(await readFile(path.join(settingsPath(dir), 'marker.txt'), 'utf8')).toBe('keep me');
  });
});

describe('settings store update', () => {
  it('writes atomically, leaves no temp files, and persists valid patches', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    await store.load();

    const result = await store.update({
      theme: 'dark',
      ram: { minRamMb: 1024, maxRamMb: 4096 },
      notifications: false,
      logRetentionDays: 30,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.settings.theme).toBe('dark');
      expect(result.settings.ram).toEqual({ minRamMb: 1024, maxRamMb: 4096 });
      expect(result.settings.notifications).toBe(false);
      expect(result.settings.logRetentionDays).toBe(30);
    }
    expect(await readdir(dir)).toEqual(['settings.json']);
    const onDisk = JSON.parse(await readFile(settingsPath(dir), 'utf8')) as {
      theme: string;
      ram: { minRamMb: number; maxRamMb: number };
    };
    expect(onDisk.theme).toBe('dark');
    expect(onDisk.ram).toEqual({ minRamMb: 1024, maxRamMb: 4096 });
  });

  it('rejects invalid patches without writing or changing the file', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    await store.load();

    const invalid = await store.update({ theme: 'neon' });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe('validation');
    }
    expect(await readdir(dir)).toEqual([]);

    const valid = await store.update({ theme: 'dark' });
    expect(valid.ok).toBe(true);
    const before = await readFile(settingsPath(dir), 'utf8');

    const cases: unknown[] = [
      { theme: 'neon' },
      { unknownKey: true },
      { schemaVersion: 9 },
      JSON.parse('{"__proto__": {"polluted": true}}') as unknown,
      { ram: { minRamMb: 4096, maxRamMb: 2048 } },
      { defaultServerDirectory: 'relative/path' },
      null,
      'text',
      [],
    ];
    for (const patch of cases) {
      const result = await store.update(patch);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.code).toBe('validation');
        if (result.error.code === 'validation') {
          expect(result.error.issues.length).toBeGreaterThan(0);
        }
      }
    }
    expect(await readFile(settingsPath(dir), 'utf8')).toBe(before);
    expect(await readdir(dir)).toEqual(['settings.json']);
  });

  it('keeps the original data when the atomic write fails', async () => {
    const dir = await makeTempDir();
    await mkdir(settingsPath(dir));
    await writeFile(path.join(settingsPath(dir), 'marker.txt'), 'keep me', 'utf8');
    const store = makeStore(dir);

    const result = await store.update({ theme: 'dark' } satisfies SettingsPatch);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('io');
    }
    expect(await readFile(path.join(settingsPath(dir), 'marker.txt'), 'utf8')).toBe('keep me');
    expect(await readdir(dir)).toEqual(['settings.json']);
  });

  it('serializes concurrent updates in order', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    await store.load();

    const results = await Promise.all([
      store.update({ theme: 'dark' }),
      store.update({ logRetentionDays: 20 }),
      store.update({ notifications: false }),
      store.update({ theme: 'light' }),
    ]);
    for (const result of results) {
      expect(result.ok).toBe(true);
    }
    const onDisk = JSON.parse(await readFile(settingsPath(dir), 'utf8')) as {
      theme: string;
      logRetentionDays: number;
      notifications: boolean;
    };
    expect(onDisk.theme).toBe('light');
    expect(onDisk.logRetentionDays).toBe(20);
    expect(onDisk.notifications).toBe(false);
    expect(await readdir(dir)).toEqual(['settings.json']);
  });
});
