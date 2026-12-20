import type { Stats } from 'node:fs';
import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_RELATIVE_PATH_LENGTH,
  type FileManagerErrorCode,
} from '../../shared/file-manager';
import type { PathPlatform } from '../../shared/settings';

const WINDOWS_DEVICE_PATTERN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export type RelativePathValidation =
  | { ok: true; relative: string; segments: string[] }
  | { ok: false; error: { code: FileManagerErrorCode } };

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function isWindowsDeviceName(segment: string): boolean {
  return WINDOWS_DEVICE_PATTERN.test(segment.trim());
}

export function validateRelativePath(
  value: unknown,
  options: { allowRoot?: boolean } = {},
): RelativePathValidation {
  const fail: RelativePathValidation = { ok: false, error: { code: 'invalid_path' } };
  if (typeof value !== 'string' || value.length > MAX_RELATIVE_PATH_LENGTH) {
    return fail;
  }
  if (hasControlCharacter(value)) {
    return fail;
  }
  if (value === '') {
    if (options.allowRoot === true) {
      return { ok: true, relative: '', segments: [] };
    }
    return fail;
  }
  // Absolute paths, drive paths, UNC paths and backslashes are never accepted.
  if (value.startsWith('/') || value.startsWith('\\') || /^[A-Za-z]:/.test(value) || value.includes('\\')) {
    return fail;
  }
  if (value.includes(':')) {
    return fail;
  }
  const rawSegments = value.split('/');
  const segments: string[] = [];
  for (const segment of rawSegments) {
    if (segment.length === 0 || segment === '.' || segment === '..' || segment.length > 255) {
      return fail;
    }
    if (segment.endsWith('.') || segment.endsWith(' ')) {
      return fail;
    }
    if (isWindowsDeviceName(segment)) {
      return fail;
    }
    segments.push(segment);
  }
  return { ok: true, relative: segments.join('/'), segments };
}

export type SafePathResult =
  | {
      ok: true;
      absolute: string;
      rootReal: string;
      relative: string;
      stat: Stats | null;
    }
  | { ok: false; error: { code: FileManagerErrorCode } };

function samePath(left: string, right: string, platform: PathPlatform): boolean {
  if (platform === 'win32') {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

export function isPathInside(root: string, candidate: string): boolean {
  if (candidate === root) {
    return true;
  }
  const prefix = root.endsWith(path.sep) ? root : `${root}${path.sep}`;
  return candidate.startsWith(prefix);
}

/**
 * Checks every path component without following links. Windows realpath()
 * expands 8.3 short names (for example RUNNER~1) as well as symlinks, so a
 * plain string comparison would reject valid short-path directories.
 */
export async function hasSymlinkPathComponent(target: string): Promise<boolean> {
  const resolved = path.resolve(target);
  const root = path.parse(resolved).root;
  if (resolved === root) {
    return false;
  }
  const segments = resolved
    .slice(root.length)
    .split(path.sep)
    .filter((segment) => segment.length > 0);
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    const info = await lstat(current);
    if (info.isSymbolicLink()) {
      return true;
    }
  }
  return false;
}

export interface ResolveSafePathOptions {
  allowRoot?: boolean;
  platform: PathPlatform;
}

export async function resolveSafePath(
  root: string,
  relativeInput: unknown,
  options: ResolveSafePathOptions,
): Promise<SafePathResult> {
  const validation = validateRelativePath(relativeInput, { allowRoot: options.allowRoot });
  if (!validation.ok) {
    return { ok: false, error: { code: 'invalid_path' } };
  }
  let rootStat: Stats;
  try {
    rootStat = await lstat(root);
  } catch {
    return { ok: false, error: { code: 'not_found' } };
  }
  if (rootStat.isSymbolicLink()) {
    return { ok: false, error: { code: 'symlink' } };
  }
  if (!rootStat.isDirectory()) {
    return { ok: false, error: { code: 'not_directory' } };
  }
  let rootReal: string;
  try {
    rootReal = await realpath(root);
  } catch {
    return { ok: false, error: { code: 'io' } };
  }
  if (options.platform === 'win32') {
    let hasSymlink: boolean;
    try {
      hasSymlink = await hasSymlinkPathComponent(root);
    } catch {
      return { ok: false, error: { code: 'io' } };
    }
    if (hasSymlink) {
      // A symlink in an ancestor path must not redirect access outside the registered directory.
      return { ok: false, error: { code: 'symlink' } };
    }
  } else if (!samePath(rootReal, path.resolve(root), options.platform)) {
    // A symlink in an ancestor path must not redirect access outside the registered directory.
    return { ok: false, error: { code: 'symlink' } };
  }

  let current = rootReal;
  let finalStat: Stats | null = rootStat;
  for (let index = 0; index < validation.segments.length; index += 1) {
    const segment = validation.segments[index] as string;
    const next = path.join(current, segment);
    if (!isPathInside(rootReal, next)) {
      return { ok: false, error: { code: 'outside_directory' } };
    }
    let stat: Stats;
    try {
      stat = await lstat(next);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'ENOENT') {
        return {
          ok: true,
          absolute: next,
          rootReal,
          relative: validation.relative,
          stat: null,
        };
      }
      return { ok: false, error: { code: 'io' } };
    }
    if (stat.isSymbolicLink()) {
      return { ok: false, error: { code: 'symlink' } };
    }
    const isLast = index === validation.segments.length - 1;
    if (!isLast && !stat.isDirectory()) {
      return { ok: false, error: { code: 'not_directory' } };
    }
    current = next;
    finalStat = stat;
  }

  if (!isPathInside(rootReal, current)) {
    return { ok: false, error: { code: 'outside_directory' } };
  }
  if (finalStat !== null) {
    let realCurrent: string;
    try {
      realCurrent = await realpath(current);
    } catch {
      return { ok: false, error: { code: 'io' } };
    }
    if (!samePath(realCurrent, current, options.platform) || !isPathInside(rootReal, realCurrent)) {
      return { ok: false, error: { code: 'symlink' } };
    }
  }

  return {
    ok: true,
    absolute: current,
    rootReal,
    relative: validation.relative,
    stat: finalStat,
  };
}
