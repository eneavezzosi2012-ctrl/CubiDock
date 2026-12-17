import { describe, expect, it } from 'vitest';
import {
  createDefaultSettings,
  isAbsolutePathForPlatform,
  RAM_DEFAULT_MAX_MB,
  RAM_DEFAULT_MIN_MB,
  RAM_MAX_MB,
  RAM_MIN_MB,
  validateSettings,
  validateSettingsPatch,
  type SettingsPatch,
  type SettingsV1,
  type ValidationResult,
} from '../../src/shared/settings';

const DIR_DEFAULTS = {
  defaultServerDirectory: '/home/user/Documents/CubiDock/servers',
  downloadDirectory: '/home/user/Downloads/CubiDock',
};

function validSettings(): SettingsV1 {
  return createDefaultSettings(DIR_DEFAULTS);
}

function issuePaths<T>(result: ValidationResult<T>): string[] {
  return result.ok ? [] : result.issues.map((issue) => issue.path);
}

describe('settings schema defaults', () => {
  it('uses safe defaults from owner answers', () => {
    const settings = createDefaultSettings(DIR_DEFAULTS);
    expect(settings).toEqual({
      schemaVersion: 1,
      theme: 'light',
      defaultServerDirectory: DIR_DEFAULTS.defaultServerDirectory,
      downloadDirectory: DIR_DEFAULTS.downloadDirectory,
      ram: { minRamMb: 512, maxRamMb: 2048 },
      notifications: true,
      logRetentionDays: 14,
      language: 'en',
    });
    expect(RAM_DEFAULT_MIN_MB).toBe(512);
    expect(RAM_DEFAULT_MAX_MB).toBe(2048);
  });

  it('accepts valid default settings on POSIX and Windows', () => {
    expect(validateSettings(validSettings(), 'posix').ok).toBe(true);
    const win = validSettings();
    win.defaultServerDirectory = 'C:\\Users\\me\\Documents\\CubiDock\\servers';
    win.downloadDirectory = 'D:/Data/CubiDock';
    expect(validateSettings(win, 'win32').ok).toBe(true);
  });
});

describe('isAbsolutePathForPlatform', () => {
  it('accepts POSIX absolute paths', () => {
    expect(isAbsolutePathForPlatform('/', 'posix')).toBe(true);
    expect(isAbsolutePathForPlatform('/home/me/CubiDock', 'posix')).toBe(true);
  });

  it('rejects invalid POSIX paths', () => {
    expect(isAbsolutePathForPlatform('', 'posix')).toBe(false);
    expect(isAbsolutePathForPlatform('relative/path', 'posix')).toBe(false);
    expect(isAbsolutePathForPlatform('./servers', 'posix')).toBe(false);
    expect(isAbsolutePathForPlatform('C:\\Users\\me', 'posix')).toBe(false);
    expect(isAbsolutePathForPlatform('/home/me/\0bad', 'posix')).toBe(false);
    expect(isAbsolutePathForPlatform('/home/me/\nbad', 'posix')).toBe(false);
    expect(isAbsolutePathForPlatform(`/${'a'.repeat(2000)}`, 'posix')).toBe(false);
  });

  it('accepts Windows absolute paths', () => {
    expect(isAbsolutePathForPlatform('C:\\Users\\me\\CubiDock', 'win32')).toBe(true);
    expect(isAbsolutePathForPlatform('D:/Data/CubiDock', 'win32')).toBe(true);
    expect(isAbsolutePathForPlatform('\\\\server\\share\\CubiDock', 'win32')).toBe(true);
    expect(isAbsolutePathForPlatform('//server/share/CubiDock', 'win32')).toBe(true);
  });

  it('rejects invalid Windows paths', () => {
    expect(isAbsolutePathForPlatform('', 'win32')).toBe(false);
    expect(isAbsolutePathForPlatform('C:relative', 'win32')).toBe(false);
    expect(isAbsolutePathForPlatform('\\rooted', 'win32')).toBe(false);
    expect(isAbsolutePathForPlatform('relative\\path', 'win32')).toBe(false);
    expect(isAbsolutePathForPlatform('C:\\bad<name>', 'win32')).toBe(false);
    expect(isAbsolutePathForPlatform('C:\\bad|name', 'win32')).toBe(false);
    expect(isAbsolutePathForPlatform('/home/me/CubiDock', 'win32')).toBe(false);
    expect(isAbsolutePathForPlatform('C:\\bad\0name', 'win32')).toBe(false);
  });
});

describe('validateSettings full validation', () => {
  it('rejects non-object values', () => {
    for (const bad of [null, undefined, 'text', 42, [], true]) {
      const result = validateSettings(bad, 'posix');
      expect(result.ok).toBe(false);
      expect(issuePaths(result)).toEqual(['']);
    }
  });

  it('rejects missing and unknown fields', () => {
    const settings = validSettings() as unknown as Record<string, unknown>;
    delete settings.theme;
    settings.extra = true;
    const result = validateSettings(settings, 'posix');
    expect(result.ok).toBe(false);
    expect(issuePaths(result)).toEqual(expect.arrayContaining(['theme', 'extra']));
  });

  it('rejects invalid theme, language and schemaVersion', () => {
    const settings = validSettings() as unknown as Record<string, unknown>;
    settings.theme = 'neon';
    settings.language = 'fr';
    settings.schemaVersion = 2;
    const result = validateSettings(settings, 'posix');
    expect(result.ok).toBe(false);
    expect(issuePaths(result)).toEqual(
      expect.arrayContaining(['theme', 'language', 'schemaVersion']),
    );
  });

  it('rejects invalid directories', () => {
    const settings = validSettings();
    settings.defaultServerDirectory = 'relative/path';
    settings.downloadDirectory = '';
    const result = validateSettings(settings, 'posix');
    expect(result.ok).toBe(false);
    expect(issuePaths(result)).toEqual(
      expect.arrayContaining(['defaultServerDirectory', 'downloadDirectory']),
    );
  });

  it('validates RAM bounds, types and ordering', () => {
    const base = validSettings();

    const tooSmall = { ...base, ram: { minRamMb: RAM_MIN_MB - 1, maxRamMb: 2048 } };
    expect(issuePaths(validateSettings(tooSmall, 'posix'))).toContain('ram.minRamMb');

    const tooLarge = { ...base, ram: { minRamMb: 512, maxRamMb: RAM_MAX_MB + 1 } };
    expect(issuePaths(validateSettings(tooLarge, 'posix'))).toContain('ram.maxRamMb');

    const nonInteger = { ...base, ram: { minRamMb: 512.5, maxRamMb: 2048 } };
    expect(issuePaths(validateSettings(nonInteger, 'posix'))).toContain('ram.minRamMb');

    const wrongType = { ...base, ram: { minRamMb: '512', maxRamMb: 2048 } };
    expect(issuePaths(validateSettings(wrongType, 'posix'))).toContain('ram.minRamMb');

    const reversed = { ...base, ram: { minRamMb: 4096, maxRamMb: 2048 } };
    const reversedResult = validateSettings(reversed, 'posix');
    expect(reversedResult.ok).toBe(false);
    if (!reversedResult.ok) {
      expect(reversedResult.issues).toContainEqual({
        path: 'ram.maxRamMb',
        code: 'min_greater_than_max',
      });
    }

    const extraRamKey = {
      ...base,
      ram: { minRamMb: 512, maxRamMb: 2048, extra: 1 },
    };
    expect(issuePaths(validateSettings(extraRamKey, 'posix'))).toContain('ram.extra');

    const ramNotObject = { ...base, ram: [512, 2048] };
    expect(issuePaths(validateSettings(ramNotObject, 'posix'))).toContain('ram');
  });

  it('validates notifications and log retention', () => {
    const base = validSettings();
    expect(issuePaths(validateSettings({ ...base, notifications: 'yes' }, 'posix'))).toContain(
      'notifications',
    );

    const zero = validateSettings({ ...base, logRetentionDays: 0 }, 'posix');
    expect(zero.ok).toBe(false);
    if (!zero.ok) {
      expect(zero.issues).toContainEqual({ path: 'logRetentionDays', code: 'out_of_range' });
    }

    const tooMany = validateSettings({ ...base, logRetentionDays: 366 }, 'posix');
    expect(tooMany.ok).toBe(false);

    const fractional = validateSettings({ ...base, logRetentionDays: 7.5 }, 'posix');
    expect(fractional.ok).toBe(false);
  });
});

describe('validateSettingsPatch', () => {
  it('accepts valid partial patches', () => {
    const patches: unknown[] = [
      {},
      { theme: 'dark' },
      { notifications: false },
      { logRetentionDays: 30 },
      { language: 'en' },
      { defaultServerDirectory: '/tmp/servers' },
      { downloadDirectory: '/tmp/downloads' },
      { ram: { minRamMb: 1024, maxRamMb: 4096 } },
    ];
    for (const patch of patches) {
      expect(validateSettingsPatch(patch, 'posix').ok).toBe(true);
    }
  });

  it('returns only the provided keys', () => {
    const result = validateSettingsPatch({ theme: 'dark' }, 'posix');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual<SettingsPatch>({ theme: 'dark' });
    }
  });

  it('rejects non-objects and unknown keys', () => {
    for (const bad of [null, undefined, 'dark', 1, [], true]) {
      expect(validateSettingsPatch(bad, 'posix').ok).toBe(false);
    }
    expect(issuePaths(validateSettingsPatch({ schemaVersion: 1 }, 'posix'))).toContain(
      'schemaVersion',
    );
    expect(issuePaths(validateSettingsPatch({ extra: true }, 'posix'))).toContain('extra');
  });

  it('rejects prototype pollution keys from JSON', () => {
    const withProto = JSON.parse('{"__proto__": {"polluted": true}}') as unknown;
    const result = validateSettingsPatch(withProto, 'posix');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((issue) => issue.code === 'unknown_field')).toBe(true);
    }
  });

  it('rejects invalid values in patches', () => {
    expect(validateSettingsPatch({ theme: 'neon' }, 'posix').ok).toBe(false);
    expect(validateSettingsPatch({ ram: { minRamMb: 4096, maxRamMb: 2048 } }, 'posix').ok).toBe(
      false,
    );
    expect(validateSettingsPatch({ defaultServerDirectory: 'relative' }, 'posix').ok).toBe(false);
    expect(validateSettingsPatch({ notifications: 'true' }, 'posix').ok).toBe(false);
    expect(validateSettingsPatch({ logRetentionDays: 0 }, 'posix').ok).toBe(false);
    expect(validateSettingsPatch({ language: 'de' }, 'posix').ok).toBe(false);
  });
});
