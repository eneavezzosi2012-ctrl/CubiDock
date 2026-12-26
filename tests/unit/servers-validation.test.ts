import { describe, expect, it } from 'vitest';
import {
  buildServerProperties,
  safeServerDirectoryName,
  validateServerConfigInput,
  type ServerConfigInput,
} from '../../src/shared/servers';

const VALID: ServerConfigInput = {
  name: 'My Server',
  directory: '/home/user/Documents/CubiDock/servers/my-server',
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
};

function validate(overrides: Record<string, unknown>, platform: 'posix' | 'win32' = 'posix') {
  return validateServerConfigInput({ ...VALID, ...overrides }, platform);
}

describe('validateServerConfigInput', () => {
  it('accepts a valid configuration and trims the name', () => {
    const result = validateServerConfigInput({ ...VALID, name: '  My Server  ' }, 'posix');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.name).toBe('My Server');
      expect(result.value).toEqual({ ...VALID, name: 'My Server' });
    }
  });

  it('rejects non-objects, unknown keys and missing keys', () => {
    expect(validateServerConfigInput(null, 'posix').ok).toBe(false);
    expect(validateServerConfigInput([], 'posix').ok).toBe(false);
    const unknown = validateServerConfigInput({ ...VALID, extra: true }, 'posix');
    expect(unknown.ok).toBe(false);
    if (!unknown.ok) {
      expect(unknown.issues).toContainEqual({ path: 'extra', code: 'unknown_field' });
    }
    const missing: Record<string, unknown> = { ...VALID };
    delete missing.motd;
    const missingResult = validateServerConfigInput(missing, 'posix');
    expect(missingResult.ok).toBe(false);
    if (!missingResult.ok) {
      expect(missingResult.issues).toContainEqual({ path: 'motd', code: 'missing_field' });
    }
  });

  it('validates the server name', () => {
    for (const name of ['', '   ', 'a'.repeat(65), 'bad\nname', 'bad\u0000name', 123, null]) {
      expect(validate({ name }).ok).toBe(false);
    }
    expect(validate({ name: 'a'.repeat(64) }).ok).toBe(true);
  });

  it('validates the directory as an absolute path for the platform', () => {
    expect(validate({ directory: 'relative/path' }).ok).toBe(false);
    expect(validate({ directory: '' }).ok).toBe(false);
    expect(validate({ directory: '/tmp/server' }, 'posix').ok).toBe(true);
    expect(validate({ directory: 'C:\\Servers\\test' }, 'win32').ok).toBe(true);
    expect(validate({ directory: 'C:\\Servers\\test' }, 'posix').ok).toBe(false);
    expect(validate({ directory: 'relative' }, 'win32').ok).toBe(false);
    expect(validate({ directory: 42 }).ok).toBe(false);
  });

  it('validates RAM, max players, port and view distance as integers in range', () => {
    for (const ramMaxMb of [255, 65537, 2048.5, '2048', null]) {
      expect(validate({ ramMaxMb }).ok).toBe(false);
    }
    expect(validate({ ramMaxMb: 256 }).ok).toBe(true);
    expect(validate({ ramMaxMb: 65536 }).ok).toBe(true);

    for (const maxPlayers of [0, 1001, 20.5, '20']) {
      expect(validate({ maxPlayers }).ok).toBe(false);
    }
    expect(validate({ maxPlayers: 1 }).ok).toBe(true);
    expect(validate({ maxPlayers: 1000 }).ok).toBe(true);

    for (const port of [0, 65536, -1, 25565.5, '25565']) {
      expect(validate({ port }).ok).toBe(false);
    }
    expect(validate({ port: 1 }).ok).toBe(true);
    expect(validate({ port: 65535 }).ok).toBe(true);

    for (const viewDistance of [2, 33, 10.5, '10']) {
      expect(validate({ viewDistance }).ok).toBe(false);
    }
    expect(validate({ viewDistance: 3 }).ok).toBe(true);
    expect(validate({ viewDistance: 32 }).ok).toBe(true);
  });

  it('validates game mode and difficulty against allowlists', () => {
    for (const gameMode of ['survival', 'creative', 'adventure', 'spectator']) {
      expect(validate({ gameMode }).ok).toBe(true);
    }
    for (const gameMode of ['hardcore', '', 1, null]) {
      expect(validate({ gameMode }).ok).toBe(false);
    }
    for (const difficulty of ['peaceful', 'easy', 'normal', 'hard']) {
      expect(validate({ difficulty }).ok).toBe(true);
    }
    for (const difficulty of ['extreme', '', 1]) {
      expect(validate({ difficulty }).ok).toBe(false);
    }
  });

  it('validates world names against traversal and Windows device names', () => {
    for (const worldName of [
      '',
      '.',
      '..',
      '../world',
      'a/b',
      'a\\b',
      'a:b',
      'C:world',
      '.hidden',
      ' world',
      'world ',
      'world.',
      'CON',
      'nul',
      'com1',
      'LPT9.txt',
      'CON .txt',
      'a'.repeat(65),
      'bad\nworld',
      'bad\u0000world',
      42,
    ]) {
      expect(validate({ worldName }).ok).toBe(false);
    }
    for (const worldName of [
      'world',
      'world_1',
      'my-world.2',
      'A1',
      'My World',
      'Bedrock level',
      'with  two  spaces',
      'a..b',
      'a'.repeat(64),
    ]) {
      expect(validate({ worldName }).ok).toBe(true);
    }
  });

  it('validates MOTD and booleans', () => {
    expect(validate({ motd: '' }).ok).toBe(true);
    expect(validate({ motd: 'a'.repeat(256) }).ok).toBe(true);
    expect(validate({ motd: 'a'.repeat(257) }).ok).toBe(false);
    expect(validate({ motd: 'line1\nline2' }).ok).toBe(false);
    expect(validate({ motd: 5 }).ok).toBe(false);
    for (const key of ['onlineMode', 'pvp', 'whiteList']) {
      expect(validate({ [key]: 'true' }).ok).toBe(false);
      expect(validate({ [key]: 1 }).ok).toBe(false);
      expect(validate({ [key]: false }).ok).toBe(true);
    }
  });
});

describe('safeServerDirectoryName', () => {
  it('creates a safe lowercase slug', () => {
    expect(safeServerDirectoryName('My Server')).toBe('my-server');
    expect(safeServerDirectoryName('  Hello   World!! ')).toBe('hello-world');
    expect(safeServerDirectoryName('Café Server')).toBe('caf-server');
    expect(safeServerDirectoryName('---')).toBe('server');
    expect(safeServerDirectoryName('a'.repeat(80))).toHaveLength(48);
  });

  it('avoids Windows reserved device names', () => {
    expect(safeServerDirectoryName('CON')).toBe('con-server');
    expect(safeServerDirectoryName('com1')).toBe('com1-server');
  });
});

describe('buildServerProperties', () => {
  it('writes all required keys with validated values', () => {
    const text = buildServerProperties(VALID);
    expect(text).toBe(
      [
        '#Minecraft server properties',
        'server-port=25565',
        'max-players=20',
        'gamemode=survival',
        'difficulty=easy',
        'level-name=world',
        'motd=A Minecraft Server',
        'online-mode=true',
        'pvp=true',
        'view-distance=10',
        'white-list=false',
        '',
      ].join('\n'),
    );
  });

  it('escapes special characters and non-ASCII values in the MOTD', () => {
    const text = buildServerProperties({
      ...VALID,
      motd: ' Hello\\World\nCafé',
    });
    expect(text).toContain('motd=\\ Hello\\\\World\\nCaf\\u00e9\n');
  });
});
