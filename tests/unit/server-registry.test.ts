import { describe, expect, it } from 'vitest';
import {
  SERVER_REGISTRY_SCHEMA_VERSION,
  validateServerRecord,
  validateServerRegistry,
  type ServerRecordV1,
} from '../../src/shared/server-registry';

const RECORD: ServerRecordV1 = {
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
};

const SECOND: ServerRecordV1 = {
  ...RECORD,
  id: '223e4567-e89b-12d3-a456-426614174000',
  name: 'Second Server',
  directory: '/home/user/Documents/CubiDock/servers/second-server',
};

describe('validateServerRecord', () => {
  it('accepts a valid record', () => {
    const result = validateServerRecord(RECORD, 'posix');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(RECORD);
    }
  });

  it('rejects invalid fields', () => {
    const cases: Array<Record<string, unknown>> = [
      { id: 'not-a-uuid' },
      { edition: 'bedrock' },
      { versionType: 'snapshot' },
      { versionId: '../26.4.1' },
      { versionId: '' },
      { directory: 'relative/path' },
      { javaExecutablePath: 'java' },
      { ramMinMb: 100 },
      { ramMaxMb: 100 },
      { ramMinMb: 4096, ramMaxMb: 2048 },
      { maxPlayers: 0 },
      { gameMode: 'hardcore' },
      { difficulty: 'extreme' },
      { worldName: '../world' },
      { port: 70000 },
      { motd: 'bad\nmotd' },
      { onlineMode: 'yes' },
      { pvp: 1 },
      { viewDistance: 1 },
      { whiteList: 'no' },
      { createdAt: 'not-a-date' },
      { unknownKey: true },
    ];
    for (const override of cases) {
      const result = validateServerRecord({ ...RECORD, ...override }, 'posix');
      expect(result.ok, JSON.stringify(override)).toBe(false);
    }
    expect(validateServerRecord(null, 'posix').ok).toBe(false);
    const missing: Record<string, unknown> = { ...RECORD };
    delete missing.createdAt;
    expect(validateServerRecord(missing, 'posix').ok).toBe(false);
  });

  it('applies platform-specific path validation', () => {
    const windowsRecord = {
      ...RECORD,
      directory: 'C:\\Servers\\my-server',
      javaExecutablePath: 'C:\\Program Files\\Java\\jdk-25\\bin\\java.exe',
    };
    expect(validateServerRecord(windowsRecord, 'win32').ok).toBe(true);
    expect(validateServerRecord(windowsRecord, 'posix').ok).toBe(false);
  });
});

describe('validateServerRegistry', () => {
  it('accepts a valid registry', () => {
    const result = validateServerRegistry(
      { schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION, servers: [RECORD, SECOND] },
      'posix',
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.servers).toHaveLength(2);
    }
  });

  it('rejects wrong schema version, unknown keys and bad servers', () => {
    expect(validateServerRegistry({ schemaVersion: 2, servers: [] }, 'posix').ok).toBe(false);
    expect(
      validateServerRegistry({ schemaVersion: 1, servers: [], extra: true }, 'posix').ok,
    ).toBe(false);
    expect(validateServerRegistry({ schemaVersion: 1, servers: 'nope' }, 'posix').ok).toBe(false);
    expect(validateServerRegistry(null, 'posix').ok).toBe(false);
    const bad = validateServerRegistry({ schemaVersion: 1, servers: [{ ...RECORD, port: 0 }] }, 'posix');
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.issues[0]?.path).toBe('servers[0].port');
    }
  });

  it('rejects duplicate ids, case-insensitive names and duplicate directories', () => {
    const duplicateId = validateServerRegistry(
      { schemaVersion: 1, servers: [RECORD, { ...SECOND, id: RECORD.id }] },
      'posix',
    );
    expect(duplicateId.ok).toBe(false);

    const duplicateName = validateServerRegistry(
      { schemaVersion: 1, servers: [RECORD, { ...SECOND, name: 'my server' }] },
      'posix',
    );
    expect(duplicateName.ok).toBe(false);

    const duplicateDir = validateServerRegistry(
      { schemaVersion: 1, servers: [RECORD, { ...SECOND, directory: RECORD.directory }] },
      'posix',
    );
    expect(duplicateDir.ok).toBe(false);
  });

  it('compares directories case-insensitively only on win32', () => {
    const upper = { ...SECOND, directory: RECORD.directory.toUpperCase() };
    expect(
      validateServerRegistry({ schemaVersion: 1, servers: [RECORD, upper] }, 'win32').ok,
    ).toBe(false);
    expect(
      validateServerRegistry({ schemaVersion: 1, servers: [RECORD, upper] }, 'posix').ok,
    ).toBe(true);
  });
});
