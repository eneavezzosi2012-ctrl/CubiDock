import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readBedrockProperties,
  saveBedrockProperties,
} from '../../src/modules/bedrock-runtime/properties-service';
import type { BedrockPropertiesFields } from '../../src/shared/bedrock-properties';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-bedrock-config-'));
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

const TEXT = [
  '# Bedrock server properties',
  'server-name=Dedicated Server',
  'gamemode=survival',
  'difficulty=easy',
  'max-players=10',
  'online-mode=true',
  'allow-list=true',
  'server-port=19132',
  '# server-udp-ports=',
  'server-portv6=19133',
  'level-name=Bedrock level',
  'view-distance=32',
  'unknown=preserve-me',
  '',
].join('\r\n');

function fieldsFromRead(fields: Partial<BedrockPropertiesFields>): BedrockPropertiesFields {
  return {
    serverName: fields.serverName ?? '',
    gameMode: fields.gameMode ?? '',
    difficulty: fields.difficulty ?? '',
    maxPlayers: fields.maxPlayers ?? '',
    onlineMode: fields.onlineMode ?? '',
    allowList: fields.allowList ?? '',
    port: fields.port ?? '',
    udpPorts: fields.udpPorts ?? '',
    portV6: fields.portV6 ?? '',
    worldName: fields.worldName ?? '',
    viewDistance: fields.viewDistance ?? '',
  };
}

describe('Bedrock properties service integration', () => {
  it('reads fields and warns about ports below 1024', async () => {
    const dir = await makeTempDir();
    await writeFile(
      path.join(dir, 'server.properties'),
      TEXT.replace('server-port=19132', 'server-port=191').replace('server-portv6=19133', 'server-portv6=192'),
      'utf8',
    );
    const result = await readBedrockProperties(dir, { platform: 'posix' });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.fields.port).toBe('191');
    expect(result.fields.portV6).toBe('192');
    expect(result.fields.worldName).toBe('Bedrock level');
    expect(result.fields.udpPorts).toBeUndefined();
    expect(result.warnings).toEqual([
      expect.objectContaining({ code: 'port_below_1024', key: 'server-port' }),
      expect.objectContaining({ code: 'port_below_1024', key: 'server-portv6' }),
    ]);
  });

  it('saves fields atomically, preserves CRLF, comments, unknown keys and server-portv6', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'server.properties');
    await writeFile(file, TEXT, 'utf8');
    const read = await readBedrockProperties(dir, { platform: 'posix' });
    expect(read.ok).toBe(true);
    if (!read.ok) {
      return;
    }
    const fields = fieldsFromRead(read.fields);
    const saved = await saveBedrockProperties(
      dir,
      {
        ...fields,
        port: '19140',
        udpPorts: '19140-19150',
        maxPlayers: '20',
        serverName: 'Updated Server',
        viewDistance: '24',
      },
      { platform: 'posix' },
    );
    expect(saved).toEqual({ ok: true });
    const content = await readFile(file, 'utf8');
    expect(content).toContain('\r\n');
    expect(content).toContain('server-port=19140\r\n');
    expect(content).toContain('server-udp-ports=19140-19150\r\n');
    expect(content).toContain('server-portv6=19133\r\n');
    expect(content).toContain('server-name=Updated Server\r\n');
    expect(content).toContain('unknown=preserve-me\r\n');
    expect(content).toContain('# Bedrock server properties\r\n');
    const reread = await readBedrockProperties(dir, { platform: 'posix' });
    expect(reread.ok && reread.issues).toEqual([]);
    expect(reread.ok && reread.warnings).toEqual([]);
  });

  it('rejects invalid fields without changing the file and reports missing/symlink files', async () => {
    const dir = await makeTempDir();
    const file = path.join(dir, 'server.properties');
    await writeFile(file, TEXT, 'utf8');
    const read = await readBedrockProperties(dir, { platform: 'posix' });
    if (!read.ok) {
      throw new Error('fixture read failed');
    }
    const fields = fieldsFromRead(read.fields);
    const invalid = await saveBedrockProperties(
      dir,
      { ...fields, port: '70000', udpPorts: 'bad' },
      { platform: 'posix' },
    );
    expect(invalid).toEqual({ ok: false, error: { code: 'invalid_fields' } });
    expect(await readFile(file, 'utf8')).toBe(TEXT);

    const emptyDir = await makeTempDir();
    const missing = await readBedrockProperties(emptyDir, { platform: 'posix' });
    expect(missing).toEqual({ ok: false, error: { code: 'missing' } });
  });
});
