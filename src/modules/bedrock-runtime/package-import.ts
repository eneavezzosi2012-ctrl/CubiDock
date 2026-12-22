import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import {
  BEDROCK_EXECUTABLE_NAME,
  validateBedrockConfigInput,
  type BedrockConfigInput,
  type BedrockImportErrorCode,
  type BedrockImportResponse,
} from '../../shared/bedrock';
import {
  readBedrockProperties,
  saveBedrockProperties,
} from '../../modules/bedrock-runtime/properties-service';
import type { BedrockServerRecord } from '../../shared/server-registry';
import type { InstallProgress } from '../../shared/server-runtime';
import {
  isAbsolutePathForPlatform,
  type PathPlatform,
  type ValidationIssue,
} from '../../shared/settings';
import { openRegularFileNoFollow } from '../file-management/regular-file';
import type { ServerStore } from '../server-management/server-store';
import { BedrockZipError, extractBedrockZip, type ZipErrorCode } from './zip';

export interface BedrockImportOptions {
  config: unknown;
  zipPath: unknown;
  licenseAccepted: unknown;
  expectedSha256?: unknown;
  platform: PathPlatform;
  serverStore: ServerStore;
  now?: () => Date;
  idGenerator?: () => string;
  onProgress?: (progress: InstallProgress) => void;
  maxEntries?: number;
  maxTotalBytes?: number;
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

function mapZipError(code: ZipErrorCode): BedrockImportErrorCode {
  switch (code) {
    case 'unsafe_path':
      return 'unsafe_zip';
    case 'encrypted':
      return 'encrypted_zip';
    case 'unsupported_method':
      return 'unsupported_zip';
    case 'zip64':
      return 'zip64_zip';
    case 'symlink_entry':
      return 'symlink_zip';
    case 'duplicate_entry':
      return 'duplicate_zip';
    case 'limit_exceeded':
      return 'limit_exceeded';
    case 'crc_mismatch':
      return 'crc_mismatch';
    case 'invalid_archive':
      return 'invalid_zip';
    default:
      return 'io';
  }
}

function fail(
  code: BedrockImportErrorCode,
  issues?: ValidationIssue[],
): { ok: false; error: { code: BedrockImportErrorCode; issues?: ValidationIssue[] } } {
  return issues === undefined
    ? { ok: false, error: { code } }
    : { ok: false, error: { code, issues } };
}

async function hashFileSha256(filePath: string): Promise<string | null> {
  const opened = await openRegularFileNoFollow(filePath);
  if (!opened.ok) {
    return null;
  }
  const handle = opened.handle;
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) {
        break;
      }
      hash.update(buffer.subarray(0, bytesRead));
    }
    return hash.digest('hex');
  } catch {
    return null;
  } finally {
    await handle.close().catch(() => undefined);
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await lstat(target);
    return true;
  } catch {
    return false;
  }
}

async function prepareTargetDirectory(
  directory: string,
): Promise<
  | { ok: true; createdDirs: string[]; targetCreated: boolean }
  | { ok: false; code: 'directory_not_empty' | 'directory_io' }
> {
  try {
    const info = await lstat(directory);
    if (info.isSymbolicLink() || !info.isDirectory()) {
      return { ok: false, code: 'directory_not_empty' };
    }
    const entries = await readdir(directory);
    if (entries.length > 0) {
      return { ok: false, code: 'directory_not_empty' };
    }
    return { ok: true, createdDirs: [], targetCreated: false };
  } catch (error) {
    if (errorCode(error) !== 'ENOENT') {
      return { ok: false, code: 'directory_io' };
    }
  }
  const createdDirs: string[] = [];
  let cursor = directory;
  for (;;) {
    if (await pathExists(cursor)) {
      break;
    }
    createdDirs.push(cursor);
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      break;
    }
    cursor = parent;
  }
  try {
    await mkdir(directory, { recursive: true, mode: 0o700 });
  } catch {
    for (const dir of createdDirs) {
      await rmdir(dir).catch(() => undefined);
    }
    return { ok: false, code: 'directory_io' };
  }
  return { ok: true, createdDirs, targetCreated: true };
}

async function cleanupCreatedTarget(
  directory: string,
  result: { createdDirs: string[]; targetCreated: boolean },
): Promise<void> {
  if (result.targetCreated) {
    await rm(directory, { recursive: true, force: true }).catch(() => undefined);
    for (const dir of result.createdDirs) {
      await rmdir(dir).catch(() => undefined);
    }
    return;
  }
  const entries = await readdir(directory).catch(() => null);
  if (entries === null) {
    return;
  }
  for (const entry of entries) {
    await rm(path.join(directory, entry), { recursive: true, force: true }).catch(() => undefined);
  }
}

function versionIdFromZipPath(zipPath: string): string {
  const base = path.basename(zipPath);
  const match = /^bedrock-server-([0-9][0-9A-Za-z._-]{0,63})\.zip$/i.exec(base);
  return match?.[1] ?? 'custom';
}

async function verifyRequiredFiles(directory: string): Promise<boolean> {
  for (const name of [BEDROCK_EXECUTABLE_NAME, 'server.properties']) {
    let info;
    try {
      info = await lstat(path.join(directory, name));
    } catch {
      return false;
    }
    if (info.isSymbolicLink() || !info.isFile()) {
      return false;
    }
  }
  return true;
}

export async function importBedrockServer(
  options: BedrockImportOptions,
): Promise<BedrockImportResponse> {
  if (options.licenseAccepted !== true) {
    return fail('license_required');
  }
  const validated = validateBedrockConfigInput(options.config, options.platform);
  if (!validated.ok) {
    return fail('validation', validated.issues);
  }
  const config: BedrockConfigInput = validated.value;
  if (typeof options.zipPath !== 'string' || !isAbsolutePathForPlatform(options.zipPath, options.platform)) {
    return fail('validation', [{ path: 'zipPath', code: 'invalid_path' }]);
  }
  const zipPath = options.zipPath;
  let expectedSha256: string | null = null;
  if (options.expectedSha256 !== undefined && options.expectedSha256 !== '') {
    if (
      typeof options.expectedSha256 !== 'string' ||
      !/^[0-9a-fA-F]{64}$/.test(options.expectedSha256.trim())
    ) {
      return fail('validation', [{ path: 'expectedSha256', code: 'invalid_value' }]);
    }
    expectedSha256 = options.expectedSha256.trim().toLowerCase();
  }

  options.onProgress?.({ phase: 'metadata' });
  const zipInfoBefore = await lstat(zipPath).catch(() => null);
  if (zipInfoBefore === null || zipInfoBefore.isSymbolicLink() || !zipInfoBefore.isFile()) {
    return fail('invalid_zip');
  }
  const sha256 = await hashFileSha256(zipPath);
  if (sha256 === null) {
    return fail('invalid_zip');
  }
  if (expectedSha256 !== null && sha256 !== expectedSha256) {
    return fail('hash_mismatch');
  }
  const versionId = versionIdFromZipPath(zipPath);

  // Pre-check duplicates before extracting a large package.
  try {
    const existing = await options.serverStore.list();
    if (existing.some((server) => server.name.toLowerCase() === config.name.toLowerCase())) {
      return fail('duplicate_name');
    }
    if (
      existing.some(
        (server) =>
          (options.platform === 'win32'
            ? path.win32.resolve(server.directory).toLowerCase()
            : server.directory) ===
          (options.platform === 'win32'
            ? path.win32.resolve(config.directory).toLowerCase()
            : config.directory),
      )
    ) {
      return fail('duplicate_directory');
    }
  } catch {
    return fail('store_io');
  }

  const prepared = await prepareTargetDirectory(config.directory);
  if (!prepared.ok) {
    return fail(prepared.code);
  }

  options.onProgress?.({ phase: 'writing' });
  let extraction: { entries: unknown[]; totalUncompressedBytes: number };
  try {
    extraction = await extractBedrockZip(zipPath, config.directory);
  } catch (error) {
    await cleanupCreatedTarget(config.directory, prepared);
    if (error instanceof BedrockZipError) {
      return fail(mapZipError(error.code));
    }
    return fail('io');
  }

  try {
    if (!(await verifyRequiredFiles(config.directory))) {
      await cleanupCreatedTarget(config.directory, prepared);
      return fail('missing_required_files');
    }
    const current = await readBedrockProperties(config.directory, {
      platform: options.platform,
    });
    if (!current.ok) {
      await cleanupCreatedTarget(config.directory, prepared);
      return fail('io');
    }
    const nextFields = {
      serverName: config.serverName,
      gameMode: config.gameMode,
      difficulty: config.difficulty,
      maxPlayers: String(config.maxPlayers),
      onlineMode: String(config.onlineMode),
      allowList: String(config.allowList),
      port: String(config.port),
      udpPorts: config.udpPorts,
      portV6: current.fields.portV6 ?? '',
      worldName: config.worldName,
      viewDistance: String(config.viewDistance),
    };
    const saved = await saveBedrockProperties(config.directory, nextFields, {
      platform: options.platform,
    });
    if (!saved.ok) {
      await cleanupCreatedTarget(config.directory, prepared);
      return fail('io');
    }
    const now = (options.now ?? (() => new Date()))();
    const timestamp = now.toISOString();
    const record: BedrockServerRecord = {
      id: (options.idGenerator ?? randomUUID)(),
      name: config.name,
      edition: 'bedrock',
      versionId,
      versionType: 'release',
      directory: config.directory,
      port: config.port,
      udpPorts: config.udpPorts,
      maxPlayers: config.maxPlayers,
      gameMode: config.gameMode,
      difficulty: config.difficulty,
      worldName: config.worldName,
      serverName: config.serverName,
      onlineMode: config.onlineMode,
      allowList: config.allowList,
      viewDistance: config.viewDistance,
      licenseAcceptedAt: timestamp,
      createdAt: timestamp,
    };
    const added = await options.serverStore.add(record);
    if (!added.ok) {
      await cleanupCreatedTarget(config.directory, prepared);
      switch (added.error.code) {
        case 'duplicate_name':
          return fail('duplicate_name');
        case 'duplicate_directory':
          return fail('duplicate_directory');
        case 'validation':
          return fail('validation', added.error.issues);
        default:
          return fail('store_io');
      }
    }
    options.onProgress?.({ phase: 'done' });
    return {
      ok: true,
      server: added.server as BedrockServerRecord,
      zipInfo: {
        sha256,
        versionId,
        entries: extraction.entries.length,
        uncompressedBytes: extraction.totalUncompressedBytes,
      },
    };
  } catch (error) {
    await cleanupCreatedTarget(config.directory, prepared);
    if (error instanceof BedrockZipError) {
      return fail(mapZipError(error.code));
    }
    return fail('io');
  }
}
