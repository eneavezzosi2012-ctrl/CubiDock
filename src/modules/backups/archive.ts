import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import {
  BACKUP_CONFIG_FILE_NAMES,
  BACKUP_FORMAT_VERSION,
  BACKUP_MANIFEST_NAME,
  MAX_ARCHIVE_PATH_BYTES,
  MAX_BACKUP_ENTRIES,
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_MANIFEST_BYTES,
  MAX_BACKUP_TOTAL_BYTES,
  isBackupConfigFileName,
  type BackupFileManifestEntry,
  type BackupManifestV1,
} from '../../shared/backups';
import type { PathPlatform } from '../../shared/settings';
import { isPathInside, validateRelativePath } from '../file-management/path-safety';
import {
  ArchiveError,
  readTarGzArchive,
  validateArchivePath,
  writeTarGzArchive,
  type ArchiveSourceEntry,
} from './tar';

export { ArchiveError, readTarGzArchive, validateArchivePath, writeTarGzArchive };
export type { ArchiveSourceEntry };

const RESERVED_WORLD_NAMES = new Set<string>([
  'server.jar',
  'logs',
  'libraries',
  'crash-reports',
  'backups',
  'manifest.json',
  ...BACKUP_CONFIG_FILE_NAMES.map((name) => name.toLowerCase()),
  '.cubidock-restore',
]);

export function isReservedWorldDirectoryName(name: string): boolean {
  return RESERVED_WORLD_NAMES.has(name.toLowerCase());
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStrictIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) {
    return false;
  }
  return new Date(parsed).toISOString() === value;
}

function hasExactKeys(value: Record<string, unknown>, keys: readonly string[]): boolean {
  const actual = Object.keys(value);
  if (actual.length !== keys.length) {
    return false;
  }
  return keys.every((key) => Object.prototype.hasOwnProperty.call(value, key));
}

export function validateBackupManifest(value: unknown): BackupManifestV1 | null {
  if (!isRecord(value)) {
    return null;
  }
  if (
    !hasExactKeys(value, [
      'formatVersion',
      'createdAt',
      'serverId',
      'serverName',
      'worldDirectory',
      'files',
    ])
  ) {
    return null;
  }
  if (value.formatVersion !== BACKUP_FORMAT_VERSION) {
    return null;
  }
  if (!isStrictIsoTimestamp(value.createdAt)) {
    return null;
  }
  if (
    typeof value.serverId !== 'string' ||
    value.serverId.length === 0 ||
    value.serverId.length > 128
  ) {
    return null;
  }
  if (
    typeof value.serverName !== 'string' ||
    value.serverName.length === 0 ||
    value.serverName.length > 256
  ) {
    return null;
  }
  if (typeof value.worldDirectory !== 'string') {
    return null;
  }
  const worldValidation = validateRelativePath(value.worldDirectory, { allowRoot: false });
  if (
    !worldValidation.ok ||
    worldValidation.segments.length !== 1 ||
    worldValidation.relative !== value.worldDirectory ||
    isReservedWorldDirectoryName(value.worldDirectory)
  ) {
    return null;
  }
  if (!Array.isArray(value.files) || value.files.length > MAX_BACKUP_ENTRIES) {
    return null;
  }
  const files: BackupFileManifestEntry[] = [];
  const seen = new Set<string>();
  const worldPrefix = `${value.worldDirectory}/`;
  for (const item of value.files) {
    if (!isRecord(item) || !hasExactKeys(item, ['path', 'size', 'sha256'])) {
      return null;
    }
    if (typeof item.path !== 'string') {
      return null;
    }
    const pathValidation = validateRelativePath(item.path, { allowRoot: false });
    if (
      !pathValidation.ok ||
      pathValidation.relative !== item.path ||
      Buffer.byteLength(item.path, 'utf8') > MAX_ARCHIVE_PATH_BYTES
    ) {
      return null;
    }
    if (
      item.path === BACKUP_MANIFEST_NAME ||
      !(isBackupConfigFileName(item.path) || item.path.startsWith(worldPrefix))
    ) {
      return null;
    }
    if (seen.has(item.path)) {
      return null;
    }
    seen.add(item.path);
    if (
      typeof item.size !== 'number' ||
      !Number.isSafeInteger(item.size) ||
      item.size < 0 ||
      item.size > MAX_BACKUP_FILE_BYTES
    ) {
      return null;
    }
    if (typeof item.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(item.sha256)) {
      return null;
    }
    files.push({ path: item.path, size: item.size, sha256: item.sha256 });
  }
  return {
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: value.createdAt,
    serverId: value.serverId,
    serverName: value.serverName,
    worldDirectory: value.worldDirectory,
    files,
  };
}

function parseManifestBytes(data: Buffer): BackupManifestV1 | null {
  if (data.length > MAX_BACKUP_MANIFEST_BYTES) {
    return null;
  }
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  return validateBackupManifest(parsed);
}

export async function readBackupManifest(
  archivePath: string,
  platform: PathPlatform,
): Promise<BackupManifestV1 | null> {
  let manifestBytes: Buffer | null = null;
  try {
    await readTarGzArchive(
      archivePath,
      {
        onEntry(header) {
          if (header.path !== BACKUP_MANIFEST_NAME || header.type !== 'file') {
            return null;
          }
          const chunks: Buffer[] = [];
          let total = 0;
          return {
            write(chunk) {
              total += chunk.length;
              if (total > MAX_BACKUP_MANIFEST_BYTES) {
                throw new ArchiveError('limit_exceeded', 'manifest too large');
              }
              chunks.push(Buffer.from(chunk));
            },
            end() {
              manifestBytes = Buffer.concat(chunks);
            },
          };
        },
      },
      { platform, stopAfterPath: BACKUP_MANIFEST_NAME },
    );
  } catch {
    return null;
  }
  if (manifestBytes === null) {
    return null;
  }
  return parseManifestBytes(manifestBytes);
}

export type ArchiveVerifyResult =
  | { ok: true; manifest: BackupManifestV1 }
  | { ok: false; error: { code: 'corrupt_archive' } };

export async function verifyBackupArchive(
  archivePath: string,
  platform: PathPlatform,
): Promise<ArchiveVerifyResult> {
  let manifestBytes: Buffer | null = null;
  const observedFiles = new Map<string, { size: number; sha256: string }>();
  const directories: string[] = [];
  try {
    await readTarGzArchive(
      archivePath,
      {
        onEntry(header) {
          if (header.path === BACKUP_MANIFEST_NAME) {
            if (header.type !== 'file') {
              throw new ArchiveError('invalid_archive', 'manifest must be a file');
            }
            const chunks: Buffer[] = [];
            let total = 0;
            return {
              write(chunk) {
                total += chunk.length;
                if (total > MAX_BACKUP_MANIFEST_BYTES) {
                  throw new ArchiveError('limit_exceeded', 'manifest too large');
                }
                chunks.push(Buffer.from(chunk));
              },
              end() {
                manifestBytes = Buffer.concat(chunks);
              },
            };
          }
          if (header.type === 'directory') {
            directories.push(header.path);
            return null;
          }
          const hash = createHash('sha256');
          let size = 0;
          return {
            write(chunk) {
              size += chunk.length;
              hash.update(chunk);
            },
            end() {
              observedFiles.set(header.path, { size, sha256: hash.digest('hex') });
            },
          };
        },
      },
      { platform },
    );
  } catch {
    return { ok: false, error: { code: 'corrupt_archive' } };
  }
  if (manifestBytes === null) {
    return { ok: false, error: { code: 'corrupt_archive' } };
  }
  const manifest = parseManifestBytes(manifestBytes);
  if (manifest === null) {
    return { ok: false, error: { code: 'corrupt_archive' } };
  }
  if (observedFiles.size !== manifest.files.length) {
    return { ok: false, error: { code: 'corrupt_archive' } };
  }
  for (const file of manifest.files) {
    const observed = observedFiles.get(file.path);
    if (observed === undefined || observed.size !== file.size || observed.sha256 !== file.sha256) {
      return { ok: false, error: { code: 'corrupt_archive' } };
    }
  }
  const worldPrefix = `${manifest.worldDirectory}/`;
  for (const directory of directories) {
    if (directory !== manifest.worldDirectory && !directory.startsWith(worldPrefix)) {
      return { ok: false, error: { code: 'corrupt_archive' } };
    }
  }
  return { ok: true, manifest };
}

export type ExtractResult =
  | { ok: true; manifest: BackupManifestV1 }
  | { ok: false; error: { code: 'corrupt_archive' | 'io' } };

export async function extractBackupArchive(
  archivePath: string,
  stagingDirectory: string,
  platform: PathPlatform,
): Promise<ExtractResult> {
  const manifest = await readBackupManifest(archivePath, platform);
  if (manifest === null) {
    return { ok: false, error: { code: 'corrupt_archive' } };
  }
  const stagingRoot = path.resolve(stagingDirectory);
  const manifestByPath = new Map(manifest.files.map((file) => [file.path, file]));
  const extractedFiles = new Set<string>();
  const worldPrefix = `${manifest.worldDirectory}/`;
  const openHandles = new Set<Awaited<ReturnType<typeof open>>>();
  let failure: ExtractResult | null = null;

  try {
    await readTarGzArchive(
      archivePath,
      {
        onEntry(header) {
          if (header.path === BACKUP_MANIFEST_NAME) {
            if (header.type !== 'file') {
              throw new ArchiveError('invalid_archive', 'manifest must be a file');
            }
            return null;
          }
          if (header.type === 'directory') {
            if (header.path !== manifest.worldDirectory && !header.path.startsWith(worldPrefix)) {
              throw new ArchiveError('unsafe_path', 'directory outside the world folder');
            }
            const target = resolveInside(stagingRoot, header.path);
            return {
              async end() {
                await mkdir(target, { recursive: true, mode: 0o700 });
              },
            };
          }
          const expected = manifestByPath.get(header.path);
          if (expected === undefined || extractedFiles.has(header.path)) {
            throw new ArchiveError('manifest_mismatch', 'file is not in the manifest');
          }
          const target = resolveInside(stagingRoot, header.path);
          const hash = createHash('sha256');
          let size = 0;
          let handle: Awaited<ReturnType<typeof open>> | null = null;
          return {
            async write(chunk) {
              let active = handle;
              if (active === null) {
                await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
                active = await open(target, 'wx', 0o600);
                handle = active;
                openHandles.add(active);
              }
              size += chunk.length;
              hash.update(chunk);
              await active.write(chunk);
            },
            async end() {
              let active = handle;
              if (active === null) {
                await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
                active = await open(target, 'wx', 0o600);
                handle = active;
                openHandles.add(active);
              }
              try {
                await active.sync();
              } finally {
                openHandles.delete(active);
                await active.close();
              }
              const digest = hash.digest('hex');
              if (size !== expected.size || digest !== expected.sha256) {
                throw new ArchiveError('manifest_mismatch', 'file does not match manifest');
              }
              extractedFiles.add(header.path);
            },
          };
        },
      },
      { platform },
    );
  } catch (error) {
    failure = {
      ok: false,
      error: { code: error instanceof ArchiveError ? 'corrupt_archive' : 'io' },
    };
  } finally {
    for (const openHandle of openHandles) {
      await openHandle.close().catch(() => undefined);
    }
    openHandles.clear();
  }

  if (failure !== null) {
    return failure;
  }
  if (extractedFiles.size !== manifest.files.length) {
    return { ok: false, error: { code: 'corrupt_archive' } };
  }
  for (const file of manifest.files) {
    if (!extractedFiles.has(file.path)) {
      return { ok: false, error: { code: 'corrupt_archive' } };
    }
  }
  return { ok: true, manifest };
}

function resolveInside(root: string, relativePath: string): string {
  const validation = validateArchivePath(relativePath);
  const candidate = path.resolve(root, ...validation.split('/'));
  if (!isPathInside(root, candidate) || candidate === root) {
    throw new ArchiveError('unsafe_path', 'entry escapes staging directory');
  }
  return candidate;
}

function noFollowFlag(): number {
  return typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
}

async function openSourceFileNoFollow(filePath: string): Promise<FileHandle> {
  try {
    // O_NOFOLLOW closes the race where a source path is swapped for a symlink.
    return await open(filePath, constants.O_RDONLY | noFollowFlag());
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code === 'ELOOP') {
      throw new ArchiveError('unsupported_entry', 'symbolic links cannot be backed up');
    }
    throw new ArchiveError('io', 'source file could not be opened');
  }
}

export async function hashFileSha256(filePath: string): Promise<string> {
  const handle = await openSourceFileNoFollow(filePath);
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      throw new ArchiveError('unsupported_entry', 'only regular files can be backed up');
    }
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    try {
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) {
          break;
        }
        hash.update(buffer.subarray(0, bytesRead));
      }
    } catch {
      throw new ArchiveError('io', 'source file could not be read');
    }
    return hash.digest('hex');
  } finally {
    await handle.close().catch(() => undefined);
  }
}

export interface CollectedBackupSource {
  entries: ArchiveSourceEntry[];
  files: BackupFileManifestEntry[];
}

export async function scanBackupSourceFile(
  absolutePath: string,
  archivePath: string,
  totals: { count: number; bytes: number },
): Promise<{ entry: ArchiveSourceEntry; manifest: BackupFileManifestEntry }> {
  let linkInfo;
  try {
    linkInfo = await lstat(absolutePath);
  } catch {
    throw new ArchiveError('io', 'source file could not be read');
  }
  if (linkInfo.isSymbolicLink()) {
    throw new ArchiveError('unsupported_entry', 'symbolic links cannot be backed up');
  }
  if (!linkInfo.isFile()) {
    throw new ArchiveError('unsupported_entry', 'only regular files can be backed up');
  }
  const handle = await openSourceFileNoFollow(absolutePath);
  try {
    let info;
    try {
      info = await handle.stat();
    } catch {
      throw new ArchiveError('io', 'source file could not be read');
    }
    if (!info.isFile()) {
      throw new ArchiveError('unsupported_entry', 'only regular files can be backed up');
    }
    totals.count += 1;
    if (totals.count > MAX_BACKUP_ENTRIES) {
      throw new ArchiveError('limit_exceeded', 'too many files');
    }
    if (info.size > MAX_BACKUP_FILE_BYTES) {
      throw new ArchiveError('limit_exceeded', 'file too large');
    }
    totals.bytes += info.size;
    if (totals.bytes > MAX_BACKUP_TOTAL_BYTES) {
      throw new ArchiveError('limit_exceeded', 'backup too large');
    }
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let readBytes = 0;
    try {
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) {
          break;
        }
        readBytes += bytesRead;
        if (readBytes > info.size) {
          throw new ArchiveError('io', 'source file changed while archiving');
        }
        hash.update(buffer.subarray(0, bytesRead));
      }
    } catch (error) {
      if (error instanceof ArchiveError) {
        throw error;
      }
      throw new ArchiveError('io', 'source file could not be read');
    }
    if (readBytes !== info.size) {
      throw new ArchiveError('io', 'source file changed while archiving');
    }
    const sha256 = hash.digest('hex');
    return {
      entry: {
        path: archivePath,
        type: 'file',
        sourcePath: absolutePath,
        size: info.size,
        mtimeMs: info.mtimeMs,
      },
      manifest: { path: archivePath, size: info.size, sha256 },
    };
  } finally {
    await handle.close().catch(() => undefined);
  }
}

export async function listDirectoryEntryNames(directory: string): Promise<string[]> {
  const names = await readdir(directory);
  names.sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  return names;
}
