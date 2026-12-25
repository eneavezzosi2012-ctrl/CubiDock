import { createHash } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { importBedrockServer } from '../../src/modules/bedrock-runtime/package-import';
import { createServerStore } from '../../src/modules/server-management/server-store';
import type { BedrockConfigInput } from '../../src/shared/bedrock';
import type { BedrockServerRecord } from '../../src/shared/server-registry';
import { buildFixtureZip, minimalBedrockZipEntries } from '../helpers/bedrock-zip';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-bedrock-import-'));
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

const FIXED_NOW = () => new Date('2026-12-21T12:00:00.000Z');

function makeConfig(directory: string, overrides: Partial<BedrockConfigInput> = {}): BedrockConfigInput {
  return {
    name: 'My Bedrock Server',
    directory,
    port: 19140,
    udpPorts: '19140-19150',
    maxPlayers: 12,
    gameMode: 'creative',
    difficulty: 'normal',
    worldName: 'Bedrock level',
    serverName: 'CubiDock Test',
    onlineMode: false,
    allowList: false,
    viewDistance: 24,
    ...overrides,
  };
}

async function writeFixtureZip(
  entries: Parameters<typeof buildFixtureZip>[0],
  fileName = 'bedrock-server-1.26.71.1.zip',
): Promise<{ zipPath: string; sha256: string; fileName: string }> {
  const dir = await makeTempDir();
  const zipPath = path.join(dir, fileName);
  const data = buildFixtureZip(entries);
  await writeFile(zipPath, data);
  return { zipPath, sha256: createHash('sha256').update(data).digest('hex'), fileName };
}

describe('Bedrock guided import integration', () => {
  it('verifies, extracts, updates server.properties and registers the server', async () => {
    const root = await makeTempDir();
    const configDir = path.join(root, 'config');
    const serverDir = path.join(root, 'servers', 'bedrock-one');
    const store = createServerStore({ directory: configDir, platform: 'posix' });
    const zip = await writeFixtureZip(minimalBedrockZipEntries());
    const progress: string[] = [];
    const result = await importBedrockServer({
      config: makeConfig(serverDir),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      expectedSha256: zip.sha256.toUpperCase(),
      platform: 'posix',
      serverStore: store,
      now: FIXED_NOW,
      onProgress: (event) => progress.push(event.phase),
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.server).toMatchObject({
      name: 'My Bedrock Server',
      edition: 'bedrock',
      versionId: '1.26.71.1',
      versionType: 'release',
      directory: serverDir,
      port: 19140,
      udpPorts: '19140-19150',
      maxPlayers: 12,
      gameMode: 'creative',
      difficulty: 'normal',
      worldName: 'Bedrock level',
      serverName: 'CubiDock Test',
      onlineMode: false,
      allowList: false,
      viewDistance: 24,
      licenseAcceptedAt: '2026-12-21T12:00:00.000Z',
      createdAt: '2026-12-21T12:00:00.000Z',
    });
    expect(result.zipInfo).toEqual({
      sha256: zip.sha256,
      versionId: '1.26.71.1',
      entries: 6,
      uncompressedBytes: expect.any(Number),
    });
    expect(progress).toEqual(['metadata', 'writing', 'done']);

    const properties = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(properties).toContain('server-port=19140');
    expect(properties).toContain('server-udp-ports=19140-19150');
    expect(properties).toContain('server-portv6=19133');
    expect(properties).toContain('server-name=CubiDock Test');
    expect(properties).toContain('unknown-key=keep-me');
    expect(properties).toContain('# custom-comment');
    expect(await readFile(path.join(serverDir, 'bedrock_server.exe'), 'utf8')).toBe(
      'synthetic executable fixture',
    );
    expect(await readFile(path.join(serverDir, 'allowlist.json'), 'utf8')).toBe('[]\n');
    expect(await readFile(path.join(serverDir, 'config/default/permissions.json'), 'utf8')).toBe(
      '{}\n',
    );

    const reloaded = createServerStore({ directory: configDir, platform: 'posix' });
    const loaded = await reloaded.load();
    expect(loaded.registry.schemaVersion).toBe(2);
    expect(loaded.registry.servers).toEqual([result.server]);
    const stored = loaded.registry.servers[0] as BedrockServerRecord;
    expect(stored.licenseAcceptedAt).toBe('2026-12-21T12:00:00.000Z');
  });

  it('requires the license acknowledgement before touching the target directory', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'not-created');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const zip = await writeFixtureZip(minimalBedrockZipEntries());
    const result = await importBedrockServer({
      config: makeConfig(serverDir),
      zipPath: zip.zipPath,
      licenseAccepted: false,
      platform: 'posix',
      serverStore: store,
    });
    expect(result).toEqual({ ok: false, error: { code: 'license_required' } });
    expect(await lstat(serverDir).catch(() => null)).toBeNull();
  });

  it('rejects a hash mismatch and leaves no target directory', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'hash-target');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const zip = await writeFixtureZip(minimalBedrockZipEntries());
    const result = await importBedrockServer({
      config: makeConfig(serverDir),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      expectedSha256: '0'.repeat(64),
      platform: 'posix',
      serverStore: store,
    });
    expect(result).toEqual({ ok: false, error: { code: 'hash_mismatch' } });
    expect(await lstat(serverDir).catch(() => null)).toBeNull();
  });

  it('rejects packages without bedrock_server.exe and cleans up extracted files', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'missing-target');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const zip = await writeFixtureZip([{ name: 'server.properties', data: 'server-port=19132\n' }]);
    const result = await importBedrockServer({
      config: makeConfig(serverDir),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(result).toEqual({ ok: false, error: { code: 'missing_required_files' } });
    expect(await lstat(serverDir).catch(() => null)).toBeNull();
  });

  it('rejects unsafe entries and cleans up extracted files', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'unsafe-target');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const zip = await writeFixtureZip([
      { name: 'bedrock_server.exe', data: 'exe' },
      { name: '../escape.txt', data: 'evil' },
    ]);
    const result = await importBedrockServer({
      config: makeConfig(serverDir),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(result).toEqual({ ok: false, error: { code: 'unsafe_zip' } });
    expect(await lstat(serverDir).catch(() => null)).toBeNull();
    expect(await lstat(path.join(root, 'escape.txt')).catch(() => null)).toBeNull();
  });

  it('rejects duplicate names and directories and validates the ZIP path', async () => {
    const root = await makeTempDir();
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const firstDir = path.join(root, 'first');
    const zip = await writeFixtureZip(minimalBedrockZipEntries());
    const first = await importBedrockServer({
      config: makeConfig(firstDir),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(first.ok).toBe(true);
    const duplicateName = await importBedrockServer({
      config: makeConfig(path.join(root, 'second'), { name: 'my bedrock server' }),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(duplicateName).toEqual({ ok: false, error: { code: 'duplicate_name' } });
    const duplicateDir = await importBedrockServer({
      config: makeConfig(firstDir, { name: 'Another Bedrock' }),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(duplicateDir).toEqual({ ok: false, error: { code: 'duplicate_directory' } });
    const duplicateDirNormalized = await importBedrockServer({
      config: makeConfig(`${firstDir}/`, { name: 'Trailing Slash Bedrock' }),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(duplicateDirNormalized).toEqual({ ok: false, error: { code: 'duplicate_directory' } });
    const invalidZipPath = await importBedrockServer({
      config: makeConfig(path.join(root, 'third'), { name: 'Third Bedrock' }),
      zipPath: 'relative.zip',
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(invalidZipPath).toMatchObject({ ok: false, error: { code: 'validation' } });
  });

  it('preserves a pre-existing empty target directory after a failed import', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'existing-empty');
    await mkdir(serverDir, { recursive: true });
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const zip = await writeFixtureZip([{ name: 'server.properties', data: 'server-port=19132\n' }]);
    const result = await importBedrockServer({
      config: makeConfig(serverDir),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(result).toEqual({ ok: false, error: { code: 'missing_required_files' } });
    const info = await lstat(serverDir).catch(() => null);
    expect(info?.isDirectory()).toBe(true);
    expect(await readdir(serverDir)).toEqual([]);
  });

  it('rejects a non-empty target directory and invalid configuration', async () => {
    const root = await makeTempDir();
    const target = path.join(root, 'occupied');
    const zip = await writeFixtureZip(minimalBedrockZipEntries());
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    await import('node:fs/promises').then((fs) => fs.mkdir(target, { recursive: true }));
    await writeFile(path.join(target, 'keep.txt'), 'keep', 'utf8');
    const nonEmpty = await importBedrockServer({
      config: makeConfig(target),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(nonEmpty).toEqual({ ok: false, error: { code: 'directory_not_empty' } });
    expect(await readFile(path.join(target, 'keep.txt'), 'utf8')).toBe('keep');
    const invalid = await importBedrockServer({
      config: makeConfig(path.join(root, 'invalid'), { port: 0 }),
      zipPath: zip.zipPath,
      licenseAccepted: true,
      platform: 'posix',
      serverStore: store,
    });
    expect(invalid).toMatchObject({
      ok: false,
      error: { code: 'validation', issues: [{ path: 'port' }] },
    });
  });
});
