import { describe, expect, it } from 'vitest';
import { buildServerProperties } from '../../src/shared/servers';
import {
  parseServerProperties,
  updateServerProperties,
  validateServerPropertyFields,
  type ServerPropertiesFields,
} from '../../src/shared/server-properties';

const VALID_TEXT = [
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
].join('\n');

const VALID_FIELDS: ServerPropertiesFields = {
  port: '25565',
  maxPlayers: '20',
  gameMode: 'survival',
  difficulty: 'easy',
  worldName: 'world',
  motd: 'A Minecraft Server',
  onlineMode: 'true',
  pvp: 'true',
  viewDistance: '10',
  whiteList: 'false',
};

function withLine(replacement: string, key: string): string {
  return VALID_TEXT.split('\n')
    .map((line) => (line.startsWith(`${key}=`) ? replacement : line))
    .join('\n');
}

function withoutLine(key: string): string {
  return VALID_TEXT.split('\n')
    .filter((line) => !line.startsWith(`${key}=`))
    .join('\n');
}

describe('parseServerProperties', () => {
  it('parses the generated server.properties with no issues', () => {
    const text = buildServerProperties({
      name: 'ignored',
      directory: '/tmp/x',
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
    });
    const parsed = parseServerProperties(text);
    expect(parsed.issues).toEqual([]);
    expect(parsed.hasStructuralErrors).toBe(false);
    expect(parsed.hasInvalidValues).toBe(false);
    expect(parsed.fields).toEqual(VALID_FIELDS);
  });

  it('parses valid fields, comments, blank lines and unknown keys', () => {
    const text = [
      '# comment',
      '! another comment',
      '',
      'unknown-key=some value',
      'server-port = 25570',
      'max-players: 30',
      'gamemode=creative',
      'difficulty=hard',
      'level-name=my_world',
      "motd=Hello\\ World\\=Test\\:ok\\u00e9",
      'online-mode=TRUE',
      'pvp=false',
      'view-distance=12',
      'white-list=true',
      '',
    ].join('\n');
    const parsed = parseServerProperties(text);
    expect(parsed.issues).toEqual([]);
    expect(parsed.fields).toEqual({
      port: '25570',
      maxPlayers: '30',
      gameMode: 'creative',
      difficulty: 'hard',
      worldName: 'my_world',
      motd: 'Hello World=Test:oké',
      onlineMode: 'true',
      pvp: 'false',
      viewDistance: '12',
      whiteList: 'true',
    });
    expect(parsed.rawValues['unknown-key']).toBe('some value');
  });

  it('detects malformed lines with line numbers', () => {
    const cases = [
      'not-a-property',
      '=value-without-key',
      'motd=bad\\',
      'motd=\\u12zz',
      'level-name=\\',
    ];
    for (const badLine of cases) {
      const text = VALID_TEXT.replace('pvp=true', `pvp=true\n${badLine}`);
      const parsed = parseServerProperties(text);
      expect(
        parsed.issues.some((issue) => issue.code === 'malformed_line' && issue.line === 10),
        badLine,
      ).toBe(true);
      expect(parsed.hasStructuralErrors).toBe(true);
    }
  });

  it('detects duplicate keys', () => {
    const parsed = parseServerProperties(`${VALID_TEXT}pvp=false\n`);
    const duplicate = parsed.issues.filter((issue) => issue.code === 'duplicate_key');
    expect(duplicate).toHaveLength(1);
    expect(duplicate[0]).toMatchObject({ key: 'pvp', line: 12 });
    expect(parsed.hasStructuralErrors).toBe(true);
    expect(parsed.rawValues.pvp).toBe('true');
  });

  it('detects invalid values for each known key', () => {
    const cases: Array<[string, string]> = [
      ['server-port', 'server-port=70000'],
      ['server-port', 'server-port=abc'],
      ['server-port', 'server-port=0'],
      ['max-players', 'max-players=0'],
      ['max-players', 'max-players=1001'],
      ['gamemode', 'gamemode=hardcore'],
      ['difficulty', 'difficulty=impossible'],
      ['level-name', 'level-name=bad\\u0001name'],
      ['level-name', 'level-name=CON'],
      ['level-name', 'level-name=../escape'],
      ['level-name', 'level-name=a:b'],
      ['motd', 'motd=bad\\u0001char'],
      ['view-distance', 'view-distance=2'],
      ['view-distance', 'view-distance=33'],
      ['online-mode', 'online-mode=yes'],
      ['pvp', 'pvp=1'],
      ['white-list', 'white-list=maybe'],
    ];
    for (const [key, replacement] of cases) {
      const parsed = parseServerProperties(withLine(replacement, key));
      const invalid = parsed.issues.filter((issue) => issue.code === 'invalid_value');
      expect(invalid.length, replacement).toBeGreaterThanOrEqual(1);
      expect(invalid.some((issue) => issue.key === key && issue.line !== null), replacement).toBe(true);
      expect(parsed.hasInvalidValues).toBe(true);
      expect(parsed.hasStructuralErrors).toBe(false);
    }
  });

  it('accepts safe world names with spaces', () => {
    for (const worldName of ['Bedrock level', 'My World']) {
      const parsed = parseServerProperties(withLine(`level-name=${worldName}`, 'level-name'));
      expect(parsed.issues, worldName).toEqual([]);
      expect(parsed.fields.worldName).toBe(worldName);
    }
  });

  it('reports missing known keys', () => {
    const parsed = parseServerProperties(withoutLine('white-list'));
    const missing = parsed.issues.filter((issue) => issue.code === 'missing_key');
    expect(missing).toEqual([{ code: 'missing_key', line: null, key: 'white-list' }]);
    expect(parsed.hasInvalidValues).toBe(true);
    expect(parsed.fields.whiteList).toBeUndefined();
  });
});

describe('validateServerPropertyFields', () => {
  it('accepts valid fields and normalizes booleans and numbers', () => {
    const result = validateServerPropertyFields({
      ...VALID_FIELDS,
      onlineMode: 'TRUE',
      port: '025565',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.fields.onlineMode).toBe('true');
      expect(result.fields.port).toBe('25565');
    }
  });

  it('rejects invalid fields, unknown fields and non-objects', () => {
    const invalid = validateServerPropertyFields({ ...VALID_FIELDS, port: '99999' });
    expect(invalid).toEqual({
      ok: false,
      issues: [{ field: 'port', code: 'invalid_value' }],
    });
    expect(
      validateServerPropertyFields({ ...VALID_FIELDS, extra: 'x' }).ok,
    ).toBe(false);
    expect(validateServerPropertyFields(null).ok).toBe(false);
    expect(validateServerPropertyFields({ ...VALID_FIELDS, motd: 5 }).ok).toBe(false);
  });
});

describe('updateServerProperties', () => {
  it('replaces known values and preserves comments, unknown keys and order', () => {
    const original = [
      '#Minecraft server properties',
      '#custom comment',
      'custom-setting=keep-me',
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
    ].join('\n');
    const updated = updateServerProperties(original, {
      ...VALID_FIELDS,
      port: '25570',
      motd: 'A=B:C #! é',
      onlineMode: 'false',
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.content).toContain('#custom comment\ncustom-setting=keep-me\n');
    expect(updated.content).toContain('server-port=25570\n');
    expect(updated.content).toContain('online-mode=false\n');
    expect(updated.content).toContain('motd=A=B:C #! \\u00e9\n');
    const reparsed = parseServerProperties(updated.content);
    expect(reparsed.issues).toEqual([]);
    expect(reparsed.fields).toEqual({
      ...VALID_FIELDS,
      port: '25570',
      motd: 'A=B:C #! é',
      onlineMode: 'false',
    });
  });

  it('preserves CRLF line endings and adds missing keys at the end', () => {
    const original = withoutLine('white-list').replace(/\n/g, '\r\n');
    const updated = updateServerProperties(original, VALID_FIELDS);
    expect(updated.ok).toBe(true);
    if (!updated.ok) return;
    expect(updated.content.endsWith('white-list=false\r\n')).toBe(true);
    expect(updated.content.includes('\n')).toBe(true);
    expect(parseServerProperties(updated.content).issues).toEqual([]);
  });

  it('refuses structural errors and invalid field values', () => {
    expect(updateServerProperties(`${VALID_TEXT}pvp=false\n`, VALID_FIELDS)).toEqual({
      ok: false,
      error: { code: 'structural_error' },
    });
    expect(
      updateServerProperties(VALID_TEXT, { ...VALID_FIELDS, port: '70000' }),
    ).toEqual({ ok: false, error: { code: 'invalid_fields' } });
  });
});
