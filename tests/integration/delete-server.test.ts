import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { deleteServer } from '../../src/modules/server-management/delete';
import { createServerRuntime, type ServerRuntime } from '../../src/modules/server-management/lifecycle';
import { createServerStore } from '../../src/modules/server-management/server-store';
import type { ServerRecordV1 } from '../../src/shared/server-registry';

const execFileAsync = promisify(execFile);

const FIXTURE_SOURCE = `
import java.io.BufferedReader;
import java.io.InputStreamReader;

public class FixtureServer {
  public static void main(String[] args) throws Exception {
    System.out.println("Fixture server starting");
    System.out.flush();
    BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
    String line;
    while ((line = reader.readLine()) != null) {
      System.out.println("Got command: " + line);
      System.out.flush();
      if (line.trim().equals("stop")) {
        Thread.sleep(100);
        System.out.println("Stopping");
        System.out.flush();
        return;
      }
    }
  }
}
`;

const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';
const tempDirs: string[] = [];
const liveRuntimes: ServerRuntime[] = [];
let fixtureJar = '';
let fixtureBuildDir = '';

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeServerDir(): Promise<string> {
  const dir = await makeTempDir('cubidock-del-real-');
  await copyFile(fixtureJar, path.join(dir, 'server.jar'));
  await writeFile(path.join(dir, 'notes.txt'), 'hello\n', 'utf8');
  await mkdir(path.join(dir, 'world'));
  await writeFile(path.join(dir, 'world', 'level.dat'), 'world-data', 'utf8');
  return dir;
}

function makeRecord(directory: string, overrides: Partial<ServerRecordV1> = {}): ServerRecordV1 {
  return {
    id: SERVER_ID,
    name: 'Fixture Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory,
    javaExecutablePath: '/usr/bin/java',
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

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for condition');
}

beforeAll(async () => {
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-del-fixture-'));
  const sourceDir = path.join(fixtureBuildDir, 'src');
  const classesDir = path.join(fixtureBuildDir, 'classes');
  await mkdir(sourceDir, { recursive: true });
  await mkdir(classesDir, { recursive: true });
  await writeFile(path.join(sourceDir, 'FixtureServer.java'), FIXTURE_SOURCE, 'utf8');
  await execFileAsync('javac', ['-d', classesDir, path.join(sourceDir, 'FixtureServer.java')]);
  fixtureJar = path.join(fixtureBuildDir, 'fixture-server.jar');
  await execFileAsync('jar', [
    '--create',
    '--file',
    fixtureJar,
    '--main-class',
    'FixtureServer',
    '-C',
    classesDir,
    '.',
  ]);
});

afterAll(async () => {
  if (fixtureBuildDir.length > 0) {
    await rm(fixtureBuildDir, { recursive: true, force: true });
  }
});

afterEach(async () => {
  for (const runtime of liveRuntimes.splice(0)) {
    await runtime.shutdownAll().catch(() => undefined);
    runtime.dispose();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('safe server deletion with real files and a real Java process', () => {
  it('blocks disk deletion while the real server runs, then deletes the directory after stop', async () => {
    const configDir = await makeTempDir('cubidock-del-cfg-');
    const serverDir = await makeServerDir();
    const store = createServerStore({ directory: configDir, platform: 'posix' });
    await store.add(makeRecord(serverDir));
    const runtime = createServerRuntime({ serverStore: store, platform: 'posix', stopTimeoutMs: 5_000 });
    liveRuntimes.push(runtime);

    const started = await runtime.start(SERVER_ID);
    expect(started.ok).toBe(true);
    expect(runtime.getSnapshot(SERVER_ID)?.status).toBe('running');

    const blocked = await deleteServer({
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'Fixture Server',
      serverStore: store,
      runtime,
      platform: 'posix',
      homeDir: await makeTempDir('cubidock-del-home-'),
      protectedDirectories: [configDir],
    });
    expect(blocked).toEqual({ ok: false, error: { code: 'server_active' } });
    expect(await exists(path.join(serverDir, 'server.jar'))).toBe(true);
    expect(await store.list()).toHaveLength(1);
    expect(runtime.getSnapshot(SERVER_ID)?.status).toBe('running');

    const blockedRemoveOnly = await deleteServer({
      serverId: SERVER_ID,
      mode: 'remove_only',
      confirmed: true,
      serverStore: store,
      runtime,
      platform: 'posix',
    });
    expect(blockedRemoveOnly).toEqual({ ok: false, error: { code: 'server_active' } });

    const stopped = await runtime.stop(SERVER_ID);
    expect(stopped.ok).toBe(true);
    await waitFor(() => runtime.getSnapshot(SERVER_ID)?.status === 'stopped');

    const deleted = await deleteServer({
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'Fixture Server',
      serverStore: store,
      runtime,
      platform: 'posix',
      homeDir: await makeTempDir('cubidock-del-home-'),
      protectedDirectories: [configDir],
    });
    expect(deleted).toEqual({
      ok: true,
      mode: 'delete_files',
      directoryDeleted: true,
      directoryMissing: false,
    });
    expect(await exists(serverDir)).toBe(false);
    expect(await store.list()).toEqual([]);
  });

  it('removes only the registry entry for remove_only and keeps every file', async () => {
    const configDir = await makeTempDir('cubidock-del-cfg-');
    const serverDir = await makeServerDir();
    const store = createServerStore({ directory: configDir, platform: 'posix' });
    await store.add(makeRecord(serverDir));
    const runtime = createServerRuntime({ serverStore: store, platform: 'posix' });
    liveRuntimes.push(runtime);

    const result = await deleteServer({
      serverId: SERVER_ID,
      mode: 'remove_only',
      confirmed: true,
      serverStore: store,
      runtime,
      platform: 'posix',
    });
    expect(result).toEqual({
      ok: true,
      mode: 'remove_only',
      directoryDeleted: false,
      directoryMissing: false,
    });
    expect(await store.list()).toEqual([]);
    expect(await readFile(path.join(serverDir, 'server.jar'))).toBeTruthy();
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('hello\n');
    expect(await readFile(path.join(serverDir, 'world', 'level.dat'), 'utf8')).toBe('world-data');
  });

  it('deletes nested files but unlinks symlinks without following them', async () => {
    const configDir = await makeTempDir('cubidock-del-cfg-');
    const serverDir = await makeServerDir();
    const outside = await makeTempDir('cubidock-del-outside-');
    await writeFile(path.join(outside, 'secret.txt'), 'do not touch\n', 'utf8');
    await mkdir(path.join(outside, 'sub'));
    await writeFile(path.join(outside, 'sub', 'nested.txt'), 'nested\n', 'utf8');
    await symlink(outside, path.join(serverDir, 'external-link'));
    await symlink(path.join(outside, 'secret.txt'), path.join(serverDir, 'secret-link.txt'));
    const store = createServerStore({ directory: configDir, platform: 'posix' });
    await store.add(makeRecord(serverDir));
    const runtime = createServerRuntime({ serverStore: store, platform: 'posix' });
    liveRuntimes.push(runtime);

    const result = await deleteServer({
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'Fixture Server',
      serverStore: store,
      runtime,
      platform: 'posix',
      homeDir: await makeTempDir('cubidock-del-home-'),
      protectedDirectories: [configDir],
    });
    expect(result).toMatchObject({ ok: true, directoryDeleted: true });
    expect(await exists(serverDir)).toBe(false);
    expect(await readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('do not touch\n');
    expect(await readFile(path.join(outside, 'sub', 'nested.txt'), 'utf8')).toBe('nested\n');
  });

  it('refuses a registered directory that is a symlink and leaves the external target intact', async () => {
    const configDir = await makeTempDir('cubidock-del-cfg-');
    const outside = await makeTempDir('cubidock-del-target-');
    await writeFile(path.join(outside, 'secret.txt'), 'do not touch\n', 'utf8');
    const linkDir = path.join(await makeTempDir('cubidock-del-linkparent-'), 'linked-server');
    await symlink(outside, linkDir);
    const store = createServerStore({ directory: configDir, platform: 'posix' });
    await store.add(makeRecord(linkDir));
    const runtime = createServerRuntime({ serverStore: store, platform: 'posix' });
    liveRuntimes.push(runtime);

    const result = await deleteServer({
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'Fixture Server',
      serverStore: store,
      runtime,
      platform: 'posix',
      homeDir: await makeTempDir('cubidock-del-home-'),
      protectedDirectories: [configDir],
    });
    expect(result).toEqual({ ok: false, error: { code: 'unsafe_path' } });
    expect(await exists(outside)).toBe(true);
    expect(await readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('do not touch\n');
    expect(await store.list()).toHaveLength(1);
  });

  it('removes the entry and reports a missing directory', async () => {
    const configDir = await makeTempDir('cubidock-del-cfg-');
    const parent = await makeTempDir('cubidock-del-parent-');
    const missingDir = path.join(parent, 'missing-server');
    const store = createServerStore({ directory: configDir, platform: 'posix' });
    await store.add(makeRecord(missingDir));
    const runtime = createServerRuntime({ serverStore: store, platform: 'posix' });
    liveRuntimes.push(runtime);

    const result = await deleteServer({
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'Fixture Server',
      serverStore: store,
      runtime,
      platform: 'posix',
      homeDir: await makeTempDir('cubidock-del-home-'),
      protectedDirectories: [configDir],
    });
    expect(result).toEqual({
      ok: true,
      mode: 'delete_files',
      directoryDeleted: false,
      directoryMissing: true,
    });
    expect(await store.list()).toEqual([]);
  });
});
