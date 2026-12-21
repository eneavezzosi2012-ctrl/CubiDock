export const BACKUPS_DIRECTORY_NAME = 'backups';
export const BACKUP_MANIFEST_NAME = 'manifest.json';
export const BACKUP_FORMAT_VERSION = 1 as const;
export const MAX_BACKUP_ENTRIES = 50_000;
export const MAX_BACKUP_FILE_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_BACKUP_TOTAL_BYTES = 4 * 1024 * 1024 * 1024;
export const MAX_ARCHIVE_DECOMPRESSED_BYTES = MAX_BACKUP_TOTAL_BYTES + 256 * 1024 * 1024;
export const MAX_BACKUP_MANIFEST_BYTES = 16 * 1024 * 1024;
export const MAX_ARCHIVE_PATH_BYTES = 512;

export const BACKUP_CONFIG_FILE_NAMES = [
  'server.properties',
  'eula.txt',
  'whitelist.json',
  'ops.json',
  'banned-players.json',
  'banned-ips.json',
] as const;

export type BackupConfigFileName = (typeof BACKUP_CONFIG_FILE_NAMES)[number];

export const BEDROCK_BACKUP_CONFIG_FILE_PATHS = [
  'server.properties',
  'allowlist.json',
  'config/default/permissions.json',
  'permissions.json',
] as const;

export function isBedrockBackupConfigFilePath(path: string): boolean {
  return (BEDROCK_BACKUP_CONFIG_FILE_PATHS as readonly string[]).includes(path);
}

export const BACKUP_FILE_NAME_PATTERN = /^backup-\d{8}-\d{6}(?:-\d+)?\.tar\.gz$/;

export function isBackupFileName(value: unknown): value is string {
  return typeof value === 'string' && BACKUP_FILE_NAME_PATTERN.test(value);
}

export function isBackupConfigFileName(name: string): boolean {
  return (BACKUP_CONFIG_FILE_NAMES as readonly string[]).includes(name);
}

export interface BackupFileManifestEntry {
  path: string;
  size: number;
  sha256: string;
}

export interface BackupManifestV1 {
  formatVersion: 1;
  createdAt: string;
  serverId: string;
  serverName: string;
  worldDirectory: string;
  worldParent?: 'worlds';
  files: BackupFileManifestEntry[];
}

export interface BackupListItem {
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  readable: boolean;
  worldDirectory: string | null;
  worldParent?: 'worlds';
}

export type BackupErrorCode =
  | 'forbidden'
  | 'validation'
  | 'not_found'
  | 'server_active'
  | 'busy'
  | 'world_missing'
  | 'unsupported_file'
  | 'invalid_world_name'
  | 'invalid_directory'
  | 'backups_directory_invalid'
  | 'corrupt_archive'
  | 'safety_backup_failed'
  | 'restore_failed'
  | 'limit_exceeded'
  | 'io';

export type BackupListResult =
  | { ok: true; backups: BackupListItem[] }
  | { ok: false; error: { code: BackupErrorCode } };

export type BackupCreateResult =
  | { ok: true; backup: BackupListItem }
  | { ok: false; error: { code: BackupErrorCode } };

export type BackupRestoreResult =
  | { ok: true; backup: BackupListItem; safetyBackup: BackupListItem }
  | { ok: false; error: { code: BackupErrorCode } };

export type BackupDeleteResult = { ok: true } | { ok: false; error: { code: BackupErrorCode } };

export interface BackupRestoreRequest {
  serverId: string;
  fileName: string;
  confirmed: boolean;
}

export interface BackupDeleteRequest {
  serverId: string;
  fileName: string;
  confirmed: boolean;
}
