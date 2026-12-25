import { randomBytes } from 'node:crypto';
import { lstat, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  MAX_EDITABLE_FILE_BYTES,
  type FileManagerErrorCode,
} from '../../shared/file-manager';
import {
  parseBedrockProperties,
  updateBedrockProperties,
  validateBedrockPropertyFields,
  type BedrockConfigErrorCode,
  type BedrockPropertiesReadResult,
  type BedrockPropertiesSaveResult,
} from '../../shared/bedrock-properties';
import type { PathPlatform } from '../../shared/settings';
import { resolveSafePath } from '../file-management/path-safety';
import { openRegularFileNoFollow } from '../file-management/regular-file';

export const BEDROCK_PROPERTIES_FILE_NAME = 'server.properties';

export interface BedrockPropertiesServiceOptions {
  platform: PathPlatform;
}

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String((error as { code?: unknown }).code) === code
  );
}

function mapPathError(code: FileManagerErrorCode): BedrockConfigErrorCode {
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
  options: BedrockPropertiesServiceOptions,
): Promise<{ ok: true; text: string } | { ok: false; error: { code: BedrockConfigErrorCode } }> {
  const resolved = await resolveSafePath(root, BEDROCK_PROPERTIES_FILE_NAME, {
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
  const opened = await openRegularFileNoFollow(resolved.absolute);
  if (!opened.ok) {
    if (opened.reason === 'symlink') {
      return { ok: false, error: { code: 'symlink' } };
    }
    if (opened.reason === 'not_regular') {
      return { ok: false, error: { code: 'not_file' } };
    }
    if (opened.reason === 'not_found') {
      return { ok: false, error: { code: 'missing' } };
    }
    return { ok: false, error: { code: 'io' } };
  }
  const handle = opened.handle;
  try {
    const info = opened.stat;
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

export async function readBedrockProperties(
  root: string,
  options: BedrockPropertiesServiceOptions,
): Promise<BedrockPropertiesReadResult> {
  const read = await readPropertiesText(root, options);
  if (!read.ok) {
    return read;
  }
  const parsed = parseBedrockProperties(read.text);
  return {
    ok: true,
    fields: parsed.fields,
    issues: parsed.issues,
    warnings: parsed.warnings,
    hasStructuralErrors: parsed.hasStructuralErrors,
    hasInvalidValues: parsed.hasInvalidValues,
  };
}

export async function saveBedrockProperties(
  root: string,
  fieldsInput: unknown,
  options: BedrockPropertiesServiceOptions,
): Promise<BedrockPropertiesSaveResult> {
  const validated = validateBedrockPropertyFields(fieldsInput);
  if (!validated.ok) {
    return { ok: false, error: { code: 'invalid_fields' } };
  }
  const read = await readPropertiesText(root, options);
  if (!read.ok) {
    return read;
  }
  const updated = updateBedrockProperties(read.text, validated.fields);
  if (!updated.ok) {
    return { ok: false, error: { code: updated.error.code } };
  }
  const resolved = await resolveSafePath(root, BEDROCK_PROPERTIES_FILE_NAME, {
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
    `.${BEDROCK_PROPERTIES_FILE_NAME}.tmp-${String(process.pid)}-${randomBytes(4).toString('hex')}`,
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
    if (process.platform !== 'win32') {
      // Keep the existing file permissions across the atomic rename.
      await handle.chmod(current.mode & 0o777);
    }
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
