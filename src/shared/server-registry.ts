import type { PathPlatform, ValidationIssue, ValidationResult } from './settings';
import {
  validateBoolean,
  validateDifficulty,
  validateGameMode,
  validateMaxPlayers,
  validateMotd,
  validatePort,
  validateServerDirectory,
  validateServerName,
  validateServerRamMaxMb,
  validateVersionId,
  validateViewDistance,
  validateWorldName,
  type Difficulty,
  type GameMode,
} from './servers';

export const SERVER_REGISTRY_SCHEMA_VERSION = 1 as const;

export interface ServerRecoveryNotice {
  kind: 'corrupted' | 'unreadable';
  backupPath: string | null;
  registryFilePath: string;
}

export interface ServerRecordV1 {
  id: string;
  name: string;
  edition: 'java';
  versionId: string;
  versionType: 'release';
  directory: string;
  javaExecutablePath: string;
  ramMinMb: number;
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
  createdAt: string;
}

export interface ServerRegistryV1 {
  schemaVersion: 1;
  servers: ServerRecordV1[];
}

export const SERVER_RECORD_KEYS = [
  'id',
  'name',
  'edition',
  'versionId',
  'versionType',
  'directory',
  'javaExecutablePath',
  'ramMinMb',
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
  'createdAt',
] as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validateServerRecord(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<ServerRecordV1> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!(SERVER_RECORD_KEYS as readonly string[]).includes(key)) {
      issues.push({ path: key, code: 'unknown_field' });
    }
  }
  for (const key of SERVER_RECORD_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      issues.push({ path: key, code: 'missing_field' });
    }
  }

  let id: string | null = null;
  if (typeof value.id !== 'string' || !UUID_PATTERN.test(value.id)) {
    issues.push({ path: 'id', code: typeof value.id === 'string' ? 'invalid_value' : 'invalid_type' });
  } else {
    id = value.id;
  }
  if (value.edition !== 'java') {
    issues.push({
      path: 'edition',
      code: typeof value.edition === 'string' ? 'invalid_value' : 'invalid_type',
    });
  }
  if (value.versionType !== 'release') {
    issues.push({
      path: 'versionType',
      code: typeof value.versionType === 'string' ? 'invalid_value' : 'invalid_type',
    });
  }

  const name = validateServerName(value.name, 'name', issues);
  const versionId = validateVersionId(value.versionId, 'versionId', issues);
  const directory = validateServerDirectory(value.directory, 'directory', platform, issues);
  const javaExecutablePath = validateServerDirectory(
    value.javaExecutablePath,
    'javaExecutablePath',
    platform,
    issues,
  );
  const ramMaxMb = validateServerRamMaxMb(value.ramMaxMb, 'ramMaxMb', issues);
  let ramMinMb: number | null = null;
  if (
    typeof value.ramMinMb !== 'number' ||
    !Number.isInteger(value.ramMinMb) ||
    value.ramMinMb < 256 ||
    value.ramMinMb > 65536
  ) {
    issues.push({
      path: 'ramMinMb',
      code: typeof value.ramMinMb === 'number' ? 'out_of_range' : 'invalid_type',
    });
  } else {
    ramMinMb = value.ramMinMb;
  }
  if (ramMinMb !== null && ramMaxMb !== null && ramMinMb > ramMaxMb) {
    issues.push({ path: 'ramMinMb', code: 'min_greater_than_max' });
  }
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

  let createdAt: string | null = null;
  if (typeof value.createdAt !== 'string' || Number.isNaN(Date.parse(value.createdAt))) {
    issues.push({
      path: 'createdAt',
      code: typeof value.createdAt === 'string' ? 'invalid_value' : 'invalid_type',
    });
  } else {
    createdAt = value.createdAt;
  }

  if (
    issues.length > 0 ||
    id === null ||
    name === null ||
    versionId === null ||
    directory === null ||
    javaExecutablePath === null ||
    ramMaxMb === null ||
    ramMinMb === null ||
    maxPlayers === null ||
    gameMode === null ||
    difficulty === null ||
    worldName === null ||
    port === null ||
    motd === null ||
    onlineMode === null ||
    pvp === null ||
    viewDistance === null ||
    whiteList === null ||
    createdAt === null
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      id,
      name,
      edition: 'java',
      versionId,
      versionType: 'release',
      directory,
      javaExecutablePath,
      ramMinMb,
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
      createdAt,
    },
  };
}

function normalizeForCompare(value: string, platform: PathPlatform): string {
  return platform === 'win32' ? value.toLowerCase() : value;
}

export function validateServerRegistry(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<ServerRegistryV1> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(value)) {
    if (key !== 'schemaVersion' && key !== 'servers') {
      issues.push({ path: key, code: 'unknown_field' });
    }
  }
  if (value.schemaVersion !== SERVER_REGISTRY_SCHEMA_VERSION) {
    issues.push({
      path: 'schemaVersion',
      code: typeof value.schemaVersion === 'number' ? 'invalid_value' : 'invalid_type',
    });
  }
  if (!Array.isArray(value.servers)) {
    issues.push({ path: 'servers', code: 'invalid_type' });
    return { ok: false, issues };
  }

  const servers: ServerRecordV1[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  const directories = new Set<string>();
  for (let index = 0; index < value.servers.length; index += 1) {
    const raw: unknown = value.servers[index];
    const checked = validateServerRecord(raw, platform);
    if (!checked.ok) {
      for (const issue of checked.issues) {
        issues.push({
          path: `servers[${String(index)}]${issue.path === '' ? '' : `.${issue.path}`}`,
          code: issue.code,
        });
      }
      continue;
    }
    const record = checked.value;
    if (ids.has(record.id)) {
      issues.push({ path: `servers[${String(index)}].id`, code: 'invalid_value' });
    }
    ids.add(record.id);
    const nameKey = record.name.toLowerCase();
    if (names.has(nameKey)) {
      issues.push({ path: `servers[${String(index)}].name`, code: 'invalid_value' });
    }
    names.add(nameKey);
    const directoryKey = normalizeForCompare(record.directory, platform);
    if (directories.has(directoryKey)) {
      issues.push({ path: `servers[${String(index)}].directory`, code: 'invalid_value' });
    }
    directories.add(directoryKey);
    servers.push(record);
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION,
      servers,
    },
  };
}
