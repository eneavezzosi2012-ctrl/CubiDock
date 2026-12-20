import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { deleteServer } from '../../src/modules/server-management/delete';
import type { ServerRuntime } from '../../src/modules/server-management/lifecycle';
import { createServerStore } from '../../src/modules/server-management/server-store';
import type { ServerRecordV1 } from '../../src/shared/server-registry';
import type { ServerStatus } from '../../src/shared/server-runtime';
import type { PathPlatform } from '../../src/shared/settings';

const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';
const OTHER_ID = '223e4567-e89b-12d3-a456-426614174000';
const PLATFORM: PathPlatform = process.platform === 'win32' ? 'win32' : 'posix';
const TEST_JAVA_PATH =
  PLATFORM === 'win32' ? 'C:\\Program Files\\Java\\bin\\java.exe' : '/usr/bin/java';
const UNUSED_SERVER_DIR = path.join(os.tmpdir(), 'cubidock-unused', 'server');
const UNUSED_OTHER_DIR = path.join(os.tmpdir(), 'cubidock-unused', 'other');
const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function makeRecord(overrides: Partial<ServerRecordV1> = {}): ServerRecordV1 {
  return {
    id: SERVER_ID,
    name: 'My Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory: UNUSED_SERVER_DIR,
    javaExecutablePath: TEST_JAVA_PATH,
    ramMinMb: 256,
    ramMaxMb: 256,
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

interface FakeRuntime extends Pick<ServerRuntime, 'beginServerDelete' | 'endServerDelete'> {
  activeStatus: ServerStatus | null;
  ended: string[];
}

function makeFakeRuntime(): FakeRuntime {
  const runtime: FakeRuntime = {
    activeStatus: null,
    ended: [],
    async beginServerDelete() {
      if (
        runtime.activeStatus === 'starting' ||
        runtime.activeStatus === 'running' ||
        runtime.activeStatus === 'stopping'
      ) {
        return { ok: false, error: { code: 'server_active' as const } };
      }
      return { ok: true };
    },
    endServerDelete(serverId: string) {
      runtime.ended.push(serverId);
    },
  };
  return runtime;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('server store remove', () => {
  it('removes a record persistently, reports not_found and allows re-adding', async () => {
    const dir = await makeTempDir('cubidock-store-remove-');
    const store = createServerStore({ directory: dir, platform: PLATFORM });
    const added = await store.add(makeRecord());
    expect(added.ok).toBe(true);
    const removed = await store.remove(SERVER_ID);
    expect(removed).toEqual({ ok: true, server: makeRecord() });
    expect(await store.list()).toEqual([]);
    expect(await store.remove(SERVER_ID)).toEqual({
      ok: false,
      error: { code: 'not_found' },
    });
    const reopened = createServerStore({ directory: dir, platform: PLATFORM });
    expect(await reopened.list()).toEqual([]);
    expect((await reopened.add(makeRecord())).ok).toBe(true);
  });

  it('does not remove other servers', async () => {
    const dir = await makeTempDir('cubidock-store-remove-other-');
    const store = createServerStore({ directory: dir, platform: PLATFORM });
    await store.add(makeRecord());
    await store.add(
      makeRecord({
        id: OTHER_ID,
        name: 'Other',
        directory: UNUSED_OTHER_DIR,
        port: 25566,
      }),
    );
    expect((await store.remove(SERVER_ID)).ok).toBe(true);
    expect((await store.list()).map((server) => server.id)).toEqual([OTHER_ID]);
  });
});

describe('deleteServer validation and gates', () => {
  it('requires a valid uuid, valid mode and confirmed=true', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const serverDir = await makeTempDir('cubidock-del-server-');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    await store.add(makeRecord({ directory: serverDir }));
    const runtime = makeFakeRuntime();
    const base = {
      serverStore: store,
      runtime,
      platform: PLATFORM,
      homeDir: await makeTempDir('cubidock-del-home-'),
    };

    const invalidRequests: Array<{ serverId: unknown; mode: unknown; confirmed: unknown }> = [
      { serverId: 'not-a-uuid', mode: 'remove_only', confirmed: true },
      { serverId: SERVER_ID, mode: 'other', confirmed: true },
      { serverId: SERVER_ID, mode: 'remove_only', confirmed: false },
      { serverId: SERVER_ID, mode: 'delete_files', confirmed: false },
      { serverId: SERVER_ID, mode: 'remove_only', confirmed: undefined },
    ];
    for (const overrides of invalidRequests) {
      expect(await deleteServer({ ...base, ...overrides }), JSON.stringify(overrides)).toEqual({
        ok: false,
        error: { code: 'validation' },
      });
    }
    expect(await store.list()).toHaveLength(1);
    expect(runtime.ended).toEqual([]);
  });

  it('returns not_found for an unknown or malformed-id server', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    const runtime = makeFakeRuntime();
    expect(
      await deleteServer({
        serverId: '523e4567-e89b-12d3-a456-426614174000',
        mode: 'remove_only',
        confirmed: true,
        serverStore: store,
        runtime,
        platform: PLATFORM,
      }),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
  });

  it('requires confirmName to match the exact server name for disk deletion', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const serverDir = await makeTempDir('cubidock-del-server-');
    await writeFile(path.join(serverDir, 'notes.txt'), 'keep me', 'utf8');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    await store.add(makeRecord({ directory: serverDir }));
    const runtime = makeFakeRuntime();
    const base = {
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      serverStore: store,
      runtime,
      platform: PLATFORM,
      homeDir: await makeTempDir('cubidock-del-home-'),
    };
    for (const confirmName of [undefined, '', 'my server', 'My Server ', 'Wrong']) {
      expect(await deleteServer({ ...base, confirmName }), String(confirmName)).toEqual({
        ok: false,
        error: { code: 'confirm_name_mismatch' },
      });
    }
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('keep me');
    expect(await store.list()).toHaveLength(1);
    expect(runtime.ended).toEqual([]);
  });

  it('blocks deletion while the server is starting, running or stopping', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const serverDir = await makeTempDir('cubidock-del-server-');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    await store.add(makeRecord({ directory: serverDir }));
    const runtime = makeFakeRuntime();
    const homeDir = await makeTempDir('cubidock-del-home-');
    for (const status of ['starting', 'running', 'stopping'] as const) {
      runtime.activeStatus = status;
      for (const mode of ['remove_only', 'delete_files'] as const) {
        const result = await deleteServer({
          serverId: SERVER_ID,
          mode,
          confirmed: true,
          confirmName: 'My Server',
          serverStore: store,
          runtime,
          platform: PLATFORM,
          homeDir,
        });
        expect(result, `${status}:${mode}`).toEqual({
          ok: false,
          error: { code: 'server_active' },
        });
      }
    }
    expect(await store.list()).toHaveLength(1);
    expect(runtime.ended).toEqual([]);
  });

  it('removes only the list entry for remove_only and keeps files', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const serverDir = await makeTempDir('cubidock-del-server-');
    await writeFile(path.join(serverDir, 'notes.txt'), 'keep me', 'utf8');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    await store.add(makeRecord({ directory: serverDir }));
    const runtime = makeFakeRuntime();
    const result = await deleteServer({
      serverId: SERVER_ID,
      mode: 'remove_only',
      confirmed: true,
      serverStore: store,
      runtime,
      platform: PLATFORM,
    });
    expect(result).toEqual({
      ok: true,
      mode: 'remove_only',
      directoryDeleted: false,
      directoryMissing: false,
    });
    expect(await store.list()).toEqual([]);
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('keep me');
    expect(runtime.ended).toEqual([SERVER_ID]);
  });

  it('deletes a real server directory tree for delete_files', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const serverDir = await makeTempDir('cubidock-del-server-');
    await mkdir(path.join(serverDir, 'world'));
    await writeFile(path.join(serverDir, 'server.jar'), 'jar', 'utf8');
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'data', 'utf8');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    await store.add(makeRecord({ directory: serverDir }));
    const runtime = makeFakeRuntime();
    const result = await deleteServer({
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'My Server',
      serverStore: store,
      runtime,
      platform: PLATFORM,
      homeDir: await makeTempDir('cubidock-del-home-'),
    });
    expect(result).toEqual({
      ok: true,
      mode: 'delete_files',
      directoryDeleted: true,
      directoryMissing: false,
    });
    expect(await store.list()).toEqual([]);
    let exists = true;
    try {
      await readFile(path.join(serverDir, 'server.jar'));
    } catch {
      exists = false;
    }
    expect(exists).toBe(false);
    expect(runtime.ended).toEqual([SERVER_ID]);
  });

  it('reports a missing directory and still removes the registry entry', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const parent = await makeTempDir('cubidock-del-parent-');
    const missingDir = path.join(parent, 'gone');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    await store.add(makeRecord({ directory: missingDir }));
    const runtime = makeFakeRuntime();
    const result = await deleteServer({
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'My Server',
      serverStore: store,
      runtime,
      platform: PLATFORM,
      homeDir: await makeTempDir('cubidock-del-home-'),
    });
    expect(result).toEqual({
      ok: true,
      mode: 'delete_files',
      directoryDeleted: false,
      directoryMissing: true,
    });
    expect(await store.list()).toEqual([]);
  });

  it('refuses protected, home and unsafe directories without touching them', async () => {
    const configDir = await makeTempDir('cubidock-del-config-');
    const homeDir = await makeTempDir('cubidock-del-home-');
    const protectedRoot = await makeTempDir('cubidock-del-protected-');
    const serverDir = path.join(protectedRoot, 'servers', 'my-server');
    await mkdir(serverDir, { recursive: true });
    await writeFile(path.join(serverDir, 'notes.txt'), 'keep me', 'utf8');
    const store = createServerStore({ directory: configDir, platform: PLATFORM });
    const runtime = makeFakeRuntime();

    await store.add(makeRecord({ directory: homeDir }));
    expect(
      await deleteServer({
        serverId: SERVER_ID,
        mode: 'delete_files',
        confirmed: true,
        confirmName: 'My Server',
        serverStore: store,
        runtime,
        platform: PLATFORM,
        homeDir,
        protectedDirectories: [configDir, protectedRoot],
      }),
    ).toEqual({ ok: false, error: { code: 'unsafe_path' } });

    await store.add(
      makeRecord({ id: OTHER_ID, name: 'Other', directory: protectedRoot, port: 25566 }),
    );
    expect(
      await deleteServer({
        serverId: OTHER_ID,
        mode: 'delete_files',
        confirmed: true,
        confirmName: 'Other',
        serverStore: store,
        runtime,
        platform: PLATFORM,
        homeDir,
        protectedDirectories: [configDir, protectedRoot],
      }),
    ).toEqual({ ok: false, error: { code: 'unsafe_path' } });
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('keep me');
    expect(await store.list()).toHaveLength(2);
  });
});
