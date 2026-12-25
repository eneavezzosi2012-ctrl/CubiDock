import { mkdir, mkdtemp, lstat, readdir, rename, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  BACKUP_CONFIG_FILE_NAMES,
  BACKUP_MANIFEST_NAME,
  BACKUPS_DIRECTORY_NAME,
  BEDROCK_BACKUP_CONFIG_FILE_PATHS,
  isBackupConfigFileName,
  isBackupFileName,
  isBedrockBackupConfigFilePath,
  type BackupCreateResult,
  type BackupDeleteResult,
  type BackupFileManifestEntry,
  type BackupListItem,
  type BackupListResult,
  type BackupManifestV1,
  type BackupErrorCode,
  type BackupRestoreResult,
} from '../../shared/backups';
import type { ServerRecord } from '../../shared/server-registry';
import type { ServerStatus } from '../../shared/server-runtime';
import { parseServerProperties } from '../../shared/server-properties';
import {
  BEDROCK_DEFAULT_WORLD_NAME,
  validateBedrockWorldName,
} from '../../shared/bedrock';
import { parseBedrockProperties } from '../../shared/bedrock-properties';
import { validateWorldName } from '../../shared/servers';
import type { PathPlatform, ValidationIssue } from '../../shared/settings';
import { validateRelativePath } from '../file-management/path-safety';
import { openRegularFileNoFollow } from '../file-management/regular-file';
import {
  ArchiveError,
  extractBackupArchive,
  isReservedWorldDirectoryName,
  listDirectoryEntryNames,
  readBackupManifest,
  scanBackupSourceFile,
  verifyBackupArchive,
  writeTarGzArchive,
  type ArchiveSourceEntry,
} from './archive';

export interface BackupServiceOptions {
  platform: PathPlatform;
  now?: () => Date;
}

class BackupFailure extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode) {
    super(code);
    this.name = 'BackupFailure';
    this.code = code;
  }
}

function fail(code: BackupErrorCode): { ok: false; error: { code: BackupErrorCode } } {
  return { ok: false, error: { code } };
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

function mapError(error: unknown): BackupErrorCode {
  if (error instanceof BackupFailure) {
    return error.code;
  }
  if (error instanceof ArchiveError) {
    switch (error.code) {
      case 'unsupported_entry':
        return 'unsupported_file';
      case 'limit_exceeded':
        return 'limit_exceeded';
      case 'unsafe_path':
      case 'manifest_mismatch':
      case 'invalid_archive':
      case 'duplicate_entry':
        return 'corrupt_archive';
      default:
        return 'io';
    }
  }
  return 'io';
}

function statusAllowsBackup(status: ServerStatus): boolean {
  return status === 'stopped' || status === 'crashed';
}

async function ensureServerDirectory(serverDir: string): Promise<void> {
  let info;
  try {
    info = await lstat(serverDir);
  } catch {
    throw new BackupFailure('invalid_directory');
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new BackupFailure('invalid_directory');
  }
}

async function resolveBackupsDirectory(serverDir: string, create: boolean): Promise<string | null> {
  const backupsDir = path.join(serverDir, BACKUPS_DIRECTORY_NAME);
  let info;
  try {
    info = await lstat(backupsDir);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      if (!create) {
        return null;
      }
      try {
        await mkdir(backupsDir, { mode: 0o700 });
        info = await lstat(backupsDir);
      } catch {
        throw new BackupFailure('io');
      }
    } else {
      throw new BackupFailure('io');
    }
  }
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new BackupFailure('backups_directory_invalid');
  }
  return backupsDir;
}

async function readWorldDirectoryName(serverDir: string): Promise<string> {
  const propertiesPath = path.join(serverDir, 'server.properties');
  const opened = await openRegularFileNoFollow(propertiesPath);
  if (!opened.ok) {
    if (opened.reason === 'not_found') {
      return 'world';
    }
    if (opened.reason === 'symlink' || opened.reason === 'not_regular') {
      throw new BackupFailure('unsupported_file');
    }
    throw new BackupFailure('io');
  }
  const handle = opened.handle;
  let text: string;
  try {
    if (opened.stat.size > 1024 * 1024) {
      throw new BackupFailure('unsupported_file');
    }
    const buffer = await handle.readFile();
    if (buffer.length > 1024 * 1024) {
      throw new BackupFailure('unsupported_file');
    }
    text = buffer.toString('utf8');
  } catch (error) {
    if (error instanceof BackupFailure) {
      throw error;
    }
    throw new BackupFailure('io');
  } finally {
    await handle.close().catch(() => undefined);
  }
  const parsed = parseServerProperties(text);
  const rawWorld = parsed.rawValues['level-name'];
  if (rawWorld === undefined) {
    return 'world';
  }
  const issues: ValidationIssue[] = [];
  const validated = validateWorldName(rawWorld, 'level-name', issues);
  if (
    validated === null ||
    validated !== rawWorld ||
    isReservedWorldDirectoryName(validated) ||
    !validateRelativePath(validated, { allowRoot: false }).ok
  ) {
    throw new BackupFailure('invalid_world_name');
  }
  return validated;
}

async function readBedrockLevelName(serverDir: string): Promise<string> {
  const propertiesPath = path.join(serverDir, 'server.properties');
  const opened = await openRegularFileNoFollow(propertiesPath);
  if (!opened.ok) {
    if (opened.reason === 'not_found') {
      return BEDROCK_DEFAULT_WORLD_NAME;
    }
    if (opened.reason === 'symlink' || opened.reason === 'not_regular') {
      throw new BackupFailure('unsupported_file');
    }
    throw new BackupFailure('io');
  }
  const handle = opened.handle;
  let text: string;
  try {
    if (opened.stat.size > 1024 * 1024) {
      throw new BackupFailure('unsupported_file');
    }
    const buffer = await handle.readFile();
    if (buffer.length > 1024 * 1024) {
      throw new BackupFailure('unsupported_file');
    }
    text = buffer.toString('utf8');
  } catch (error) {
    if (error instanceof BackupFailure) {
      throw error;
    }
    throw new BackupFailure('io');
  } finally {
    await handle.close().catch(() => undefined);
  }
  const parsed = parseBedrockProperties(text);
  const rawWorld = parsed.rawValues['level-name'];
  if (rawWorld === undefined) {
    return BEDROCK_DEFAULT_WORLD_NAME;
  }
  const issues: ValidationIssue[] = [];
  const validated = validateBedrockWorldName(rawWorld, 'level-name', issues);
  if (
    validated === null ||
    validated !== rawWorld ||
    validated.includes('/') ||
    isReservedWorldDirectoryName(validated) ||
    !validateRelativePath(validated, { allowRoot: false }).ok
  ) {
    throw new BackupFailure('invalid_world_name');
  }
  return validated;
}

async function scanWorldDirectory(
  absoluteDir: string,
  relativeDir: string,
  entries: ArchiveSourceEntry[],
  manifestFiles: BackupFileManifestEntry[],
  totals: { count: number; bytes: number },
): Promise<void> {
  const names = await listDirectoryEntryNames(absoluteDir);
  for (const name of names) {
    const absoluteChild = path.join(absoluteDir, name);
    const relativeChild = `${relativeDir}/${name}`;
    let info;
    try {
      info = await lstat(absoluteChild);
    } catch {
      throw new BackupFailure('io');
    }
    if (info.isSymbolicLink()) {
      throw new BackupFailure('unsupported_file');
    }
    if (info.isDirectory()) {
      totals.count += 1;
      if (totals.count > 50_000) {
        throw new BackupFailure('limit_exceeded');
      }
      entries.push({
        path: relativeChild,
        type: 'directory',
        mtimeMs: info.mtimeMs,
      });
      await scanWorldDirectory(absoluteChild, relativeChild, entries, manifestFiles, totals);
    } else if (info.isFile()) {
      const scanned = await scanBackupSourceFile(absoluteChild, relativeChild, totals);
      entries.push(scanned.entry);
      manifestFiles.push(scanned.manifest);
    } else {
      throw new BackupFailure('unsupported_file');
    }
  }
}

async function collectBackupSources(
  serverDir: string,
  worldDirectory: string,
  options: { worldParent?: 'worlds'; configPaths: readonly string[] },
): Promise<{ entries: ArchiveSourceEntry[]; files: BackupFileManifestEntry[] }> {
  const entries: ArchiveSourceEntry[] = [];
  const manifestFiles: BackupFileManifestEntry[] = [];
  const totals = { count: 0, bytes: 0 };
  const worldRelativePath =
    options.worldParent === 'worlds'
      ? `${options.worldParent}/${worldDirectory}`
      : worldDirectory;

  for (const configName of options.configPaths) {
    const absolute = path.join(serverDir, configName);
    let info;
    try {
      info = await lstat(absolute);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        continue;
      }
      throw new BackupFailure('io');
    }
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new BackupFailure('unsupported_file');
    }
    const scanned = await scanBackupSourceFile(absolute, configName, totals);
    entries.push(scanned.entry);
    manifestFiles.push(scanned.manifest);
  }

  const worldAbsolute =
    options.worldParent === 'worlds'
      ? path.join(serverDir, options.worldParent, worldDirectory)
      : path.join(serverDir, worldDirectory);
  let worldInfo;
  try {
    worldInfo = await lstat(worldAbsolute);
  } catch (error) {
    if (errorCode(error) === 'ENOENT') {
      throw new BackupFailure('world_missing');
    }
    throw new BackupFailure('io');
  }
  if (worldInfo.isSymbolicLink()) {
    throw new BackupFailure('unsupported_file');
  }
  if (!worldInfo.isDirectory()) {
    throw new BackupFailure('world_missing');
  }
  totals.count += 1;
  if (totals.count > 50_000) {
    throw new BackupFailure('limit_exceeded');
  }
  entries.push({
    path: worldRelativePath,
    type: 'directory',
    mtimeMs: worldInfo.mtimeMs,
  });
  await scanWorldDirectory(worldAbsolute, worldRelativePath, entries, manifestFiles, totals);
  manifestFiles.sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  return { entries, files: manifestFiles };
}

function baseBackupName(date: Date): string {
  const iso = date.toISOString();
  const day = iso.slice(0, 10).replace(/-/g, '');
  const time = iso.slice(11, 19).replace(/:/g, '');
  return `backup-${day}-${time}`;
}

async function pickUniqueBackupName(backupsDir: string, date: Date): Promise<string> {
  const base = baseBackupName(date);
  for (let counter = 0; counter < 10_000; counter += 1) {
    const fileName = counter === 0 ? `${base}.tar.gz` : `${base}-${String(counter)}.tar.gz`;
    try {
      await lstat(path.join(backupsDir, fileName));
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return fileName;
      }
      throw new BackupFailure('io');
    }
  }
  throw new BackupFailure('io');
}

async function createBackupInternal(
  server: ServerRecord,
  options: BackupServiceOptions,
): Promise<{ fileName: string; manifest: BackupManifestV1; item: BackupListItem }> {
  await ensureServerDirectory(server.directory);
  const backupsDir = await resolveBackupsDirectory(server.directory, true);
  if (backupsDir === null) {
    throw new BackupFailure('io');
  }
  const isBedrock = server.edition === 'bedrock';
  const worldDirectory = isBedrock
    ? await readBedrockLevelName(server.directory)
    : await readWorldDirectoryName(server.directory);
  const worldParent = isBedrock ? ('worlds' as const) : undefined;
  const sources = await collectBackupSources(server.directory, worldDirectory, {
    ...(worldParent === undefined ? {} : { worldParent }),
    configPaths: isBedrock ? BEDROCK_BACKUP_CONFIG_FILE_PATHS : BACKUP_CONFIG_FILE_NAMES,
  });
  const now = (options.now ?? (() => new Date()))();
  const manifest: BackupManifestV1 = {
    formatVersion: 1,
    createdAt: now.toISOString(),
    serverId: server.id,
    serverName: server.name,
    worldDirectory,
    ...(worldParent === undefined ? {} : { worldParent }),
    files: sources.files,
  };
  const manifestBuffer = Buffer.from(JSON.stringify(manifest), 'utf8');
  const fileName = await pickUniqueBackupName(backupsDir, now);
  const finalPath = path.join(backupsDir, fileName);
  const entries: ArchiveSourceEntry[] = [
    {
      path: BACKUP_MANIFEST_NAME,
      type: 'file',
      buffer: manifestBuffer,
      size: manifestBuffer.length,
      mtimeMs: now.getTime(),
    },
    ...sources.entries,
  ];
  try {
    await writeTarGzArchive(finalPath, entries);
  } catch (error) {
    await unlink(finalPath).catch(() => undefined);
    throw new BackupFailure(mapError(error));
  }
  const verified = await verifyBackupArchive(finalPath, options.platform);
  if (!verified.ok) {
    await unlink(finalPath).catch(() => undefined);
    throw new BackupFailure('io');
  }
  let info;
  try {
    info = await stat(finalPath);
  } catch {
    await unlink(finalPath).catch(() => undefined);
    throw new BackupFailure('io');
  }
  const item: BackupListItem = {
    fileName,
    sizeBytes: info.size,
    createdAt: manifest.createdAt,
    readable: true,
    worldDirectory,
    ...(worldParent === undefined ? {} : { worldParent }),
  };
  return { fileName, manifest, item };
}

export async function listBackups(
  serverDir: string,
  options: BackupServiceOptions,
): Promise<BackupListResult> {
  try {
    await ensureServerDirectory(serverDir);
    const backupsDir = await resolveBackupsDirectory(serverDir, false);
    if (backupsDir === null) {
      return { ok: true, backups: [] };
    }
    let dirents;
    try {
      dirents = await readdir(backupsDir, { withFileTypes: true });
    } catch {
      return fail('io');
    }
    const items: BackupListItem[] = [];
    for (const dirent of dirents) {
      if (!dirent.isFile() || !isBackupFileName(dirent.name)) {
        continue;
      }
      const absolute = path.join(backupsDir, dirent.name);
      let info;
      try {
        info = await lstat(absolute);
      } catch {
        continue;
      }
      if (info.isSymbolicLink() || !info.isFile()) {
        continue;
      }
      const manifest = await readBackupManifest(absolute, options.platform);
      if (manifest !== null) {
        items.push({
          fileName: dirent.name,
          sizeBytes: info.size,
          createdAt: manifest.createdAt,
          readable: true,
          worldDirectory: manifest.worldDirectory,
          ...(manifest.worldParent === undefined ? {} : { worldParent: manifest.worldParent }),
        });
      } else {
        items.push({
          fileName: dirent.name,
          sizeBytes: info.size,
          createdAt: info.mtime.toISOString(),
          readable: false,
          worldDirectory: null,
        });
      }
    }
    items.sort((left, right) => {
      if (left.createdAt !== right.createdAt) {
        return left.createdAt < right.createdAt ? 1 : -1;
      }
      return left.fileName < right.fileName ? 1 : -1;
    });
    return { ok: true, backups: items };
  } catch (error) {
    return fail(mapError(error));
  }
}

export async function createBackup(
  options: { server: ServerRecord; status: ServerStatus } & BackupServiceOptions,
): Promise<BackupCreateResult> {
  if (!statusAllowsBackup(options.status)) {
    return fail('server_active');
  }
  try {
    const created = await createBackupInternal(options.server, options);
    return { ok: true, backup: created.item };
  } catch (error) {
    return fail(mapError(error));
  }
}

export async function deleteBackup(
  options: { serverDir: string; fileName: string; confirmed: boolean } & BackupServiceOptions,
): Promise<BackupDeleteResult> {
  if (options.confirmed !== true) {
    return fail('validation');
  }
  if (!isBackupFileName(options.fileName)) {
    return fail('validation');
  }
  try {
    await ensureServerDirectory(options.serverDir);
    const backupsDir = await resolveBackupsDirectory(options.serverDir, false);
    if (backupsDir === null) {
      return fail('not_found');
    }
    const target = path.join(backupsDir, options.fileName);
    let info;
    try {
      info = await lstat(target);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return fail('not_found');
      }
      return fail('io');
    }
    if (info.isSymbolicLink() || !info.isFile()) {
      return fail('validation');
    }
    try {
      await unlink(target);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return fail('not_found');
      }
      return fail('io');
    }
    return { ok: true };
  } catch (error) {
    return fail(mapError(error));
  }
}

interface RestoreTarget {
  name: string;
  kind: 'directory' | 'file';
}

function lstatOrNull(target: string): Promise<Awaited<ReturnType<typeof lstat>> | null> {
  return lstat(target).catch((error: unknown) => {
    if (errorCode(error) === 'ENOENT') {
      return null;
    }
    throw error;
  });
}

export async function restoreBackup(
  options: {
    server: ServerRecord;
    status: ServerStatus;
    fileName: string;
    confirmed: boolean;
  } & BackupServiceOptions,
): Promise<BackupRestoreResult> {
  if (!statusAllowsBackup(options.status)) {
    return fail('server_active');
  }
  if (options.confirmed !== true) {
    return fail('validation');
  }
  if (!isBackupFileName(options.fileName)) {
    return fail('validation');
  }
  const serverDir = options.server.directory;
  let stagingDir: string | null = null;
  try {
    await ensureServerDirectory(serverDir);
    const backupsDir = await resolveBackupsDirectory(serverDir, false);
    if (backupsDir === null) {
      return fail('not_found');
    }
    const archivePath = path.join(backupsDir, options.fileName);
    let archiveInfo;
    try {
      archiveInfo = await lstat(archivePath);
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return fail('not_found');
      }
      return fail('io');
    }
    if (archiveInfo.isSymbolicLink() || !archiveInfo.isFile()) {
      return fail('validation');
    }

    const verified = await verifyBackupArchive(archivePath, options.platform);
    if (!verified.ok) {
      return fail('corrupt_archive');
    }
    const archiveIsBedrock = verified.manifest.worldParent === 'worlds';
    if (archiveIsBedrock !== (options.server.edition === 'bedrock')) {
      return fail('corrupt_archive');
    }

    let safety;
    try {
      safety = await createBackupInternal(options.server, options);
    } catch (error) {
      return fail(
        error instanceof BackupFailure && error.code === 'safety_backup_failed'
          ? error.code
          : 'safety_backup_failed',
      );
    }

    try {
      stagingDir = await mkdtemp(path.join(serverDir, '.cubidock-restore-'));
    } catch {
      return fail('restore_failed');
    }
    const extracted = await extractBackupArchive(archivePath, stagingDir, options.platform);
    if (!extracted.ok) {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      return fail(extracted.error.code);
    }
    const manifest = extracted.manifest;

    const worldTargetPath =
      manifest.worldParent === 'worlds'
        ? `worlds/${manifest.worldDirectory}`
        : manifest.worldDirectory;
    const targets: RestoreTarget[] = [{ name: worldTargetPath, kind: 'directory' }];
    for (const file of manifest.files) {
      if (
        manifest.worldParent === 'worlds'
          ? isBedrockBackupConfigFilePath(file.path)
          : isBackupConfigFileName(file.path)
      ) {
        targets.push({ name: file.path, kind: 'file' });
      }
    }
    const expectedTopLevelNames = new Set(
      targets.map((target) => target.name.split('/')[0] as string),
    );
    let stagedNames: string[];
    try {
      stagedNames = await readdir(stagingDir);
    } catch {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      return fail('restore_failed');
    }
    if (
      stagedNames.length !== expectedTopLevelNames.size ||
      stagedNames.some((name) => !expectedTopLevelNames.has(name))
    ) {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      return fail('restore_failed');
    }
    for (const target of targets) {
      const info = await lstatOrNull(path.join(stagingDir, target.name));
      if (
        info === null ||
        info.isSymbolicLink() ||
        (target.kind === 'directory' ? !info.isDirectory() : !info.isFile())
      ) {
        await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
        return fail('restore_failed');
      }
    }
    const existingTargets = new Map<string, boolean>();
    for (const target of targets) {
      const parentSegments = target.name.split('/').slice(0, -1);
      let current = serverDir;
      let parentSafe = true;
      let parentMissing = false;
      for (const segment of parentSegments) {
        current = path.join(current, segment);
        const parentInfo = await lstatOrNull(current);
        if (parentInfo === null) {
          parentMissing = true;
          break;
        }
        if (parentInfo.isSymbolicLink() || !parentInfo.isDirectory()) {
          parentSafe = false;
          break;
        }
      }
      if (!parentSafe) {
        await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
        return fail('restore_failed');
      }
      if (parentMissing) {
        existingTargets.set(target.name, false);
        continue;
      }
      const info = await lstatOrNull(path.join(serverDir, target.name));
      if (info === null) {
        existingTargets.set(target.name, false);
        continue;
      }
      if (
        info.isSymbolicLink() ||
        (target.kind === 'directory' ? !info.isDirectory() : !info.isFile())
      ) {
        await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
        return fail('restore_failed');
      }
      existingTargets.set(target.name, true);
    }

    const rollbackDir = path.join(stagingDir, '.old-targets');
    let movedOld: Array<{ targetPath: string; rollbackPath: string }> = [];
    const installed: Array<{ targetPath: string; stagedPath: string }> = [];
    try {
      await mkdir(rollbackDir, { mode: 0o700 });
      for (const target of targets) {
        const targetPath = path.join(serverDir, target.name);
        const stagedPath = path.join(stagingDir, target.name);
        const parentSegments = target.name.split('/').slice(0, -1);
        let currentParent = serverDir;
        for (const segment of parentSegments) {
          currentParent = path.join(currentParent, segment);
          const existingParent = await lstatOrNull(currentParent);
          if (existingParent === null) {
            await mkdir(currentParent, { mode: 0o700 });
          } else if (existingParent.isSymbolicLink() || !existingParent.isDirectory()) {
            throw new Error('unsafe restore parent');
          }
        }
        if (existingTargets.get(target.name) === true) {
          const rollbackPath = path.join(rollbackDir, target.name);
          await mkdir(path.dirname(rollbackPath), { recursive: true, mode: 0o700 });
          await rename(targetPath, rollbackPath);
          movedOld.push({ targetPath, rollbackPath });
        }
        await rename(stagedPath, targetPath);
        installed.push({ targetPath, stagedPath });
      }
    } catch {
      for (const item of [...installed].reverse()) {
        try {
          await rename(item.targetPath, item.stagedPath);
        } catch {
          await rm(item.targetPath, { recursive: true, force: true }).catch(() => undefined);
        }
      }
      for (const item of [...movedOld].reverse()) {
        try {
          await rename(item.rollbackPath, item.targetPath);
        } catch {
          // Best-effort rollback; the safety backup still exists.
        }
      }
      movedOld = [];
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
      return fail('restore_failed');
    }
    await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);

    let archiveSize = archiveInfo.size;
    try {
      archiveSize = (await stat(archivePath)).size;
    } catch {
      // Keep the size observed before the restore.
    }
    return {
      ok: true,
      backup: {
        fileName: options.fileName,
        sizeBytes: archiveSize,
        createdAt: manifest.createdAt,
        readable: true,
        worldDirectory: manifest.worldDirectory,
        ...(manifest.worldParent === undefined ? {} : { worldParent: manifest.worldParent }),
      },
      safetyBackup: safety.item,
    };
  } catch (error) {
    if (stagingDir !== null) {
      await rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    }
    return fail(mapError(error));
  }
}
