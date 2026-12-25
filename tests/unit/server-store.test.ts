import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createServerStore, type ServerStore } from '../../src/modules/server-management/server-store';
import type { ServerRecordV1 } from '../../src/shared/server-registry';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-servers-'));
  tempDirs.push(dir);
  return dir;
}

function makeStore(directory: string, now?: () => Date): ServerStore {
  return createServerStore({ directory, platform: 'posix', now });
}

function registryPath(directory: string): string {
  return path.join(directory, 'servers.json');
}

function makeRecord(overrides: Partial<ServerRecordV1> = {}): ServerRecordV1 {
  return {
    id: '123e4567-e89b-12d3-a456-426614174000',
    name: 'My Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory: '/home/user/Documents/CubiDock/servers/my-server',
    javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
    ramMinMb: 512,
    ramMaxMb: 2048,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'world',
    port: 25565,
    motd: 'A Minecraft Server',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('server store load', () => {
  it('returns an empty registry when the file is missing and does not create it', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    const result = await store.load();
    expect(result.registry).toEqual({ schemaVersion: 2, servers: [] });
    expect(result.recovery).toBeNull();
    expect(result.registryFilePath).toBe(registryPath(dir));
    expect(await readdir(dir)).toEqual([]);
  });

  it('persists added servers across store instances', async () => {
    const dir = await makeTempDir();
    const first = makeStore(dir);
    const added = await first.add(makeRecord());
    expect(added.ok).toBe(true);

    const second = makeStore(dir);
    const loaded = await second.load();
    expect(loaded.recovery).toBeNull();
    expect(loaded.registry.servers).toEqual([makeRecord()]);
    expect(await second.list()).toEqual([makeRecord()]);
  });

  it('preserves corrupted JSON as a backup and loads an empty registry', async () => {
    const dir = await makeTempDir();
    const original = '{ not valid json';
    await writeFile(registryPath(dir), original, 'utf8');
    const store = makeStore(dir, () => new Date('2026-12-18T12:00:00.000Z'));
    const result = await store.load();
    expect(result.registry.servers).toEqual([]);
    expect(result.recovery?.kind).toBe('corrupted');
    const backupPath = result.recovery?.backupPath ?? '';
    expect(backupPath).toBe(path.join(dir, 'servers.corrupt-2026-12-18T12-00-00-000Z.json'));
    expect(await readFile(backupPath, 'utf8')).toBe(original);
    expect(await readdir(dir)).toEqual(['servers.corrupt-2026-12-18T12-00-00-000Z.json']);
  });

  it('preserves schema-invalid JSON and picks a unique backup name', async () => {
    const dir = await makeTempDir();
    const original = JSON.stringify({ schemaVersion: 1, servers: [{ id: 'bad' }] });
    await writeFile(registryPath(dir), original, 'utf8');
    const existing = path.join(dir, 'servers.corrupt-2026-12-18T12-00-00-000Z.json');
    await writeFile(existing, 'older backup', 'utf8');
    const store = makeStore(dir, () => new Date('2026-12-18T12:00:00.000Z'));
    const result = await store.load();
    expect(result.recovery?.kind).toBe('corrupted');
    expect(result.recovery?.backupPath).toBe(
      path.join(dir, 'servers.corrupt-2026-12-18T12-00-00-000Z-1.json'),
    );
    expect(await readFile(result.recovery?.backupPath ?? '', 'utf8')).toBe(original);
    expect(await readFile(existing, 'utf8')).toBe('older backup');
  });

  it('migrates a legacy v1 Java registry to v2 and keeps the Java data', async () => {
    const dir = await makeTempDir();
    const legacy = { schemaVersion: 1, servers: [makeRecord()] };
    await writeFile(registryPath(dir), JSON.stringify(legacy), 'utf8');
    const store = makeStore(dir);
    const result = await store.load();
    expect(result.recovery).toBeNull();
    expect(result.registry).toEqual({ schemaVersion: 2, servers: [makeRecord()] });
    expect(await store.list()).toEqual([makeRecord()]);
    const onDisk = JSON.parse(await readFile(registryPath(dir), 'utf8')) as {
      schemaVersion: number;
      servers: unknown[];
    };
    expect(onDisk.schemaVersion).toBe(2);
    expect(onDisk.servers).toEqual([makeRecord()]);
  });

  it('reports an unreadable registry path without deleting it', async () => {
    const dir = await makeTempDir();
    await mkdir(registryPath(dir));
    await writeFile(path.join(registryPath(dir), 'marker.txt'), 'keep me', 'utf8');
    const store = makeStore(dir);
    const result = await store.load();
    expect(result.registry.servers).toEqual([]);
    expect(result.recovery?.kind).toBe('unreadable');
    expect(result.recovery?.backupPath).toBeNull();
    expect(await readFile(path.join(registryPath(dir), 'marker.txt'), 'utf8')).toBe('keep me');
  });
});

describe('server store add', () => {
  it('writes atomically, leaves no temp files and rejects invalid records', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    await store.load();

    const invalid = await store.add({ ...makeRecord(), port: 0 });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.code).toBe('validation');
    }
    expect(await readdir(dir)).toEqual([]);

    const added = await store.add(makeRecord());
    expect(added.ok).toBe(true);
    expect(await readdir(dir)).toEqual(['servers.json']);
    const onDisk = JSON.parse(await readFile(registryPath(dir), 'utf8')) as {
      schemaVersion: number;
      servers: ServerRecordV1[];
    };
    expect(onDisk.schemaVersion).toBe(2);
    expect(onDisk.servers).toEqual([makeRecord()]);
  });

  it('rejects duplicate ids, case-insensitive names and duplicate directories', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    await store.add(makeRecord());

    const duplicateId = await store.add(
      makeRecord({
        name: 'Other',
        directory: '/home/user/Documents/CubiDock/servers/other',
      }),
    );
    expect(duplicateId).toMatchObject({ ok: false, error: { code: 'duplicate_id' } });

    const duplicateName = await store.add(
      makeRecord({
        id: '223e4567-e89b-12d3-a456-426614174000',
        name: 'my server',
        directory: '/home/user/Documents/CubiDock/servers/other',
      }),
    );
    expect(duplicateName).toMatchObject({ ok: false, error: { code: 'duplicate_name' } });

    const duplicateDir = await store.add(
      makeRecord({
        id: '323e4567-e89b-12d3-a456-426614174000',
        name: 'Another',
      }),
    );
    expect(duplicateDir).toMatchObject({ ok: false, error: { code: 'duplicate_directory' } });

    const duplicateTrailingSlash = await store.add(
      makeRecord({
        id: '423e4567-e89b-12d3-a456-426614174000',
        name: 'Trailing Slash',
        directory: '/home/user/Documents/CubiDock/servers/my-server/',
      }),
    );
    expect(duplicateTrailingSlash).toMatchObject({
      ok: false,
      error: { code: 'duplicate_directory' },
    });

    const duplicateDotDot = await store.add(
      makeRecord({
        id: '523e4567-e89b-12d3-a456-426614174000',
        name: 'Dot Dot',
        directory: '/home/user/Documents/CubiDock/servers/other/../my-server',
      }),
    );
    expect(duplicateDotDot).toMatchObject({ ok: false, error: { code: 'duplicate_directory' } });

    expect((await store.list()).length).toBe(1);
  });

  it('keeps the original data when the atomic write fails', async () => {
    const dir = await makeTempDir();
    await mkdir(registryPath(dir));
    await writeFile(path.join(registryPath(dir), 'marker.txt'), 'keep me', 'utf8');
    const store = makeStore(dir);
    const result = await store.add(makeRecord());
    expect(result).toMatchObject({ ok: false, error: { code: 'io' } });
    expect(await readFile(path.join(registryPath(dir), 'marker.txt'), 'utf8')).toBe('keep me');
  });

  it('serializes concurrent adds', async () => {
    const dir = await makeTempDir();
    const store = makeStore(dir);
    const results = await Promise.all([
      store.add(makeRecord()),
      store.add(
        makeRecord({
          id: '223e4567-e89b-12d3-a456-426614174000',
          name: 'Second',
          directory: '/home/user/Documents/CubiDock/servers/second',
        }),
      ),
    ]);
    expect(results.every((result) => result.ok)).toBe(true);
    expect((await store.list()).map((server) => server.name)).toEqual(['My Server', 'Second']);
    expect(await readdir(dir)).toEqual(['servers.json']);
  });
});
