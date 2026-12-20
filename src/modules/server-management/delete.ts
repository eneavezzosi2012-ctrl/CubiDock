import { lstat, readdir, realpath, rmdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ServerDeleteMode, ServerDeleteResult } from '../../shared/server-delete';
import type { PathPlatform } from '../../shared/settings';
import { hasSymlinkPathComponent } from '../file-management/path-safety';
import { checkDeletableDirectory } from './delete-path-safety';
import type { ServerRuntime } from './lifecycle';
import type { ServerStore } from './server-store';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface DeleteServerOptions {
  serverId: unknown;
  mode: unknown;
  confirmed: unknown;
  confirmName?: unknown;
  serverStore: ServerStore;
  runtime: Pick<ServerRuntime, 'beginServerDelete' | 'endServerDelete'>;
  platform: PathPlatform;
  homeDir?: string;
  protectedDirectories?: string[];
}

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String((error as { code?: unknown }).code) === code
  );
}

function samePath(left: string, right: string, platform: PathPlatform): boolean {
  if (platform === 'win32') {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

function isInside(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return candidate.startsWith(prefix);
}

async function removeTreeWithoutFollowingSymlinks(rootReal: string, current: string): Promise<void> {
  const entries = await readdir(current);
  for (const name of entries) {
    const target = path.join(current, name);
    if (!isInside(rootReal, target)) {
      throw new Error('Refusing to delete a path outside the server directory.');
    }
    const info = await lstat(target);
    if (info.isSymbolicLink()) {
      await unlink(target);
      continue;
    }
    if (info.isDirectory()) {
      await removeTreeWithoutFollowingSymlinks(rootReal, target);
      await rmdir(target);
      continue;
    }
    await unlink(target);
  }
}

export async function deleteServer(options: DeleteServerOptions): Promise<ServerDeleteResult> {
  const { serverId, mode, confirmed } = options;
  if (
    typeof serverId !== 'string' ||
    !UUID_PATTERN.test(serverId) ||
    (mode !== 'remove_only' && mode !== 'delete_files') ||
    confirmed !== true
  ) {
    return { ok: false, error: { code: 'validation' } };
  }
  const deleteMode: ServerDeleteMode = mode;

  let record;
  try {
    const servers = await options.serverStore.list();
    record = servers.find((server) => server.id === serverId);
  } catch {
    return { ok: false, error: { code: 'io' } };
  }
  if (record === undefined) {
    return { ok: false, error: { code: 'not_found' } };
  }

  if (deleteMode === 'delete_files' && options.confirmName !== record.name) {
    return { ok: false, error: { code: 'confirm_name_mismatch' } };
  }

  const gate = await options.runtime.beginServerDelete(record.id);
  if (!gate.ok) {
    return { ok: false, error: { code: gate.error.code } };
  }

  try {
    if (deleteMode === 'remove_only') {
      const removed = await options.serverStore.remove(record.id);
      if (!removed.ok) {
        return { ok: false, error: { code: removed.error.code === 'io' ? 'io' : 'not_found' } };
      }
      return { ok: true, mode: deleteMode, directoryDeleted: false, directoryMissing: false };
    }

    const pathCheck = checkDeletableDirectory(record.directory, {
      platform: options.platform,
      homeDir: options.homeDir ?? os.homedir(),
      protectedDirectories: options.protectedDirectories ?? [],
    });
    if (!pathCheck.ok) {
      return { ok: false, error: { code: pathCheck.error.code } };
    }

    let info;
    try {
      info = await lstat(record.directory);
    } catch (error) {
      if (isErrnoCode(error, 'ENOENT')) {
        const removed = await options.serverStore.remove(record.id);
        if (!removed.ok) {
          return { ok: false, error: { code: removed.error.code === 'io' ? 'io' : 'not_found' } };
        }
        return { ok: true, mode: deleteMode, directoryDeleted: false, directoryMissing: true };
      }
      return { ok: false, error: { code: 'io' } };
    }
    if (info.isSymbolicLink() || !info.isDirectory()) {
      return { ok: false, error: { code: 'unsafe_path' } };
    }
    let canonical: string;
    try {
      canonical = await realpath(record.directory);
    } catch {
      return { ok: false, error: { code: 'io' } };
    }
    if (options.platform === 'win32') {
      let hasSymlink: boolean;
      try {
        hasSymlink = await hasSymlinkPathComponent(pathCheck.normalized);
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
      if (hasSymlink) {
        // Refuse when any path component is a symlink/reparse point; allow 8.3 short-path expansion.
        return { ok: false, error: { code: 'unsafe_path' } };
      }
    } else if (!samePath(canonical, pathCheck.normalized, options.platform)) {
      // Refuse when any path component is a symlink that changes the real target.
      return { ok: false, error: { code: 'unsafe_path' } };
    }

    try {
      await removeTreeWithoutFollowingSymlinks(canonical, canonical);
      await rmdir(canonical);
    } catch {
      return { ok: false, error: { code: 'io' } };
    }

    const removed = await options.serverStore.remove(record.id);
    if (!removed.ok) {
      return { ok: false, error: { code: removed.error.code === 'io' ? 'io' : 'not_found' } };
    }
    return { ok: true, mode: deleteMode, directoryDeleted: true, directoryMissing: false };
  } finally {
    options.runtime.endServerDelete(record.id);
  }
}
