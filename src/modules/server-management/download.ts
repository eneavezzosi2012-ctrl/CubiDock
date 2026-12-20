import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, lstat, open, rename, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import type { DownloadErrorCode } from '../../shared/server-runtime';
import { sameFileIdentity } from '../file-management/regular-file';
import { isAllowedDownloadUrl } from './mojang-metadata';

export type { DownloadErrorCode } from '../../shared/server-runtime';

const DEFAULT_TIMEOUT_MS = 30_000;

export interface DownloadProgress {
  receivedBytes: number;
  totalBytes: number;
}

export interface DownloadResponseBody {
  getReader(): {
    read(): Promise<{ done: boolean; value?: Uint8Array }>;
  };
}

export interface DownloadResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  body: DownloadResponseBody | null;
}

export type DownloadFetchLike = (
  url: string,
  init: { signal: AbortSignal; redirect: 'error' },
) => Promise<DownloadResponseLike>;

export interface DownloadServerJarOptions {
  url: string;
  sha1: string;
  size: number;
  destinationPath: string;
  onProgress?: (progress: DownloadProgress) => void;
  fetchFn?: DownloadFetchLike;
  allowedUrl?: (url: string) => boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export type DownloadResult =
  | { ok: true; bytes: number; sha1: string }
  | { ok: false; error: { code: DownloadErrorCode; message: string } };

type OpenPartResult =
  | { ok: true; handle: FileHandle }
  | { ok: false; error: { code: 'io'; message: string } };

function defaultFetch(url: string, init: { signal: AbortSignal; redirect: 'error' }): Promise<DownloadResponseLike> {
  return fetch(url, init) as unknown as Promise<DownloadResponseLike>;
}

function isErrnoCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    String((error as { code?: unknown }).code) === code
  );
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function partHandleIsRegularFile(handle: FileHandle, partPath: string): Promise<boolean> {
  try {
    const info = await handle.stat();
    if (info.isSymbolicLink() || !info.isFile()) {
      return false;
    }
    const pathInfo = await lstat(partPath);
    if (pathInfo.isSymbolicLink() || !pathInfo.isFile()) {
      return false;
    }
    return sameFileIdentity(info, pathInfo);
  } catch {
    return false;
  }
}

async function openPartFile(partPath: string): Promise<OpenPartResult> {
  try {
    // Inspect a stale .part without following a symlink or reparse point.
    const existing = await lstat(partPath);
    if (existing.isSymbolicLink() || !existing.isFile()) {
      return { ok: false, error: { code: 'io', message: 'The partial download file is not a regular file.' } };
    }
    // A regular stale .part file from a crashed run is removed so retries work.
    await unlink(partPath);
  } catch (error) {
    if (!isErrnoCode(error, 'ENOENT')) {
      return { ok: false, error: { code: 'io', message: 'Could not inspect the partial download file.' } };
    }
  }
  const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | noFollow;
  let handle: FileHandle;
  try {
    // Exclusive create and O_NOFOLLOW prevent writing through a pre-existing
    // symlink or another process's file at the predictable .part path.
    handle = await open(partPath, flags, 0o600);
  } catch {
    return { ok: false, error: { code: 'io', message: 'Could not create the partial download file.' } };
  }
  if (!(await partHandleIsRegularFile(handle, partPath))) {
    await handle.close().catch(() => undefined);
    return { ok: false, error: { code: 'io', message: 'The partial download file is not a regular file.' } };
  }
  return { ok: true, handle };
}

export async function downloadServerJar(options: DownloadServerJarOptions): Promise<DownloadResult> {
  const allowedUrl = options.allowedUrl ?? isAllowedDownloadUrl;
  if (!allowedUrl(options.url)) {
    return {
      ok: false,
      error: { code: 'unsupported_host', message: 'The download URL is not an allowed official host.' },
    };
  }
  if (options.signal?.aborted === true) {
    return { ok: false, error: { code: 'cancelled', message: 'The download was cancelled.' } };
  }
  if (await fileExists(options.destinationPath)) {
    return {
      ok: false,
      error: { code: 'exists', message: 'The destination file already exists.' },
    };
  }

  const partPath = `${options.destinationPath}.part`;
  const opened = await openPartFile(partPath);
  if (!opened.ok) {
    return { ok: false, error: opened.error };
  }
  const fileHandle = opened.handle;
  let handleOpen = true;
  const closeHandle = async (): Promise<void> => {
    if (!handleOpen) {
      return;
    }
    handleOpen = false;
    await fileHandle.close().catch(() => undefined);
  };

  const fetchFn = options.fetchFn ?? defaultFetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let abortReason: 'timeout' | 'cancelled' | null = null;
  let timer: NodeJS.Timeout | undefined;
  let writeFailed = false;

  const resetTimer = (): void => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      abortReason = 'timeout';
      controller.abort();
    }, timeoutMs);
  };
  const onExternalAbort = (): void => {
    abortReason = 'cancelled';
    controller.abort();
  };
  options.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const cleanup = async (): Promise<void> => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    options.signal?.removeEventListener('abort', onExternalAbort);
    await closeHandle();
    await unlink(partPath).catch(() => undefined);
  };

  try {
    resetTimer();
    const response = await fetchFn(options.url, {
      signal: controller.signal,
      redirect: 'error',
    });
    if (!response.ok) {
      await cleanup();
      return {
        ok: false,
        error: { code: 'http', message: `The download server returned HTTP ${String(response.status)}.` },
      };
    }
    const contentLength = response.headers?.get('content-length');
    if (contentLength !== null && contentLength !== undefined) {
      const declared = Number(contentLength);
      if (Number.isFinite(declared) && declared !== options.size) {
        await cleanup();
        return {
          ok: false,
          error: { code: 'size_mismatch', message: 'The download size does not match the manifest.' },
        };
      }
    }
    if (response.body === null) {
      await cleanup();
      return { ok: false, error: { code: 'network', message: 'The download response has no body.' } };
    }

    const reader = response.body.getReader();
    const hash = createHash('sha1');
    let received = 0;
    let lastReported = 0;
    let lastReportedBytes = -1;
    const report = (force: boolean): void => {
      const now = Date.now();
      const minBytes = Math.max(64 * 1024, Math.floor(options.size / 100));
      if (
        options.onProgress !== undefined &&
        (force ||
          lastReportedBytes < 0 ||
          now - lastReported >= 100 ||
          received - lastReportedBytes >= minBytes)
      ) {
        lastReported = now;
        lastReportedBytes = received;
        options.onProgress({ receivedBytes: received, totalBytes: options.size });
      }
    };
    report(true);

    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      const value = chunk.value;
      if (value === undefined) {
        continue;
      }
      resetTimer();
      const buffer = Buffer.from(value);
      received += buffer.length;
      if (received > options.size) {
        await cleanup();
        return {
          ok: false,
          error: { code: 'size_mismatch', message: 'The download is larger than the manifest size.' },
        };
      }
      hash.update(buffer);
      try {
        const { bytesWritten } = await fileHandle.write(buffer);
        if (bytesWritten !== buffer.length) {
          writeFailed = true;
          throw new Error('short write');
        }
      } catch {
        writeFailed = true;
        throw new Error('write failed');
      }
      report(false);
    }

    try {
      await fileHandle.sync();
    } catch {
      writeFailed = true;
      throw new Error('sync failed');
    }
    report(true);

    if (received !== options.size) {
      await cleanup();
      return {
        ok: false,
        error: { code: 'size_mismatch', message: 'The download size does not match the manifest.' },
      };
    }
    const actualSha1 = hash.digest('hex');
    if (actualSha1 !== options.sha1.toLowerCase()) {
      await cleanup();
      return {
        ok: false,
        error: { code: 'hash_mismatch', message: 'The download failed SHA-1 verification.' },
      };
    }
    if (await fileExists(options.destinationPath)) {
      await cleanup();
      return {
        ok: false,
        error: { code: 'exists', message: 'The destination file already exists.' },
      };
    }
    await closeHandle();
    await rename(partPath, options.destinationPath);
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    options.signal?.removeEventListener('abort', onExternalAbort);
    return { ok: true, bytes: received, sha1: actualSha1 };
  } catch {
    await cleanup();
    if (abortReason === 'cancelled') {
      return { ok: false, error: { code: 'cancelled', message: 'The download was cancelled.' } };
    }
    if (abortReason === 'timeout') {
      return { ok: false, error: { code: 'timeout', message: 'The download timed out.' } };
    }
    if (writeFailed) {
      return { ok: false, error: { code: 'io', message: 'Could not write the downloaded file.' } };
    }
    return { ok: false, error: { code: 'network', message: 'The download failed.' } };
  }
}

export function partPathFor(destinationPath: string): string {
  return `${destinationPath}.part`;
}

export function serverJarPath(directory: string): string {
  return path.join(directory, 'server.jar');
}
