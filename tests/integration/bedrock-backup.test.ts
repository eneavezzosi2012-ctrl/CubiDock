import { lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { verifyBackupArchive } from '../../src/modules/backups/archive';
import {
  createBackup,
  listBackups,
  restoreBackup,
} from '../../src/modules/backups/backup-service';
import type { BedrockServerRecord } from '../../src/shared/server-registry';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-bedrock-backup-'));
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

const FIXED_NOW = () => new Date('2026-12-21T10:15:30.000Z');

function makeRecord(directory: string): BedrockServerRecord {
  return {
    id: '423e4567-e89b-12d3-a456-426614174000',
    name: 'Bedrock Backups',
    edition: 'bedrock',
    versionId: '1.26.71.1',
    versionType: 'release',
    directory,
    port: 19132,
    udpPorts: '',
    maxPlayers: 10,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'Bedrock level',
    serverName: 'Dedicated Server',
    onlineMode: true,
    allowList: true,
    viewDistance: 32,
    licenseAcceptedAt: '2026-12-21T09:00:00.000Z',
    createdAt: '2026-12-21T09:00:00.000Z',
  };
}

async function setupBedrockServer(): Promise<string> {
  const dir = await makeTempDir();
  await writeFile(path.join(dir, 'server.properties'), 'level-name=Bedrock level\nserver-port=19132\n', 'utf8');
  await writeFile(path.join(dir, 'allowlist.json'), '[]\n', 'utf8');
  await writeFile(path.join(dir, 'permissions.json'), '{"root":true}\n', 'utf8');
  await mkdir(path.join(dir, 'config/default'), { recursive: true });
  await writeFile(path.join(dir, 'config/default/permissions.json'), '{"default":true}\n', 'utf8');
  await mkdir(path.join(dir, 'worlds/Bedrock level/region'), { recursive: true });
  await writeFile(path.join(dir, 'worlds/Bedrock level/level.dat'), 'level-v1', 'utf8');
  await writeFile(path.join(dir, 'worlds/Bedrock level/region/r.0.0.mca'), 'region-v1', 'utf8');
  await writeFile(path.join(dir, 'bedrock_server.exe'), 'exe-bytes', 'utf8');
  for (const excluded of ['behavior_packs', 'resource_packs', 'definitions', 'structures', 'world_templates', 'logs']) {
    await mkdir(path.join(dir, excluded), { recursive: true });
    await writeFile(path.join(dir, excluded, 'keep.txt'), `${excluded}-v1`, 'utf8');
  }
  return dir;
}

describe('Bedrock backup integration', () => {
  it('backs up only the world and selected config files and restores them', async () => {
    const dir = await setupBedrockServer();
    const record = makeRecord(dir);
    const created = await createBackup({ server: record, status: 'stopped', platform: 'posix', now: FIXED_NOW });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }
    expect(created.backup).toMatchObject({
      fileName: 'backup-20261221-101530.tar.gz',
      readable: true,
      worldDirectory: 'Bedrock level',
      worldParent: 'worlds',
    });
    const archivePath = path.join(dir, 'backups', created.backup.fileName);
    const verified = await verifyBackupArchive(archivePath, 'posix');
    expect(verified.ok).toBe(true);
    if (!verified.ok) {
      return;
    }
    expect(verified.manifest.worldParent).toBe('worlds');
    expect(verified.manifest.worldDirectory).toBe('Bedrock level');
    const paths = verified.manifest.files.map((file) => file.path).sort();
    expect(paths).toEqual([
      'allowlist.json',
      'config/default/permissions.json',
      'permissions.json',
      'server.properties',
      'worlds/Bedrock level/level.dat',
      'worlds/Bedrock level/region/r.0.0.mca',
    ]);
    for (const forbidden of [
      'bedrock_server.exe',
      'behavior_packs',
      'resource_packs',
      'definitions',
      'structures',
      'world_templates',
      'logs',
      'backups',
    ]) {
      expect(paths.some((item) => item === forbidden || item.startsWith(`${forbidden}/`))).toBe(false);
    }

    const listed = await listBackups(dir, { platform: 'posix', now: FIXED_NOW });
    expect(listed).toEqual({ ok: true, backups: [created.backup] });

    await writeFile(path.join(dir, 'worlds/Bedrock level/level.dat'), 'level-changed', 'utf8');
    await writeFile(path.join(dir, 'worlds/Bedrock level/region/r.0.0.mca'), 'region-changed', 'utf8');
    await writeFile(path.join(dir, 'server.properties'), 'level-name=Bedrock level\nserver-port=20000\n', 'utf8');
    await writeFile(path.join(dir, 'allowlist.json'), '["changed"]\n', 'utf8');
    await rm(path.join(dir, 'config'), { recursive: true, force: true });
    await rm(path.join(dir, 'permissions.json'));

    const restored = await restoreBackup({
      server: record,
      status: 'stopped',
      fileName: created.backup.fileName,
      confirmed: true,
      platform: 'posix',
      now: () => new Date('2026-12-21T11:00:00.000Z'),
    });
    expect(restored.ok).toBe(true);
    if (!restored.ok) {
      return;
    }
    expect(restored.backup).toMatchObject({
      worldDirectory: 'Bedrock level',
      worldParent: 'worlds',
    });
    expect(await readFile(path.join(dir, 'worlds/Bedrock level/level.dat'), 'utf8')).toBe('level-v1');
    expect(await readFile(path.join(dir, 'worlds/Bedrock level/region/r.0.0.mca'), 'utf8')).toBe('region-v1');
    expect(await readFile(path.join(dir, 'server.properties'), 'utf8')).toContain('server-port=19132');
    expect(await readFile(path.join(dir, 'allowlist.json'), 'utf8')).toBe('[]\n');
    expect(await readFile(path.join(dir, 'config/default/permissions.json'), 'utf8')).toBe(
      '{"default":true}\n',
    );
    expect(await readFile(path.join(dir, 'permissions.json'), 'utf8')).toBe('{"root":true}\n');
    expect(await readFile(path.join(dir, 'bedrock_server.exe'), 'utf8')).toBe('exe-bytes');
    expect(await readFile(path.join(dir, 'behavior_packs/keep.txt'), 'utf8')).toBe('behavior_packs-v1');
    expect((await lstat(restored.safetyBackup.fileName ? path.join(dir, 'backups', restored.safetyBackup.fileName) : '')).isFile()).toBe(true);
    expect((await readdir(path.join(dir, 'backups'))).length).toBe(2);
  });
});
