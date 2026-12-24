import { createHash, randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  PLAYIT_BINARY_RECORD_FILE_NAME,
  PLAYIT_BINARY_SCHEMA_VERSION,
  validatePlayitBinaryRecord,
  type PlayitBinaryRecordV1,
} from '../../shared/networking';
import { openRegularFileNoFollow } from '../file-management/regular-file';

export type PlayitBinaryFailureCode =
  | 'not_configured'
  | 'binary_missing'
  | 'binary_not_regular'
  | 'binary_hash_mismatch'
  | 'io';

export type HashRegularFileResult =
  | { ok: true; sha256: string; sizeBytes: number }
  | { ok: false; code: 'binary_missing' | 'binary_not_regular' | 'io' };

/**
 * Streams a regular file through SHA-256 without following a final symlink or
 * reparse point on any platform (uses openRegularFileNoFollow).
 */
export async function hashRegularFileSha256(filePath: string): Promise<HashRegularFileResult> {
  const opened = await openRegularFileNoFollow(filePath);
  if (!opened.ok) {
    if (opened.reason === 'not_found') {
      return { ok: false, code: 'binary_missing' };
    }
    if (opened.reason === 'symlink' || opened.reason === 'not_regular') {
      return { ok: false, code: 'binary_not_regular' };
    }
    return { ok: false, code: 'io' };
  }
  try {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let total = 0;
    for (;;) {
      const { bytesRead } = await opened.handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) {
        break;
      }
      total += bytesRead;
      hash.update(buffer.subarray(0, bytesRead));
    }
    return { ok: true, sha256: hash.digest('hex'), sizeBytes: total };
  } catch {
    return { ok: false, code: 'io' };
  } finally {
    await opened.handle.close().catch(() => undefined);
  }
}

const MAX_BINARY_RECORD_BYTES = 16 * 1024;

export async function loadPlayitBinaryRecord(
  baseDirectory: string,
): Promise<PlayitBinaryRecordV1 | null> {
  const filePath = path.join(baseDirectory, PLAYIT_BINARY_RECORD_FILE_NAME);
  const opened = await openRegularFileNoFollow(filePath);
  if (!opened.ok) {
    return null;
  }
  let text: string;
  try {
    if (opened.stat.size > MAX_BINARY_RECORD_BYTES) {
      return null;
    }
    const buffer = await opened.handle.readFile();
    if (buffer.length > MAX_BINARY_RECORD_BYTES) {
      return null;
    }
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return null;
  } finally {
    await opened.handle.close().catch(() => undefined);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  return validatePlayitBinaryRecord(parsed);
}

export async function writePlayitBinaryRecord(
  baseDirectory: string,
  record: PlayitBinaryRecordV1,
): Promise<boolean> {
  try {
    await mkdir(baseDirectory, { recursive: true, mode: 0o700 });
    const filePath = path.join(baseDirectory, PLAYIT_BINARY_RECORD_FILE_NAME);
    const tempPath = path.join(
      baseDirectory,
      `.binary.tmp-${String(process.pid)}-${randomBytes(4).toString('hex')}`,
    );
    const content = `${JSON.stringify(record, null, 2)}\n`;
    let handle: Awaited<ReturnType<typeof open>> | null = null;
    try {
      handle = await open(
        tempPath,
        constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL,
        0o600,
      );
      await handle.writeFile(content, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(tempPath, filePath);
      return true;
    } catch {
      if (handle !== null) {
        await handle.close().catch(() => undefined);
      }
      await unlink(tempPath).catch(() => undefined);
      return false;
    }
  } catch {
    return false;
  }
}

export async function configurePlayitBinary(options: {
  baseDirectory: string;
  binaryPath: string;
  expectedSha256: string | null;
}): Promise<
  { ok: true; record: PlayitBinaryRecordV1 } | { ok: false; code: PlayitBinaryFailureCode }
> {
  const hashed = await hashRegularFileSha256(options.binaryPath);
  if (!hashed.ok) {
    return { ok: false, code: hashed.code };
  }
  if (options.expectedSha256 !== null && options.expectedSha256 !== hashed.sha256) {
    return { ok: false, code: 'binary_hash_mismatch' };
  }
  const record: PlayitBinaryRecordV1 = {
    schemaVersion: PLAYIT_BINARY_SCHEMA_VERSION,
    binaryPath: options.binaryPath,
    binarySha256: hashed.sha256,
    expectedSha256: options.expectedSha256,
  };
  const saved = await writePlayitBinaryRecord(options.baseDirectory, record);
  if (!saved) {
    return { ok: false, code: 'io' };
  }
  return { ok: true, record };
}

export async function verifyPlayitBinary(
  baseDirectory: string,
): Promise<{ ok: true; record: PlayitBinaryRecordV1 } | { ok: false; code: PlayitBinaryFailureCode }> {
  const record = await loadPlayitBinaryRecord(baseDirectory);
  if (record === null) {
    return { ok: false, code: 'not_configured' };
  }
  const hashed = await hashRegularFileSha256(record.binaryPath);
  if (!hashed.ok) {
    return { ok: false, code: hashed.code };
  }
  if (hashed.sha256 !== record.binarySha256) {
    return { ok: false, code: 'binary_hash_mismatch' };
  }
  if (record.expectedSha256 !== null && hashed.sha256 !== record.expectedSha256) {
    return { ok: false, code: 'binary_hash_mismatch' };
  }
  return { ok: true, record };
}
