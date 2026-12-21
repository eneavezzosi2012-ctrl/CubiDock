import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installServer, EULA_FILE_CONTENT } from '../../src/modules/server-management/install';
import { createServerStore } from '../../src/modules/server-management/server-store';
import type { FetchLike, FetchResponseLike } from '../../src/modules/server-management/mojang-metadata';
import type { DownloadFetchLike, DownloadResponseLike } from '../../src/modules/server-management/download';
import type { ServerConfigInput } from '../../src/shared/servers';
import type { SettingsV1 } from '../../src/shared/settings';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-install-'));
  tempDirs.push(dir);
  return dir;
}

function sha1Of(data: Buffer): string {
  return createHash('sha1').update(data).digest('hex');
}

const SERVER_JAR_BYTES = Buffer.from('fake-server-jar-'.repeat(200));
const SERVER_SHA1 = sha1Of(SERVER_JAR_BYTES);

const VERSION_JSON = {
  id: '26.4.1',
  type: 'release',
  javaVersion: { component: 'java-runtime-epsilon', majorVersion: 25 },
  downloads: {
    server: {
      sha1: SERVER_SHA1,
      size: SERVER_JAR_BYTES.length,
      url: `https://piston-data.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
    },
  },
};
const VERSION_BYTES = Buffer.from(JSON.stringify(VERSION_JSON), 'utf8');
const VERSION_SHA1 = sha1Of(VERSION_BYTES);
const VERSION_URL = `https://piston-meta.mojang.com/v1/packages/${VERSION_SHA1}/26.4.1.json`;
const MANIFEST = {
  latest: { release: '26.4.1', snapshot: '26.4.1' },
  versions: [
    {
      id: '26.4.1',
      type: 'release',
      url: VERSION_URL,
      time: '2026-12-17T14:42:22+00:00',
      releaseTime: '2026-12-17T14:36:40+00:00',
      sha1: VERSION_SHA1,
      complianceLevel: 1,
    },
  ],
};

function responseFrom(bytes: Buffer): FetchResponseLike {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name.toLowerCase() === 'content-length' ? String(bytes.length) : null) },
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}

function metadataFetch(): FetchLike {
  return async (url) => {
    if (url.includes('version_manifest_v2.json')) {
      return responseFrom(Buffer.from(JSON.stringify(MANIFEST), 'utf8'));
    }
    if (url === VERSION_URL) {
      return responseFrom(VERSION_BYTES);
    }
    throw new Error(`unexpected metadata url ${url}`);
  };
}

function downloadFetch(bytes: Buffer): DownloadFetchLike {
  return async () => {
    const response: DownloadResponseLike = {
      ok: true,
      status: 200,
      headers: { get: (name) => (name.toLowerCase() === 'content-length' ? String(bytes.length) : null) },
      body: {
        getReader: () => {
          let sent = false;
          return {
            read: async () => {
              if (sent) {
                return { done: true };
              }
              sent = true;
              return { done: false, value: new Uint8Array(bytes) };
            },
          };
        },
      },
    };
    return response;
  };
}

function makeSettings(overrides: Partial<SettingsV1> = {}): SettingsV1 {
  return {
    schemaVersion: 1,
    theme: 'light',
    defaultServerDirectory: '/home/user/Documents/CubiDock/servers',
    downloadDirectory: '/home/user/Downloads/CubiDock',
    ram: { minRamMb: 512, maxRamMb: 2048 },
    notifications: true,
    logRetentionDays: 14,
    language: 'en',
    ...overrides,
  };
}

function makeConfig(directory: string, overrides: Partial<ServerConfigInput> = {}): ServerConfigInput {
  return {
    name: 'My Server',
    directory,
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
    ...overrides,
  };
}

const JAVA_OK = async () => ({
  ok: true as const,
  runtime: { path: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java', versionString: '25.0.5.1', major: 25 },
});

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('installServer', () => {
  it('installs files, writes the EULA only after acceptance and registers the server', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'servers', 'my-server');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const progress: string[] = [];
    const result = await installServer({
      config: makeConfig(serverDir),
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix',
      serverStore: store,
      settings: makeSettings({ ram: { minRamMb: 1024, maxRamMb: 2048 } }),
      metadataOptions: { fetchFn: metadataFetch() },
      downloadOptions: { fetchFn: downloadFetch(SERVER_JAR_BYTES) },
      validateJava: JAVA_OK,
      now: () => new Date('2026-12-18T10:00:00.000Z'),
      idGenerator: () => '123e4567-e89b-12d3-a456-426614174000',
      onProgress: (event) => progress.push(event.phase),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.server).toMatchObject({
      id: '123e4567-e89b-12d3-a456-426614174000',
      name: 'My Server',
      edition: 'java',
      versionId: '26.4.1',
      versionType: 'release',
      directory: serverDir,
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      ramMinMb: 1024,
      ramMaxMb: 2048,
      createdAt: '2026-12-18T10:00:00.000Z',
    });
    expect(progress[0]).toBe('metadata');
    expect(progress).toContain('download');
    expect(progress[progress.length - 1]).toBe('done');

    expect(await readFile(path.join(serverDir, 'server.jar'))).toEqual(SERVER_JAR_BYTES);
    expect(await readFile(path.join(serverDir, 'eula.txt'), 'utf8')).toBe(EULA_FILE_CONTENT);
    const properties = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(properties).toContain('server-port=25565');
    expect(properties).toContain('level-name=world');
    expect(await readdir(serverDir)).toEqual(['eula.txt', 'server.jar', 'server.properties']);
    expect(await store.list()).toEqual([result.server]);
  });

  it('caps -Xms at the server max RAM', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'server');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const result = await installServer({
      config: makeConfig(serverDir, { ramMaxMb: 512 }),
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix',
      serverStore: store,
      settings: makeSettings({ ram: { minRamMb: 1024, maxRamMb: 2048 } }),
      metadataOptions: { fetchFn: metadataFetch() },
      downloadOptions: { fetchFn: downloadFetch(SERVER_JAR_BYTES) },
      validateJava: JAVA_OK,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.server.edition).toBe('java');
      if (result.server.edition === 'java') {
        expect(result.server.ramMinMb).toBe(512);
        expect(result.server.ramMaxMb).toBe(512);
      }
    }
  });

  it('requires explicit EULA acceptance before creating anything', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'server');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    for (const eulaAccepted of [false, 'true', 1, null, undefined]) {
      const result = await installServer({
        config: makeConfig(serverDir),
        versionId: '26.4.1',
        javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
        eulaAccepted,
        platform: 'posix',
        serverStore: store,
        settings: makeSettings(),
        metadataOptions: { fetchFn: metadataFetch() },
        downloadOptions: { fetchFn: downloadFetch(SERVER_JAR_BYTES) },
        validateJava: JAVA_OK,
      });
      expect(result).toEqual({ ok: false, error: { code: 'eula_required' } });
    }
    expect(await readdir(root)).toEqual([]);
  });

  it('refuses a non-empty target directory and leaves existing files untouched', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'existing');
    await mkdir(serverDir, { recursive: true });
    await writeFile(path.join(serverDir, 'world.txt'), 'keep me', 'utf8');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const result = await installServer({
      config: makeConfig(serverDir),
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix',
      serverStore: store,
      settings: makeSettings(),
      metadataOptions: { fetchFn: metadataFetch() },
      downloadOptions: { fetchFn: downloadFetch(SERVER_JAR_BYTES) },
      validateJava: JAVA_OK,
    });
    expect(result).toEqual({ ok: false, error: { code: 'directory_not_empty' } });
    expect(await readdir(serverDir)).toEqual(['world.txt']);
    expect(await readFile(path.join(serverDir, 'world.txt'), 'utf8')).toBe('keep me');
  });

  it('blocks incompatible Java and accepts newer Java with a warning handled by the UI', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'server');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const base = {
      config: makeConfig(serverDir),
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-21-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix' as const,
      serverStore: store,
      settings: makeSettings(),
      metadataOptions: { fetchFn: metadataFetch() },
      downloadOptions: { fetchFn: downloadFetch(SERVER_JAR_BYTES) },
    };
    const incompatible = await installServer({
      ...base,
      validateJava: async () => ({
        ok: true,
        runtime: { path: '/jvm/21/bin/java', versionString: '21.0.2', major: 21 },
      }),
    });
    expect(incompatible).toEqual({ ok: false, error: { code: 'java_incompatible' } });
    expect(await readdir(root)).toEqual([]);

    const newer = await installServer({
      ...base,
      validateJava: async () => ({
        ok: true,
        runtime: { path: '/jvm/30/bin/java', versionString: '30.0.1', major: 30 },
      }),
    });
    expect(newer.ok).toBe(true);

    const invalid = await installServer({
      ...base,
      config: makeConfig(path.join(root, 'server2'), { name: 'Invalid Java Server' }),
      validateJava: async () => ({ ok: false, error: { code: 'not_java' } }),
    });
    expect(invalid).toEqual({ ok: false, error: { code: 'java_invalid' } });
  });

  it('cleans up created files and directories on download failure', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'servers', 'new-server');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const wrongBytes = Buffer.alloc(SERVER_JAR_BYTES.length, 'x');
    const result = await installServer({
      config: makeConfig(serverDir),
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix',
      serverStore: store,
      settings: makeSettings(),
      metadataOptions: { fetchFn: metadataFetch() },
      downloadOptions: { fetchFn: downloadFetch(wrongBytes) },
      validateJava: JAVA_OK,
    });
    expect(result).toEqual({
      ok: false,
      error: { code: 'download', downloadCode: 'hash_mismatch' },
    });
    expect(await readdir(root)).toEqual([]);
    expect(await store.list()).toEqual([]);
  });

  it('leaves a pre-existing empty directory empty on failure', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'empty');
    await mkdir(serverDir);
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const result = await installServer({
      config: makeConfig(serverDir),
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix',
      serverStore: store,
      settings: makeSettings(),
      metadataOptions: { fetchFn: metadataFetch() },
      downloadOptions: { fetchFn: downloadFetch(Buffer.from('wrong')) },
      validateJava: JAVA_OK,
    });
    expect(result.ok).toBe(false);
    expect(await readdir(serverDir)).toEqual([]);
  });

  it('rejects invalid config, unknown versions and duplicate names with cleanup', async () => {
    const root = await makeTempDir();
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const base = {
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix' as const,
      serverStore: store,
      settings: makeSettings(),
      metadataOptions: { fetchFn: metadataFetch() },
      downloadOptions: { fetchFn: downloadFetch(SERVER_JAR_BYTES) },
      validateJava: JAVA_OK,
    };
    const invalidConfig = await installServer({
      ...base,
      config: makeConfig(path.join(root, 'a'), { port: 0 }),
    });
    expect(invalidConfig).toMatchObject({ ok: false, error: { code: 'validation' } });

    const unknownVersion = await installServer({
      ...base,
      config: makeConfig(path.join(root, 'b')),
      versionId: '0.0.0',
    });
    expect(unknownVersion).toMatchObject({ ok: false, error: { code: 'validation' } });

    const first = await installServer({
      ...base,
      config: makeConfig(path.join(root, 'first')),
    });
    expect(first.ok).toBe(true);
    const duplicate = await installServer({
      ...base,
      config: makeConfig(path.join(root, 'second'), { name: 'my server' }),
    });
    expect(duplicate).toEqual({ ok: false, error: { code: 'duplicate_name' } });
    expect(await readdir(path.join(root, 'second')).catch(() => [])).toEqual([]);
    expect((await store.list()).length).toBe(1);
  });

  it('rejects duplicate names and directories before creating the target directory or downloading', async () => {
    const root = await makeTempDir();
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const firstDir = path.join(root, 'first');
    const base = {
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix' as const,
      serverStore: store,
      settings: makeSettings(),
      metadataOptions: { fetchFn: metadataFetch() },
      validateJava: JAVA_OK,
    };
    const first = await installServer({
      ...base,
      config: makeConfig(firstDir),
      downloadOptions: { fetchFn: downloadFetch(SERVER_JAR_BYTES) },
    });
    expect(first.ok).toBe(true);

    let downloadCalls = 0;
    const baseDownload = downloadFetch(SERVER_JAR_BYTES);
    const trackedFetch: DownloadFetchLike = async (url, init) => {
      downloadCalls += 1;
      return baseDownload(url, init);
    };

    const duplicateNameDir = path.join(root, 'duplicate-name');
    const duplicateName = await installServer({
      ...base,
      config: makeConfig(duplicateNameDir, { name: 'MY SERVER' }),
      downloadOptions: { fetchFn: trackedFetch },
    });
    expect(duplicateName).toEqual({ ok: false, error: { code: 'duplicate_name' } });
    expect(downloadCalls).toBe(0);
    await expect(stat(duplicateNameDir)).rejects.toMatchObject({ code: 'ENOENT' });

    const duplicateDirectory = await installServer({
      ...base,
      config: makeConfig(firstDir, { name: 'Other Name' }),
      downloadOptions: { fetchFn: trackedFetch },
    });
    expect(duplicateDirectory).toEqual({
      ok: false,
      error: { code: 'duplicate_directory' },
    });
    expect(downloadCalls).toBe(0);
    expect((await store.list()).length).toBe(1);
  });
});
