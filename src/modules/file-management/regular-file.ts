import { constants, type Stats } from 'node:fs';
import { lstat, open, type FileHandle } from 'node:fs/promises';

export type RegularFileFailureReason =
  | 'not_found'
  | 'symlink'
  | 'not_regular'
  | 'changed'
  | 'io';

export type OpenRegularFileResult =
  | { ok: true; handle: FileHandle; stat: Stats }
  | { ok: false; reason: RegularFileFailureReason };

type LstatResult =
  | { ok: true; stat: Stats }
  | { ok: false; reason: RegularFileFailureReason };

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String((error as { code?: unknown }).code) === code
  );
}

function noFollowFlag(): number {
  return typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
}

function hasReliableFileIdentity(stats: Stats): boolean {
  return (
    Number.isFinite(stats.dev) &&
    Number.isFinite(stats.ino) &&
    (stats.dev !== 0 || stats.ino !== 0)
  );
}

export function sameFileIdentity(left: Stats, right: Stats): boolean {
  const leftHasIdentity = hasReliableFileIdentity(left);
  const rightHasIdentity = hasReliableFileIdentity(right);
  if (!leftHasIdentity && !rightHasIdentity) {
    return true;
  }
  return (
    leftHasIdentity &&
    rightHasIdentity &&
    left.dev === right.dev &&
    left.ino === right.ino
  );
}

async function lstatRegularFile(filePath: string): Promise<LstatResult> {
  try {
    const info = await lstat(filePath);
    if (info.isSymbolicLink()) {
      return { ok: false, reason: 'symlink' };
    }
    if (!info.isFile()) {
      return { ok: false, reason: 'not_regular' };
    }
    return { ok: true, stat: info };
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT')) {
      return { ok: false, reason: 'not_found' };
    }
    if (isErrnoCode(error, 'ELOOP')) {
      return { ok: false, reason: 'symlink' };
    }
    return { ok: false, reason: 'io' };
  }
}

/**
 * Opens a regular file without following a final symlink or reparse point.
 *
 * O_NOFOLLOW is a no-op on Windows, so the path is checked with lstat before
 * and after open, and fstat must identify the same regular file when the
 * platform exposes reliable dev/ino identity values.
 */
export async function openRegularFileNoFollow(
  filePath: string,
): Promise<OpenRegularFileResult> {
  const before = await lstatRegularFile(filePath);
  if (!before.ok) {
    return before;
  }
  let handle: FileHandle;
  try {
    handle = await open(filePath, constants.O_RDONLY | noFollowFlag());
  } catch (error) {
    if (isErrnoCode(error, 'ELOOP')) {
      return { ok: false, reason: 'symlink' };
    }
    if (isErrnoCode(error, 'ENOENT')) {
      return { ok: false, reason: 'not_found' };
    }
    if (isErrnoCode(error, 'EISDIR')) {
      return { ok: false, reason: 'not_regular' };
    }
    return { ok: false, reason: 'io' };
  }
  try {
    const after = await handle.stat();
    if (after.isSymbolicLink() || !after.isFile()) {
      await handle.close().catch(() => undefined);
      return { ok: false, reason: 'not_regular' };
    }
    if (!sameFileIdentity(before.stat, after)) {
      await handle.close().catch(() => undefined);
      return { ok: false, reason: 'changed' };
    }
    const pathAfter = await lstatRegularFile(filePath);
    if (!pathAfter.ok) {
      await handle.close().catch(() => undefined);
      return pathAfter;
    }
    if (!sameFileIdentity(pathAfter.stat, after)) {
      await handle.close().catch(() => undefined);
      return { ok: false, reason: 'changed' };
    }
    return { ok: true, handle, stat: after };
  } catch {
    await handle.close().catch(() => undefined);
    return { ok: false, reason: 'io' };
  }
}
