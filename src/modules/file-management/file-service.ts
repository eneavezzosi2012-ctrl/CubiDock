import { randomBytes } from 'node:crypto';
import { lstat, open, readdir, rename, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_EDITABLE_FILE_BYTES,
  MAX_LIST_ENTRIES,
  hasEditableExtension,
  isBackupsFolderPath,
  isEditableFileName,
  isProtectedDirectoryName,
  isProtectedFileName,
  type FileDeleteResult,
  type FileEntry,
  type FileEntryKind,
  type FileListResult,
  type FileManagerErrorCode,
  type FileReadResult,
  type FileSaveResult,
} from '../../shared/file-manager';
import type { PathPlatform } from '../../shared/settings';
import { resolveSafePath } from './path-safety';
import { openRegularFileNoFollow } from './regular-file';

export interface FileServiceOptions {
  platform: PathPlatform;
}

function fail<T extends { ok: false; error: { code: FileManagerErrorCode } }>(
  code: FileManagerErrorCode,
): T {
  return { ok: false, error: { code } } as T;
}

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String((error as { code?: unknown }).code) === code
  );
}

function entryKind(dirent: {
  isSymbolicLink(): boolean;
  isDirectory(): boolean;
  isFile(): boolean;
}): FileEntryKind {
  if (dirent.isSymbolicLink()) {
    return 'symlink';
  }
  if (dirent.isDirectory()) {
    return 'directory';
  }
  if (dirent.isFile()) {
    return 'file';
  }
  return 'other';
}

const KIND_ORDER: Record<FileEntryKind, number> = {
  directory: 0,
  file: 1,
  symlink: 2,
  other: 3,
};

export async function listDirectory(
  root: string,
  relativeInput: unknown,
  options: FileServiceOptions,
): Promise<FileListResult> {
  const resolved = await resolveSafePath(root, relativeInput, {
    allowRoot: true,
    platform: options.platform,
  });
  if (!resolved.ok) {
    return fail(resolved.error.code);
  }
  if (resolved.relative !== '' && isBackupsFolderPath(resolved.relative)) {
    return fail('protected_directory');
  }
  if (resolved.stat === null) {
    return fail('not_found');
  }
  if (!resolved.stat.isDirectory()) {
    return fail('not_directory');
  }
  let dirents;
  try {
    dirents = await readdir(resolved.absolute, { withFileTypes: true });
  } catch {
    return fail('io');
  }
  const mapped: FileEntry[] = [];
  let truncated = false;
  for (const dirent of dirents) {
    const kind = entryKind(dirent);
    let size: number | null = null;
    if (kind === 'file') {
      try {
        const info = await lstat(path.join(resolved.absolute, dirent.name));
        size = info.size;
      } catch {
        size = null;
      }
    }
    mapped.push({
      name: dirent.name,
      kind,
      size,
      editable: kind === 'file' && isEditableFileName(dirent.name),
      protected:
        isProtectedFileName(dirent.name) ||
        (resolved.relative === '' && isProtectedDirectoryName(dirent.name)),
    });
  }
  mapped.sort((left, right) => {
    const byKind = KIND_ORDER[left.kind] - KIND_ORDER[right.kind];
    if (byKind !== 0) {
      return byKind;
    }
    return left.name.toLowerCase().localeCompare(right.name.toLowerCase());
  });
  if (mapped.length > MAX_LIST_ENTRIES) {
    truncated = true;
    mapped.length = MAX_LIST_ENTRIES;
  }
  return { ok: true, path: resolved.relative, entries: mapped, truncated };
}

function checkReadableFile(
  absolute: string,
  stat: { isFile(): boolean; size: number },
): FileManagerErrorCode | null {
  if (!stat.isFile()) {
    return 'not_file';
  }
  const name = path.basename(absolute);
  if (isProtectedFileName(name)) {
    return 'protected_file';
  }
  if (!hasEditableExtension(name)) {
    return 'not_editable';
  }
  if (stat.size > MAX_EDITABLE_FILE_BYTES) {
    return 'too_large';
  }
  return null;
}

export async function readTextFile(
  root: string,
  relativeInput: unknown,
  options: FileServiceOptions,
): Promise<FileReadResult> {
  const resolved = await resolveSafePath(root, relativeInput, {
    allowRoot: false,
    platform: options.platform,
  });
  if (!resolved.ok) {
    return fail(resolved.error.code);
  }
  if (isBackupsFolderPath(resolved.relative)) {
    return fail('protected_directory');
  }
  if (resolved.stat === null) {
    return fail('not_found');
  }
  const precheck = checkReadableFile(resolved.absolute, resolved.stat);
  if (precheck !== null) {
    return fail(precheck);
  }
  const opened = await openRegularFileNoFollow(resolved.absolute);
  if (!opened.ok) {
    if (opened.reason === 'symlink') {
      return fail('symlink');
    }
    if (opened.reason === 'not_regular') {
      return fail('not_file');
    }
    if (opened.reason === 'not_found') {
      return fail('not_found');
    }
    return fail('io');
  }
  const handle = opened.handle;
  try {
    const info = opened.stat;
    const postcheck = checkReadableFile(resolved.absolute, info);
    if (postcheck !== null) {
      return fail(postcheck);
    }
    const buffer = await handle.readFile();
    if (buffer.length > MAX_EDITABLE_FILE_BYTES) {
      return fail('too_large');
    }
    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      return fail('not_editable');
    }
    if (content.includes('\u0000')) {
      return fail('not_editable');
    }
    return { ok: true, path: resolved.relative, content, size: buffer.length };
  } catch {
    return fail('io');
  } finally {
    await handle.close().catch(() => undefined);
  }
}

export async function saveTextFile(
  root: string,
  relativeInput: unknown,
  contentInput: unknown,
  options: FileServiceOptions,
): Promise<FileSaveResult> {
  if (typeof contentInput !== 'string') {
    return fail('validation');
  }
  const content = contentInput;
  if (Buffer.byteLength(content, 'utf8') > MAX_EDITABLE_FILE_BYTES) {
    return fail('too_large');
  }
  if (content.includes('\u0000')) {
    return fail('validation');
  }
  const resolved = await resolveSafePath(root, relativeInput, {
    allowRoot: false,
    platform: options.platform,
  });
  if (!resolved.ok) {
    return fail(resolved.error.code);
  }
  if (isBackupsFolderPath(resolved.relative)) {
    return fail('protected_directory');
  }
  if (resolved.stat === null) {
    return fail('not_found');
  }
  const precheck = checkReadableFile(resolved.absolute, resolved.stat);
  if (precheck !== null) {
    return fail(precheck);
  }
  const directory = path.dirname(resolved.absolute);
  const tempPath = path.join(
    directory,
    `.${path.basename(resolved.absolute)}.tmp-${String(process.pid)}-${randomBytes(4).toString('hex')}`,
  );
  let handle;
  try {
    // Re-check the target is still a regular file right before writing.
    const current = await lstat(resolved.absolute);
    if (current.isSymbolicLink()) {
      return fail('symlink');
    }
    if (!current.isFile()) {
      return fail('not_file');
    }
    handle = await open(tempPath, 'wx', 0o600);
    if (process.platform !== 'win32') {
      // Keep the existing file permissions across the atomic rename.
      await handle.chmod(current.mode & 0o777);
    }
    await handle.writeFile(content, 'utf8');
    await handle.sync();
    await handle.close();
    handle = undefined;
    await rename(tempPath, resolved.absolute);
    return { ok: true };
  } catch (error) {
    if (handle !== undefined) {
      await handle.close().catch(() => undefined);
    }
    await unlink(tempPath).catch(() => undefined);
    if (isErrnoCode(error, 'ELOOP')) {
      return fail('symlink');
    }
    return fail('io');
  }
}

export async function deleteEntry(
  root: string,
  relativeInput: unknown,
  confirmed: unknown,
  options: FileServiceOptions,
): Promise<FileDeleteResult> {
  if (confirmed !== true) {
    return fail('validation');
  }
  const resolved = await resolveSafePath(root, relativeInput, {
    allowRoot: false,
    platform: options.platform,
  });
  if (!resolved.ok) {
    return fail(resolved.error.code);
  }
  if (isBackupsFolderPath(resolved.relative)) {
    return fail('protected_directory');
  }
  if (resolved.stat === null) {
    return fail('not_found');
  }
  const name = path.basename(resolved.absolute);
  if (isProtectedFileName(name)) {
    return fail('protected_file');
  }
  try {
    if (resolved.stat.isFile()) {
      await unlink(resolved.absolute);
      return { ok: true };
    }
    if (resolved.stat.isDirectory()) {
      const entries = await readdir(resolved.absolute);
      if (entries.length > 0) {
        return fail('not_empty');
      }
      await rmdir(resolved.absolute);
      return { ok: true };
    }
    return fail('not_file');
  } catch (error) {
    if (isErrnoCode(error, 'ENOTEMPTY') || isErrnoCode(error, 'EEXIST')) {
      return fail('not_empty');
    }
    if (isErrnoCode(error, 'ENOENT')) {
      return fail('not_found');
    }
    return fail('io');
  }
}
