export type Theme = 'light' | 'dark';
export type Language = 'en';
export type PathPlatform = 'win32' | 'posix';

export const SETTINGS_SCHEMA_VERSION = 1 as const;
export const THEMES: readonly Theme[] = ['light', 'dark'];
export const LANGUAGES: readonly Language[] = ['en'];
export const RAM_MIN_MB = 256;
export const RAM_MAX_MB = 65536;
export const RAM_DEFAULT_MIN_MB = 512;
export const RAM_DEFAULT_MAX_MB = 2048;
export const LOG_RETENTION_MIN_DAYS = 1;
export const LOG_RETENTION_MAX_DAYS = 365;
export const LOG_RETENTION_DEFAULT_DAYS = 14;
export const MAX_PATH_LENGTH = 1024;

export interface RamSettings {
  minRamMb: number;
  maxRamMb: number;
}

export interface SettingsV1 {
  schemaVersion: 1;
  theme: Theme;
  defaultServerDirectory: string;
  downloadDirectory: string;
  ram: RamSettings;
  notifications: boolean;
  logRetentionDays: number;
  language: Language;
}

export interface SettingsPatch {
  theme?: Theme;
  defaultServerDirectory?: string;
  downloadDirectory?: string;
  ram?: RamSettings;
  notifications?: boolean;
  logRetentionDays?: number;
  language?: Language;
}

export interface DirectoryDefaults {
  defaultServerDirectory: string;
  downloadDirectory: string;
}

export type ValidationCode =
  | 'invalid_object'
  | 'unknown_field'
  | 'missing_field'
  | 'invalid_type'
  | 'invalid_value'
  | 'invalid_path'
  | 'out_of_range'
  | 'min_greater_than_max';

export interface ValidationIssue {
  path: string;
  code: ValidationCode;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ValidationIssue[] };

export interface RecoveryNotice {
  kind: 'corrupted' | 'unreadable';
  backupPath: string | null;
  settingsFilePath: string;
}

const SETTINGS_KEYS = [
  'schemaVersion',
  'theme',
  'defaultServerDirectory',
  'downloadDirectory',
  'ram',
  'notifications',
  'logRetentionDays',
  'language',
] as const;

const PATCH_KEYS = [
  'theme',
  'defaultServerDirectory',
  'downloadDirectory',
  'ram',
  'notifications',
  'logRetentionDays',
  'language',
] as const;

export function createDefaultSettings(defaults: DirectoryDefaults): SettingsV1 {
  return {
    schemaVersion: SETTINGS_SCHEMA_VERSION,
    theme: 'light',
    defaultServerDirectory: defaults.defaultServerDirectory,
    downloadDirectory: defaults.downloadDirectory,
    ram: {
      minRamMb: RAM_DEFAULT_MIN_MB,
      maxRamMb: RAM_DEFAULT_MAX_MB,
    },
    notifications: true,
    logRetentionDays: LOG_RETENTION_DEFAULT_DAYS,
    language: 'en',
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

export function isAbsolutePathForPlatform(value: string, platform: PathPlatform): boolean {
  if (value.length === 0 || value.length > MAX_PATH_LENGTH) {
    return false;
  }
  for (let index = 0; index < value.length; index += 1) {
    if (value.charCodeAt(index) < 0x20) {
      return false;
    }
  }
  if (platform === 'posix') {
    return value.startsWith('/');
  }
  // Windows drive path: C:\... or C:/...
  if (/^[A-Za-z]:[\\/]/.test(value)) {
    const rest = value.slice(2);
    return !/[<>"|?*:]/.test(rest);
  }
  // Windows UNC path: \\server\share or //server/share
  if (/^([\\/])\1[^\\/\s]+\1[^\\/\s]+/.test(value)) {
    return !/[<>"|?*]/.test(value);
  }
  return false;
}

function validateTheme(value: unknown, issues: ValidationIssue[]): Theme | null {
  if (value === 'light' || value === 'dark') {
    return value;
  }
  issues.push({ path: 'theme', code: typeof value === 'string' ? 'invalid_value' : 'invalid_type' });
  return null;
}

function validateLanguage(value: unknown, issues: ValidationIssue[]): Language | null {
  if (value === 'en') {
    return value;
  }
  issues.push({
    path: 'language',
    code: typeof value === 'string' ? 'invalid_value' : 'invalid_type',
  });
  return null;
}

function validateDirectoryPath(
  value: unknown,
  field: 'defaultServerDirectory' | 'downloadDirectory',
  platform: PathPlatform,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path: field, code: 'invalid_type' });
    return null;
  }
  if (!isAbsolutePathForPlatform(value, platform)) {
    issues.push({ path: field, code: 'invalid_path' });
    return null;
  }
  return value;
}

function validateRam(value: unknown, issues: ValidationIssue[]): RamSettings | null {
  if (!isRecord(value)) {
    issues.push({ path: 'ram', code: 'invalid_type' });
    return null;
  }
  const before = issues.length;
  for (const key of Object.keys(value)) {
    if (key !== 'minRamMb' && key !== 'maxRamMb') {
      issues.push({ path: `ram.${key}`, code: 'unknown_field' });
    }
  }
  const min = value.minRamMb;
  const max = value.maxRamMb;
  let minOk = false;
  let maxOk = false;
  if (!isInteger(min)) {
    issues.push({ path: 'ram.minRamMb', code: 'invalid_type' });
  } else if (min < RAM_MIN_MB || min > RAM_MAX_MB) {
    issues.push({ path: 'ram.minRamMb', code: 'out_of_range' });
  } else {
    minOk = true;
  }
  if (!isInteger(max)) {
    issues.push({ path: 'ram.maxRamMb', code: 'invalid_type' });
  } else if (max < RAM_MIN_MB || max > RAM_MAX_MB) {
    issues.push({ path: 'ram.maxRamMb', code: 'out_of_range' });
  } else {
    maxOk = true;
  }
  if (minOk && maxOk && (min as number) > (max as number)) {
    issues.push({ path: 'ram.maxRamMb', code: 'min_greater_than_max' });
  }
  if (issues.length > before || !minOk || !maxOk) {
    return null;
  }
  return { minRamMb: min as number, maxRamMb: max as number };
}

function validateNotifications(value: unknown, issues: ValidationIssue[]): boolean | null {
  if (typeof value === 'boolean') {
    return value;
  }
  issues.push({ path: 'notifications', code: 'invalid_type' });
  return null;
}

function validateLogRetention(value: unknown, issues: ValidationIssue[]): number | null {
  if (!isInteger(value)) {
    issues.push({ path: 'logRetentionDays', code: 'invalid_type' });
    return null;
  }
  if (value < LOG_RETENTION_MIN_DAYS || value > LOG_RETENTION_MAX_DAYS) {
    issues.push({ path: 'logRetentionDays', code: 'out_of_range' });
    return null;
  }
  return value;
}

export function validateSettings(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<SettingsV1> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!(SETTINGS_KEYS as readonly string[]).includes(key)) {
      issues.push({ path: key, code: 'unknown_field' });
    }
  }
  for (const key of SETTINGS_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      issues.push({ path: key, code: 'missing_field' });
    }
  }
  if (value.schemaVersion !== SETTINGS_SCHEMA_VERSION) {
    issues.push({
      path: 'schemaVersion',
      code: typeof value.schemaVersion === 'number' ? 'invalid_value' : 'invalid_type',
    });
  }
  const theme = validateTheme(value.theme, issues);
  const defaultServerDirectory = validateDirectoryPath(
    value.defaultServerDirectory,
    'defaultServerDirectory',
    platform,
    issues,
  );
  const downloadDirectory = validateDirectoryPath(
    value.downloadDirectory,
    'downloadDirectory',
    platform,
    issues,
  );
  const ram = validateRam(value.ram, issues);
  const notifications = validateNotifications(value.notifications, issues);
  const logRetentionDays = validateLogRetention(value.logRetentionDays, issues);
  const language = validateLanguage(value.language, issues);

  if (
    issues.length > 0 ||
    theme === null ||
    defaultServerDirectory === null ||
    downloadDirectory === null ||
    ram === null ||
    notifications === null ||
    logRetentionDays === null ||
    language === null
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      schemaVersion: SETTINGS_SCHEMA_VERSION,
      theme,
      defaultServerDirectory,
      downloadDirectory,
      ram,
      notifications,
      logRetentionDays,
      language,
    },
  };
}

export function validateSettingsPatch(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<SettingsPatch> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!(PATCH_KEYS as readonly string[]).includes(key)) {
      issues.push({ path: key, code: 'unknown_field' });
    }
  }

  const has = (key: (typeof PATCH_KEYS)[number]): boolean =>
    Object.prototype.hasOwnProperty.call(value, key);

  const patch: SettingsPatch = {};
  if (has('theme')) {
    const theme = validateTheme(value.theme, issues);
    if (theme !== null) {
      patch.theme = theme;
    }
  }
  if (has('defaultServerDirectory')) {
    const dir = validateDirectoryPath(
      value.defaultServerDirectory,
      'defaultServerDirectory',
      platform,
      issues,
    );
    if (dir !== null) {
      patch.defaultServerDirectory = dir;
    }
  }
  if (has('downloadDirectory')) {
    const dir = validateDirectoryPath(value.downloadDirectory, 'downloadDirectory', platform, issues);
    if (dir !== null) {
      patch.downloadDirectory = dir;
    }
  }
  if (has('ram')) {
    const ram = validateRam(value.ram, issues);
    if (ram !== null) {
      patch.ram = ram;
    }
  }
  if (has('notifications')) {
    const notifications = validateNotifications(value.notifications, issues);
    if (notifications !== null) {
      patch.notifications = notifications;
    }
  }
  if (has('logRetentionDays')) {
    const days = validateLogRetention(value.logRetentionDays, issues);
    if (days !== null) {
      patch.logRetentionDays = days;
    }
  }
  if (has('language')) {
    const language = validateLanguage(value.language, issues);
    if (language !== null) {
      patch.language = language;
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: patch };
}
