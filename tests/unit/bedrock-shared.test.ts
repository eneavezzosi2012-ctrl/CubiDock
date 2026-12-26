import { describe, expect, it } from 'vitest';
import {
  BEDROCK_DEFAULT_PORT,
  BEDROCK_DEFAULT_WORLD_NAME,
  getBedrockPlatformSupport,
  validateBedrockConfigInput,
  validateBedrockUdpPorts,
  validateBedrockWorldName,
} from '../../src/shared/bedrock';
import {
  parseBedrockProperties,
  updateBedrockProperties,
  validateBedrockPropertyFields,
  type BedrockPropertiesFields,
} from '../../src/shared/bedrock-properties';

const VALID_CONFIG = {
  name: 'Bedrock Server',
  directory: 'C:\\Servers\\bedrock',
  port: BEDROCK_DEFAULT_PORT,
  udpPorts: '',
  maxPlayers: 10,
  gameMode: 'survival',
  difficulty: 'easy',
  worldName: BEDROCK_DEFAULT_WORLD_NAME,
  serverName: 'Dedicated Server',
  onlineMode: true,
  allowList: true,
  viewDistance: 32,
};

describe('Bedrock platform support and input validation', () => {
  it('supports Windows only, with P2 on Linux and unsupported on macOS', () => {
    expect(getBedrockPlatformSupport('win32')).toEqual({ supported: true });
    expect(getBedrockPlatformSupport('linux')).toEqual({ supported: false, reason: 'linux_p2' });
    expect(getBedrockPlatformSupport('darwin')).toEqual({
      supported: false,
      reason: 'macos_unsupported',
    });
    expect(getBedrockPlatformSupport('freebsd')).toEqual({
      supported: false,
      reason: 'linux_p2',
    });
  });

  it('validates Bedrock configuration inputs and rejects invalid fields', () => {
    const valid = validateBedrockConfigInput(VALID_CONFIG, 'win32');
    expect(valid.ok).toBe(true);
    const invalidCases: Array<Record<string, unknown>> = [
      { name: '' },
      { directory: 'relative/path' },
      { directory: 'C:\\bad\u0000path' },
      { port: 0 },
      { port: 70000 },
      { udpPorts: '20000-19000' },
      { udpPorts: '19132:19133-19134' },
      { maxPlayers: 0 },
      { maxPlayers: 1001 },
      { gameMode: 'spectator' },
      { difficulty: 'extreme' },
      { worldName: '../level' },
      { worldName: 'CON' },
      { serverName: '' },
      { onlineMode: 'true' },
      { allowList: 1 },
      { viewDistance: 4 },
      { viewDistance: 1025 },
      { unknown: true },
    ];
    for (const override of invalidCases) {
      expect(
        validateBedrockConfigInput({ ...VALID_CONFIG, ...override }, 'win32').ok,
        JSON.stringify(override),
      ).toBe(false);
    }
    expect(validateBedrockConfigInput(VALID_CONFIG, 'posix').ok).toBe(false);
  });

  it('accepts Bedrock world names with spaces and safe server-udp-ports formats', () => {
    const issues: import('../../src/shared/settings').ValidationIssue[] = [];
    expect(validateBedrockWorldName('Bedrock level', 'worldName', issues)).toBe('Bedrock level');
    expect(validateBedrockWorldName('My World 2', 'worldName', issues)).toBe('My World 2');
    expect(issues).toEqual([]);
    for (const bad of [
      '',
      '.',
      '..',
      'a/b',
      'a\\b',
      'CON',
      'CON .txt',
      'a:b',
      'a*b',
      'lead ',
      'trail ',
      'bad\u0000name',
    ]) {
      expect(validateBedrockWorldName(bad, 'worldName', [])).toBeNull();
    }
    for (const good of ['', '19132', '19132-19142', '19132:19133', '19132-19134:19140-19142']) {
      expect(validateBedrockUdpPorts(good, 'udpPorts', [])).toBe(good);
    }
    for (const bad of ['0', '70000', '19132-', '19132:19133-19135', '1:2:3', '19132,19133']) {
      expect(validateBedrockUdpPorts(bad, 'udpPorts', [])).toBeNull();
    }
  });
});

describe('Bedrock properties parser and updater', () => {
  const TEXT = [
    '# comment',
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
    'unknown=keep',
    '',
  ].join('\n');

  it('parses fields, preserves raw values, comments and unknown keys', () => {
    const parsed = parseBedrockProperties(TEXT);
    expect(parsed.issues).toEqual([]);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.rawValues['level-name']).toBe('Bedrock level');
    expect(parsed.fields.portV6).toBe('19133');
    const fields = parsed.fields as BedrockPropertiesFields;
    const updated = updateBedrockProperties(TEXT, {
      ...fields,
      port: '19140',
      udpPorts: '19140-19150',
      portV6: '19133',
      serverName: 'New Name',
    });
    expect(updated.ok).toBe(true);
    if (updated.ok) {
      expect(updated.content).toContain('server-port=19140');
      expect(updated.content).toContain('server-udp-ports=19140-19150');
      expect(updated.content).toContain('server-portv6=19133');
      expect(updated.content).toContain('server-name=New Name');
      expect(updated.content).toContain('unknown=keep');
      expect(updated.content).toContain('# comment');
    }
  });

  it('warns on legacy ports below 1024 and reports issues', () => {
    const parsed = parseBedrockProperties(
      TEXT.replace('server-port=19132', 'server-port=191').replace('server-portv6=19133', 'server-portv6=192'),
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.warnings.map((warning) => warning.key)).toEqual(['server-port', 'server-portv6']);
    const invalid = parseBedrockProperties('server-port=abc\nduplicate=1\nduplicate=2\n');
    expect(invalid.hasInvalidValues).toBe(true);
    expect(invalid.hasStructuralErrors).toBe(true);
    expect(updateBedrockProperties('duplicate=1\nduplicate=2\n', parsed.fields as BedrockPropertiesFields)).toEqual({
      ok: false,
      error: { code: 'structural_error' },
    });
    const validFields: BedrockPropertiesFields = {
      serverName: 'Dedicated Server',
      gameMode: 'survival',
      difficulty: 'easy',
      maxPlayers: '10',
      onlineMode: 'true',
      allowList: 'true',
      port: '19132',
      udpPorts: '',
      portV6: '',
      worldName: 'Bedrock level',
      viewDistance: '32',
    };
    expect(validateBedrockPropertyFields({ ...validFields, port: '0' })).toMatchObject({
      ok: false,
      issues: [{ field: 'port', code: 'invalid_value' }],
    });
  });
});
