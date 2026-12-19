import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_EDITABLE_FILE_BYTES,
  type FileManagerErrorCode,
} from '../../shared/file-manager';
import {
  parseServerProperties,
  updateServerProperties,
  validateServerPropertyFields,
  type ConfigErrorCode,
  type ServerPropertiesReadResult,
  type ServerPropertiesSaveResult,
} from '../../shared/server-properties';
import type { PathPlatform } from '../../shared/settings';
import { resolveSafePath } from './path-safety';

export interface ServerPropertiesServiceOptions {
  platform: PathPlatform;
}

const PROPERTIES_FILE_NAME = 'server.properties';

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String((error as { code?: unknown }).code) === code
  );
}

function mapPathError(code: FileManagerErrorCode): ConfigErrorCode {
  if (code === 'not_found') {
    return 'missing';
  }
  if (code === 'symlink' || code === 'not_file' || code === 'too_large') {
    return code;
  }
  return 'io';
}

async function readPropertiesText(
  root: string,
  options: ServerPropertiesServiceOptions,
): Promise<{ ok: true; text: string } | { ok: false; error: { code: ConfigErrorCode } }> {
  const resolved = await resolveSafePath(root, PROPERTIES_FILE_NAME, {
    allowRoot: false,
    platform: options.platform,
  });
  if (!resolved.ok) {
    return { ok: false, error: { code: mapPathError(resolved.error.code) } };
  }
  if (resolved.stat === null) {
    return { ok: false, error: { code: 'missing' } };
  }
  if (!resolved.stat.isFile()) {
    return { ok: false, error: { code: 'not_file' } };
  }
  if (resolved.stat.size > MAX_EDITABLE_FILE_BYTES) {
    return { ok: false, error: { code: 'too_large' } };
  }
  let handle;
  try {
    const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
    handle = await open(resolved.absolute, constants.O_RDONLY | noFollow);
  } catch (error) {
    if (isErrnoCode(error, 'ELOOP')) {
      return { ok: false, error: { code: 'symlink' } };
    }
    if (isErrnoCode(error, 'ENOENT')) {
      return { ok: false, error: { code: 'missing' } };
    }
    return { ok: false, error: { code: 'io' } };
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      return { ok: false, error: { code: 'not_file' } };
    }
    if (info.size > MAX_EDITABLE_FILE_BYTES) {
      return { ok: false, error: { code: 'too_large' } };
    }
    const buffer = await handle.readFile();
    if (buffer.length > MAX_EDITABLE_FILE_BYTES) {
      return { ok: false, error: { code: 'too_large' } };
    }
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      return { ok: false, error: { code: 'invalid_encoding' } };
    }
    if (text.includes('\u0000')) {
      return { ok: false, error: { code: 'invalid_encoding' } };
    }
    return { ok: true, text };
  } catch {
    return { ok: false, error: { code: 'io' } };
  } finally {
    await handle.close().catch(() => undefined);
  }
}

export async function readServerProperties(
  root: string,
  options: ServerPropertiesServiceOptions,
): Promise<ServerPropertiesReadResult> {
  const read = await readPropertiesText(root, options);
  if (!read.ok) {
    return read;
  }
  const parsed = parseServerProperties(read.text);
  return {
    ok: true,
    fields: parsed.fields,
    issues: parsed.issues,
    hasStructuralErrors: parsed.hasStructuralErrors,
    hasInvalidValues: parsed.hasInvalidValues,
  };
}

export async function saveServerProperties(
  root: string,
  fieldsInput: unknown,
  options: ServerPropertiesServiceOptions,
): Promise<ServerPropertiesSaveResult> {
  const validated = validateServerPropertyFields(fieldsInput);
  if (!validated.ok) {
    return { ok: false, error: { code: 'invalid_fields' } };
  }
  const read = await readPropertiesText(root, options);
  if (!read.ok) {
    return read;
  }
  const updated = updateServerProperties(read.text, validated.fields);
  if (!updated.ok) {
    return { ok: false, error: { code: updated.error.code } };
  }
  const resolved = await resolveSafePath(root, PROPERTIES_FILE_NAME, {
    allowRoot: false,
    platform: options.platform,
  });
  if (!resolved.ok) {
    return { ok: false, error: { code: mapPathError(resolved.error.code) } };
  }
  if (resolved.stat === null) {
    return { ok: false, error: { code: 'missing' } };
  }
  const tempPath = path.join(
    path.dirname(resolved.absolute),
    `.${PROPERTIES_FILE_NAME}.tmp-${String(process.pid)}-${randomBytes(4).toString('hex')}`,
  );
  let handle;
  try {
    const current = await lstat(resolved.absolute);
    if (current.isSymbolicLink()) {
      return { ok: false, error: { code: 'symlink' } };
    }
    if (!current.isFile()) {
      return { ok: false, error: { code: 'not_file' } };
    }
    handle = await open(tempPath, 'wx', 0o600);
    await handle.writeFile(updated.content, 'utf8');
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
      return { ok: false, error: { code: 'symlink' } };
    }
    return { ok: false, error: { code: 'io' } };
  }
}
