export const EDITABLE_EXTENSIONS = [
  '.txt',
  '.properties',
  '.json',
  '.yml',
  '.yaml',
  '.conf',
  '.cfg',
  '.log',
  '.mcfunction',
  '.md',
] as const;

export const MAX_EDITABLE_FILE_BYTES = 256 * 1024;
export const MAX_LIST_ENTRIES = 2000;
export const MAX_RELATIVE_PATH_LENGTH = 1024;

export const PROTECTED_FILE_NAMES = [
  'server.jar',
  'eula.txt',
  'server.properties',
  'bedrock_server.exe',
] as const;
export const PROTECTED_DIRECTORY_NAMES = ['backups'] as const;

export type FileManagerErrorCode =
  | 'forbidden'
  | 'validation'
  | 'invalid_path'
  | 'outside_directory'
  | 'symlink'
  | 'not_found'
  | 'not_file'
  | 'not_directory'
  | 'not_editable'
  | 'protected_file'
  | 'protected_directory'
  | 'too_large'
  | 'not_empty'
  | 'busy'
  | 'io';

export type FileEntryKind = 'file' | 'directory' | 'symlink' | 'other';

export interface FileEntry {
  name: string;
  kind: FileEntryKind;
  size: number | null;
  editable: boolean;
  protected: boolean;
}

export type FileListResult =
  | { ok: true; path: string; entries: FileEntry[]; truncated: boolean }
  | { ok: false; error: { code: FileManagerErrorCode } };

export type FileReadResult =
  | { ok: true; path: string; content: string; size: number }
  | { ok: false; error: { code: FileManagerErrorCode } };

export type FileSaveResult = { ok: true } | { ok: false; error: { code: FileManagerErrorCode } };

export type FileDeleteResult = { ok: true } | { ok: false; error: { code: FileManagerErrorCode } };

export function isProtectedFileName(name: string): boolean {
  const lower = name.toLowerCase();
  return (PROTECTED_FILE_NAMES as readonly string[]).includes(lower);
}

export function hasEditableExtension(name: string): boolean {
  const lower = name.toLowerCase();
  return EDITABLE_EXTENSIONS.some((extension) => lower.endsWith(extension) && lower.length > extension.length);
}

export function isEditableFileName(name: string): boolean {
  return !isProtectedFileName(name) && hasEditableExtension(name);
}

export function isProtectedDirectoryName(name: string): boolean {
  return (PROTECTED_DIRECTORY_NAMES as readonly string[]).some(
    (entry) => entry === name.toLowerCase(),
  );
}

export function isBackupsFolderPath(relativePath: string): boolean {
  const first = relativePath.split('/')[0] ?? '';
  return isProtectedDirectoryName(first);
}
