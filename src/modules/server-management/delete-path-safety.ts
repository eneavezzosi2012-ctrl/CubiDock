import path from 'node:path';
import type {
  DeletePathCheckOptions,
  DeletePathCheckResult,
} from '../../shared/server-delete';
import { isAbsolutePathForPlatform, type PathPlatform } from '../../shared/settings';

const POSIX_SYSTEM_DIRECTORIES = [
  '/bin',
  '/boot',
  '/dev',
  '/etc',
  '/lib',
  '/lib32',
  '/lib64',
  '/proc',
  '/root',
  '/run',
  '/sbin',
  '/sys',
  '/usr',
  '/var',
];

function pathModule(platform: PathPlatform): typeof path.posix | typeof path.win32 {
  return platform === 'win32' ? path.win32 : path.posix;
}

function compareKey(value: string, platform: PathPlatform): string {
  return platform === 'win32' ? value.toLowerCase() : value;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function checkDeletableDirectory(
  directory: unknown,
  options: DeletePathCheckOptions,
): DeletePathCheckResult {
  const fail: DeletePathCheckResult = { ok: false, error: { code: 'unsafe_path' } };
  if (typeof directory !== 'string' || directory.length === 0 || directory.length > 1024) {
    return fail;
  }
  if (hasControlCharacter(directory)) {
    return fail;
  }
  const platform = options.platform;
  if (!isAbsolutePathForPlatform(directory, platform)) {
    return fail;
  }
  const impl = pathModule(platform);
  if (platform === 'win32' && /^\\\\/.test(directory)) {
    // UNC paths are never valid server directories for disk deletion.
    return fail;
  }
  const normalized = impl.resolve(directory);
  const root = impl.parse(normalized).root;
  const key = (value: string): string => compareKey(value, platform);
  if (key(normalized) === key(root)) {
    return fail;
  }
  const parent = impl.dirname(normalized);
  if (key(parent) === key(root)) {
    // Never delete a direct child of the filesystem root.
    return fail;
  }
  const home = impl.resolve(options.homeDir);
  if (key(normalized) === key(home) || key(home).startsWith(key(normalized) + impl.sep)) {
    // Never delete the home directory or one of its ancestors.
    return fail;
  }

  for (const protectedDir of options.protectedDirectories ?? []) {
    if (typeof protectedDir !== 'string' || !isAbsolutePathForPlatform(protectedDir, platform)) {
      continue;
    }
    const resolvedProtected = impl.resolve(protectedDir);
    if (
      key(normalized) === key(resolvedProtected) ||
      key(resolvedProtected).startsWith(key(normalized) + impl.sep)
    ) {
      // Never delete a protected directory (default server/download/userData) or its ancestor.
      return fail;
    }
  }

  const systemDirectories =
    options.systemDirectories ??
    (platform === 'win32'
      ? [
          `${root}Windows`,
          `${root}Program Files`,
          `${root}Program Files (x86)`,
          `${root}ProgramData`,
        ]
      : POSIX_SYSTEM_DIRECTORIES);
  for (const systemDir of systemDirectories) {
    const resolvedSystem = impl.resolve(systemDir);
    if (
      key(normalized) === key(resolvedSystem) ||
      key(normalized).startsWith(key(resolvedSystem) + impl.sep)
    ) {
      return fail;
    }
  }

  return { ok: true, normalized };
}
