import {
  isAbsolutePathForPlatform,
  RAM_MAX_MB,
  RAM_MIN_MB,
  type PathPlatform,
  type ValidationIssue,
  type ValidationResult,
} from './settings';

export const SERVER_NAME_MAX_LENGTH = 64;
export const MAX_PLAYERS_MIN = 1;
export const MAX_PLAYERS_MAX = 1000;
export const MAX_PLAYERS_DEFAULT = 20;
export const PORT_MIN = 1;
export const PORT_MAX = 65535;
export const PORT_DEFAULT = 25565;
export const GAME_MODES = ['survival', 'creative', 'adventure', 'spectator'] as const;
export type GameMode = (typeof GAME_MODES)[number];
export const GAME_MODE_DEFAULT: GameMode = 'survival';
export const DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];
export const DIFFICULTY_DEFAULT: Difficulty = 'easy';
export const WORLD_NAME_MAX_LENGTH = 64;
export const WORLD_NAME_DEFAULT = 'world';
export const MOTD_MAX_LENGTH = 256;
export const MOTD_DEFAULT = 'A Minecraft Server';
export const VIEW_DISTANCE_MIN = 3;
export const VIEW_DISTANCE_MAX = 32;
export const VIEW_DISTANCE_DEFAULT = 10;
export const SERVER_RAM_MIN_MB = RAM_MIN_MB;
export const SERVER_RAM_MAX_MB = RAM_MAX_MB;
export const SERVER_RAM_DEFAULT_MB = 2048;
export const VERSION_ID_MAX_LENGTH = 64;

export interface ServerConfigInput {
  name: string;
  directory: string;
  ramMaxMb: number;
  maxPlayers: number;
  gameMode: GameMode;
  difficulty: Difficulty;
  worldName: string;
  port: number;
  motd: string;
  onlineMode: boolean;
  pvp: boolean;
  viewDistance: number;
  whiteList: boolean;
}

export const SERVER_CONFIG_KEYS = [
  'name',
  'directory',
  'ramMaxMb',
  'maxPlayers',
  'gameMode',
  'difficulty',
  'worldName',
  'port',
  'motd',
  'onlineMode',
  'pvp',
  'viewDistance',
  'whiteList',
] as const;

const WINDOWS_RESERVED_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isReservedWindowsName(value: string): boolean {
  // Windows ignores trailing spaces and dots before the first extension.
  const base = (value.split('.')[0] ?? '').replace(/[. ]+$/g, '').toLowerCase();
  return WINDOWS_RESERVED_NAMES.has(base);
}

export function validateServerName(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  const trimmed = value.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > SERVER_NAME_MAX_LENGTH ||
    hasControlCharacters(trimmed)
  ) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return trimmed;
}

export function validateWorldName(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (
    value.length === 0 ||
    value.length > WORLD_NAME_MAX_LENGTH ||
    !/^[A-Za-z0-9][A-Za-z0-9._ -]*$/.test(value) ||
    value.endsWith('.') ||
    value.endsWith(' ') ||
    isReservedWindowsName(value)
  ) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value;
}

export function validateMotd(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (value.length > MOTD_MAX_LENGTH || hasControlCharacters(value)) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value;
}

export function validateGameMode(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): GameMode | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (!(GAME_MODES as readonly string[]).includes(value)) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value as GameMode;
}

export function validateDifficulty(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): Difficulty | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (!(DIFFICULTIES as readonly string[]).includes(value)) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value as Difficulty;
}

function validateIntegerInRange(
  value: unknown,
  path: string,
  min: number,
  max: number,
  issues: ValidationIssue[],
): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (value < min || value > max) {
    issues.push({ path, code: 'out_of_range' });
    return null;
  }
  return value;
}

export function validatePort(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): number | null {
  return validateIntegerInRange(value, path, PORT_MIN, PORT_MAX, issues);
}

export function validateMaxPlayers(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): number | null {
  return validateIntegerInRange(value, path, MAX_PLAYERS_MIN, MAX_PLAYERS_MAX, issues);
}

export function validateViewDistance(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): number | null {
  return validateIntegerInRange(value, path, VIEW_DISTANCE_MIN, VIEW_DISTANCE_MAX, issues);
}

export function validateServerRamMaxMb(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): number | null {
  return validateIntegerInRange(value, path, SERVER_RAM_MIN_MB, SERVER_RAM_MAX_MB, issues);
}

export function validateServerDirectory(
  value: unknown,
  path: string,
  platform: PathPlatform,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (!isAbsolutePathForPlatform(value, platform)) {
    issues.push({ path, code: 'invalid_path' });
    return null;
  }
  return value;
}

export function validateBoolean(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): boolean | null {
  if (typeof value !== 'boolean') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  return value;
}

export function validateVersionId(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (
    value.length === 0 ||
    value.length > VERSION_ID_MAX_LENGTH ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)
  ) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value;
}

export function validateServerConfigInput(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<ServerConfigInput> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!(SERVER_CONFIG_KEYS as readonly string[]).includes(key)) {
      issues.push({ path: key, code: 'unknown_field' });
    }
  }
  for (const key of SERVER_CONFIG_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      issues.push({ path: key, code: 'missing_field' });
    }
  }

  const name = validateServerName(value.name, 'name', issues);
  const directory = validateServerDirectory(value.directory, 'directory', platform, issues);
  const ramMaxMb = validateServerRamMaxMb(value.ramMaxMb, 'ramMaxMb', issues);
  const maxPlayers = validateMaxPlayers(value.maxPlayers, 'maxPlayers', issues);
  const gameMode = validateGameMode(value.gameMode, 'gameMode', issues);
  const difficulty = validateDifficulty(value.difficulty, 'difficulty', issues);
  const worldName = validateWorldName(value.worldName, 'worldName', issues);
  const port = validatePort(value.port, 'port', issues);
  const motd = validateMotd(value.motd, 'motd', issues);
  const onlineMode = validateBoolean(value.onlineMode, 'onlineMode', issues);
  const pvp = validateBoolean(value.pvp, 'pvp', issues);
  const viewDistance = validateViewDistance(value.viewDistance, 'viewDistance', issues);
  const whiteList = validateBoolean(value.whiteList, 'whiteList', issues);

  if (
    issues.length > 0 ||
    name === null ||
    directory === null ||
    ramMaxMb === null ||
    maxPlayers === null ||
    gameMode === null ||
    difficulty === null ||
    worldName === null ||
    port === null ||
    motd === null ||
    onlineMode === null ||
    pvp === null ||
    viewDistance === null ||
    whiteList === null
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      name,
      directory,
      ramMaxMb,
      maxPlayers,
      gameMode,
      difficulty,
      worldName,
      port,
      motd,
      onlineMode,
      pvp,
      viewDistance,
      whiteList,
    },
  };
}

export function safeServerDirectoryName(name: string): string {
  let slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length === 0) {
    slug = 'server';
  }
  if (slug.length > 48) {
    slug = slug.slice(0, 48).replace(/-+$/g, '');
  }
  if (slug.length === 0) {
    slug = 'server';
  }
  if (isReservedWindowsName(slug)) {
    slug = `${slug}-server`;
  }
  return slug;
}

export function escapePropertyValue(value: string): string {
  let out = '';
  for (let index = 0; index < value.length; index += 1) {
    const char = value.charAt(index);
    const code = value.charCodeAt(index);
    if (char === '\\') {
      out += '\\\\';
    } else if (char === '\n') {
      out += '\\n';
    } else if (char === '\r') {
      out += '\\r';
    } else if (char === '\t') {
      out += '\\t';
    } else if (char === '\f') {
      out += '\\f';
    } else if (code < 0x20 || code > 0x7e) {
      out += `\\u${code.toString(16).padStart(4, '0')}`;
    } else if (index === 0 && char === ' ') {
      out += '\\ ';
    } else {
      out += char;
    }
  }
  return out;
}

export function buildServerProperties(config: ServerConfigInput): string {
  const entries: Array<[string, string]> = [
    ['server-port', String(config.port)],
    ['max-players', String(config.maxPlayers)],
    ['gamemode', config.gameMode],
    ['difficulty', config.difficulty],
    ['level-name', config.worldName],
    ['motd', escapePropertyValue(config.motd)],
    ['online-mode', String(config.onlineMode)],
    ['pvp', String(config.pvp)],
    ['view-distance', String(config.viewDistance)],
    ['white-list', String(config.whiteList)],
  ];
  const lines = ['#Minecraft server properties'];
  for (const [key, value] of entries) {
    lines.push(`${key}=${value}`);
  }
  return `${lines.join('\n')}\n`;
}
