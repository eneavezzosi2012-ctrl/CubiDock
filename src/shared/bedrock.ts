import type { PathPlatform, ValidationIssue, ValidationResult } from './settings';
import { validateServerDirectory, validateServerName, validateVersionId } from './servers';

export const BEDROCK_DEFAULT_PORT = 19132;
export const BEDROCK_DEFAULT_WORLD_NAME = 'Bedrock level';
export const BEDROCK_DEFAULT_SERVER_NAME = 'Dedicated Server';
export const BEDROCK_MAX_PLAYERS_MIN = 1;
export const BEDROCK_MAX_PLAYERS_MAX = 1000;
export const BEDROCK_VIEW_DISTANCE_MIN = 5;
export const BEDROCK_VIEW_DISTANCE_MAX = 1024;
export const BEDROCK_VIEW_DISTANCE_DEFAULT = 32;
export const BEDROCK_MAX_PLAYERS_DEFAULT = 10;
export const BEDROCK_GAME_MODES = ['survival', 'creative', 'adventure'] as const;
export type BedrockGameMode = (typeof BEDROCK_GAME_MODES)[number];
export const BEDROCK_GAME_MODE_DEFAULT: BedrockGameMode = 'survival';
export const BEDROCK_DIFFICULTIES = ['peaceful', 'easy', 'normal', 'hard'] as const;
export type BedrockDifficulty = (typeof BEDROCK_DIFFICULTIES)[number];
export const BEDROCK_DIFFICULTY_DEFAULT: BedrockDifficulty = 'easy';

export const BEDROCK_EXECUTABLE_NAME = 'bedrock_server.exe';
export const BEDROCK_WORLD_NAME_MAX_LENGTH = 128;
export const BEDROCK_SERVER_NAME_MAX_LENGTH = 256;

export type BedrockPlatformSupport =
  | { supported: true }
  | { supported: false; reason: 'linux_p2' | 'macos_unsupported' };

export function getBedrockPlatformSupport(nodePlatform: string): BedrockPlatformSupport {
  if (nodePlatform === 'win32') {
    return { supported: true };
  }
  if (nodePlatform === 'darwin') {
    return { supported: false, reason: 'macos_unsupported' };
  }
  return { supported: false, reason: 'linux_p2' };
}

export interface BedrockConfigInput {
  name: string;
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
}

export const BEDROCK_CONFIG_KEYS = [
  'name',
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
] as const;

const WINDOWS_DEVICE_PATTERN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function isWindowsDeviceName(value: string): boolean {
  // Windows ignores trailing spaces and dots before the first extension.
  const base = (value.trim().split('.')[0] ?? '').replace(/[. ]+$/g, '');
  return WINDOWS_DEVICE_PATTERN.test(base);
}
const ILLEGAL_WORLD_CHARS = /[\\/:*?"<>|;]/;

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

export function validateBedrockWorldName(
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
    value.length > BEDROCK_WORLD_NAME_MAX_LENGTH ||
    value === '.' ||
    value === '..' ||
    value.trim() !== value ||
    value.startsWith('.') ||
    value.endsWith('.') ||
    value.endsWith(' ') ||
    hasControlCharacters(value) ||
    ILLEGAL_WORLD_CHARS.test(value) ||
    isWindowsDeviceName(value)
  ) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value;
}

export function validateBedrockServerName(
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
    trimmed.length > BEDROCK_SERVER_NAME_MAX_LENGTH ||
    trimmed.includes(';') ||
    hasControlCharacters(trimmed)
  ) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return trimmed;
}

export function validateBedrockPort(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (value < 1 || value > 65535) {
    issues.push({ path, code: 'out_of_range' });
    return null;
  }
  return value;
}

export function validateBedrockMaxPlayers(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (value < BEDROCK_MAX_PLAYERS_MIN || value > BEDROCK_MAX_PLAYERS_MAX) {
    issues.push({ path, code: 'out_of_range' });
    return null;
  }
  return value;
}

export function validateBedrockViewDistance(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): number | null {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (value < BEDROCK_VIEW_DISTANCE_MIN || value > BEDROCK_VIEW_DISTANCE_MAX) {
    issues.push({ path, code: 'out_of_range' });
    return null;
  }
  return value;
}

export function validateBedrockGameMode(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): BedrockGameMode | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (!(BEDROCK_GAME_MODES as readonly string[]).includes(value)) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value as BedrockGameMode;
}

export function validateBedrockDifficulty(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): BedrockDifficulty | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  if (!(BEDROCK_DIFFICULTIES as readonly string[]).includes(value)) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return value as BedrockDifficulty;
}

export function validateBedrockBoolean(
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

function parsePortNumber(raw: string): number | null {
  if (!/^[0-9]{1,5}$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    return null;
  }
  return value;
}

function parsePortRange(raw: string): { start: number; end: number } | null {
  const match = /^([0-9]{1,5})(?:-([0-9]{1,5}))?$/.exec(raw);
  if (match === null) {
    return null;
  }
  const start = parsePortNumber(match[1] as string);
  const end = match[2] === undefined ? start : parsePortNumber(match[2]);
  if (start === null || end === null || start > end) {
    return null;
  }
  return { start, end };
}

/**
 * Validates the Bedrock `server-udp-ports` value.
 * Accepted forms (empty string means default to server-port):
 *   19489, 19400-19500, 29489:19489, 21200-21300:19400-19500
 * Ranges on both sides of ':' must have the same length.
 */
export function validateBedrockUdpPorts(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): string | null {
  if (typeof value !== 'string') {
    issues.push({ path, code: 'invalid_type' });
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length > 128 || hasControlCharacters(trimmed)) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  const parts = trimmed.split(':');
  if (parts.length > 2) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  const left = parsePortRange(parts[0] as string);
  if (left === null) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  if (parts.length === 1) {
    return trimmed;
  }
  const right = parsePortRange(parts[1] as string);
  if (right === null) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  const leftLength = left.end - left.start + 1;
  const rightLength = right.end - right.start + 1;
  if (leftLength !== rightLength) {
    issues.push({ path, code: 'invalid_value' });
    return null;
  }
  return trimmed;
}

export function validateBedrockConfigInput(
  value: unknown,
  platform: PathPlatform,
): ValidationResult<BedrockConfigInput> {
  if (!isRecord(value)) {
    return { ok: false, issues: [{ path: '', code: 'invalid_object' }] };
  }
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(value)) {
    if (!(BEDROCK_CONFIG_KEYS as readonly string[]).includes(key)) {
      issues.push({ path: key, code: 'unknown_field' });
    }
  }
  for (const key of BEDROCK_CONFIG_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) {
      issues.push({ path: key, code: 'missing_field' });
    }
  }
  const name = validateServerName(value.name, 'name', issues);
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
  if (
    issues.length > 0 ||
    name === null ||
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
    viewDistance === null
  ) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      name,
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
    },
  };
}

export function validateBedrockVersionId(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): string | null {
  return validateVersionId(value, path, issues);
}

export type BedrockImportErrorCode =
  | 'forbidden'
  | 'validation'
  | 'license_required'
  | 'platform_unsupported'
  | 'hash_mismatch'
  | 'directory_not_empty'
  | 'directory_io'
  | 'invalid_zip'
  | 'unsafe_zip'
  | 'encrypted_zip'
  | 'unsupported_zip'
  | 'zip64_zip'
  | 'symlink_zip'
  | 'duplicate_zip'
  | 'limit_exceeded'
  | 'crc_mismatch'
  | 'missing_required_files'
  | 'duplicate_name'
  | 'duplicate_directory'
  | 'store_io'
  | 'io';

export interface BedrockImportRequest {
  config: unknown;
  zipPath: unknown;
  licenseAccepted: unknown;
  expectedSha256?: unknown;
}

export interface BedrockImportResult {
  ok: true;
  server: import('./server-registry').BedrockServerRecord;
  zipInfo: {
    sha256: string;
    versionId: string;
    entries: number;
    uncompressedBytes: number;
  };
}

export type BedrockImportResponse =
  | BedrockImportResult
  | {
      ok: false;
      error: { code: BedrockImportErrorCode; issues?: ValidationIssue[] };
    };

export type BedrockAvailabilityResponse =
  | { ok: true; supported: true }
  | { ok: true; supported: false; reason: 'linux_p2' | 'macos_unsupported' }
  | { ok: false; error: { code: 'forbidden' } };

export const BEDROCK_IMPORT_REQUEST_KEYS = [
  'config',
  'zipPath',
  'licenseAccepted',
  'expectedSha256',
] as const;
