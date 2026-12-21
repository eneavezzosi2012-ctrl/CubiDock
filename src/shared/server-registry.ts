import type { PathPlatform, ValidationIssue, ValidationResult } from './settings';
import {
  validateBedrockBoolean,
  validateBedrockDifficulty,
  validateBedrockGameMode,
  validateBedrockMaxPlayers,
  validateBedrockPort,
  validateBedrockServerName,
  validateBedrockUdpPorts,
  validateBedrockVersionId,
  validateBedrockViewDistance,
  validateBedrockWorldName,
  type BedrockDifficulty,
  type BedrockGameMode,
} from './bedrock';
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

export const SERVER_REGISTRY_SCHEMA_VERSION = 2 as const;
export const SERVER_REGISTRY_LEGACY_SCHEMA_VERSION = 1 as const;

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

export interface BedrockServerRecord {
  id: string;
  name: string;
  edition: 'bedrock';
  versionId: string;
  versionType: 'release';
  directory: string;
  port: number;
  udpPorts: string;
  maxPlayers: number;
  gameMode: BedrockGameMode;
  difficulty: BedrockDifficulty;
  worldName: string;
  serverName: string;
  onlineMode: boolean;
  allowList: boolean;
  viewDistance: number;
  licenseAcceptedAt: string;
  createdAt: string;
}

export type ServerRecord = ServerRecordV1 | BedrockServerRecord;

/** @deprecated Use ServerRegistry (schema v2). Kept for reading legacy files. */
export interface ServerRegistryV1 {
  schemaVersion: 1;
  servers: ServerRecordV1[];
}

export interface ServerRegistry {
  schemaVersion: 2;
  servers: ServerRecord[];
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

export const BEDROCK_SERVER_RECORD_KEYS = [
  'id',
  'name',
  'edition',
  'versionId',
  'versionType',
  'directory',
  'port',
  'udpPorts',
  'maxPlayers',
  'gameMode',
  'difficulty',
  'worldName',
  'serverName',
  'onlineMode',
  'allowList',
  'viewDistance',
  'licenseAcceptedAt',
  'createdAt',
] as const;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function validateExactKeys(
  value: Record<string, unknown>,
  keys: readonly string[],
  issues: ValidationIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      issues.push({ path: key, code: 'unknown_field' });
    }
  }
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      issues.push({ path: key, code: 'missing_field' });
    }
  }
}

function validateId(value: Record<string, unknown>, issues: ValidationIssue[]): string | null {
  if (typeof value.id !== 'string' || !UUID_PATTERN.test(value.id)) {
    issues.push({ path: 'id', code: typeof value.id === 'string' ? 'invalid_value' : 'invalid_type' });
    return null;
  }
  return value.id;
}

function validateCreatedAt(value: unknown, path: string, issues: ValidationIssue[]): string | null {
  if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
    issues.push({
      path,
      code: typeof value === 'string' ? 'invalid_value' : 'invalid_type',
    });
    return null;
  }
  return value;
}

function validateJavaServerRecord(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<ServerRecordV1> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  validateExactKeys(value, SERVER_RECORD_KEYS, issues);

  const id = validateId(value, issues);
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
  const createdAt = validateCreatedAt(value.createdAt, 'createdAt', issues);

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

function validateBedrockServerRecord(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<BedrockServerRecord> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  validateExactKeys(value, BEDROCK_SERVER_RECORD_KEYS, issues);

  const id = validateId(value, issues);
  if (value.edition !== 'bedrock') {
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
  const versionId = validateBedrockVersionId(value.versionId, 'versionId', issues);
  const directory = validateServerDirectory(value.directory, 'directory', platform, issues);
  const port = validateBedrockPort(value.port, 'port', issues);
  const udpPorts = validateBedrockUdpPorts(value.udpPorts, 'udpPorts', issues);
  const maxPlayers = validateBedrockMaxPlayers(value.maxPlayers, 'maxPlayers', issues);
  const gameMode = validateBedrockGameMode(value.gameMode, 'gameMode', issues);
  const difficulty = validateBedrockDifficulty(value.difficulty, 'difficulty', issues);
  const worldName = validateBedrockWorldName(value.worldName, 'worldName', issues);
  const serverName = validateBedrockServerName(value.serverName, 'serverName', issues);
  const onlineMode = validateBedrockBoolean(value.onlineMode, 'onlineMode', issues);
  const allowList = validateBedrockBoolean(value.allowList, 'allowList', issues);
  const viewDistance = validateBedrockViewDistance(value.viewDistance, 'viewDistance', issues);
  let licenseAcceptedAt: string | null = null;
  if (
    typeof value.licenseAcceptedAt !== 'string' ||
    Number.isNaN(Date.parse(value.licenseAcceptedAt))
  ) {
    issues.push({
      path: 'licenseAcceptedAt',
      code: typeof value.licenseAcceptedAt === 'string' ? 'invalid_value' : 'invalid_type',
    });
  } else {
    licenseAcceptedAt = value.licenseAcceptedAt;
  }
  const createdAt = validateCreatedAt(value.createdAt, 'createdAt', issues);

  if (
    issues.length > 0 ||
    id === null ||
    name === null ||
    versionId === null ||
    directory === null ||
    port === null ||
    udpPorts === null ||
    maxPlayers === null ||
    gameMode === null ||
    difficulty === null ||
    worldName === null ||
    serverName === null ||
    onlineMode === null ||
    allowList === null ||
    viewDistance === null ||
    licenseAcceptedAt === null ||
    createdAt === null
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      id,
      name,
      edition: 'bedrock',
      versionId,
      versionType: 'release',
      directory,
      port,
      udpPorts,
      maxPlayers,
      gameMode,
      difficulty,
      worldName,
      serverName,
      onlineMode,
      allowList,
      viewDistance,
      licenseAcceptedAt,
      createdAt,
    },
  };
}

export function validateServerRecord(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<ServerRecord> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  if (value.edition === 'bedrock') {
    return validateBedrockServerRecord(value, platform);
  }
  return validateJavaServerRecord(value, platform);
}

function normalizeForCompare(value: string, platform: PathPlatform): string {
  return platform === 'win32' ? value.toLowerCase() : value;
}

function validateRegistryServers(
  serversInput: unknown,
  platform: PathPlatform,
  validateRecord: (value: unknown, platform: PathPlatform) => ValidationResult<ServerRecord>,
): { ok: true; servers: ServerRecord[] } | { ok: false; issues: ValidationIssue[] } {
  const issues: ValidationIssue[] = [];
  if (!Array.isArray(serversInput)) {
    return { ok: false, issues: [{ path: 'servers', code: 'invalid_type' }] };
  }
  const servers: ServerRecord[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();
  const directories = new Set<string>();
  for (let index = 0; index < serversInput.length; index += 1) {
    const raw: unknown = serversInput[index];
    const checked = validateRecord(raw, platform);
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
  return { ok: true, servers };
}

export function validateServerRegistry(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<ServerRegistry> {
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
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  const servers = validateRegistryServers(value.servers, platform, validateServerRecord);
  if (!servers.ok) {
    return { ok: false, issues: servers.issues };
  }
  return {
    ok: true,
    value: {
      schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION,
      servers: servers.servers,
    },
  };
}

export function validateLegacyServerRegistryV1(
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
  if (value.schemaVersion !== SERVER_REGISTRY_LEGACY_SCHEMA_VERSION) {
    issues.push({
      path: 'schemaVersion',
      code: typeof value.schemaVersion === 'number' ? 'invalid_value' : 'invalid_type',
    });
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  if (!Array.isArray(value.servers)) {
    return { ok: false, issues: [{ path: 'servers', code: 'invalid_type' }] };
  }
  const servers: ServerRecordV1[] = [];
  for (let index = 0; index < value.servers.length; index += 1) {
    const raw: unknown = value.servers[index];
    const checked = validateJavaServerRecord(raw, platform);
    if (!checked.ok) {
      for (const issue of checked.issues) {
        issues.push({
          path: `servers[${String(index)}]${issue.path === '' ? '' : `.${issue.path}`}`,
          code: issue.code,
        });
      }
      continue;
    }
    servers.push(checked.value);
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  const checked = validateRegistryServers(servers, platform, validateJavaServerRecord);
  if (!checked.ok) {
    return { ok: false, issues: checked.issues };
  }
  return {
    ok: true,
    value: {
      schemaVersion: SERVER_REGISTRY_LEGACY_SCHEMA_VERSION,
      servers: checked.servers as ServerRecordV1[],
    },
  };
}

export interface MigratedRegistry {
  registry: ServerRegistry;
  migratedFromV1: boolean;
}

export function migrateServerRegistry(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<MigratedRegistry> {
  if (isRecord(value) && value.schemaVersion === SERVER_REGISTRY_LEGACY_SCHEMA_VERSION) {
    const legacy = validateLegacyServerRegistryV1(value, platform);
    if (!legacy.ok) {
      return legacy;
    }
    return {
      ok: true,
      value: {
        registry: {
          schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION,
          servers: legacy.value.servers,
        },
        migratedFromV1: true,
      },
    };
  }
  const current = validateServerRegistry(value, platform);
  if (!current.ok) {
    return current;
  }
  return {
    ok: true,
    value: { registry: current.value, migratedFromV1: false },
  };
}
