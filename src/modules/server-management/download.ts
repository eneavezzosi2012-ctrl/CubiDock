import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { access, rename, unlink } from 'node:fs/promises';
import { once } from 'node:events';
import path from 'node:path';
import { isAllowedDownloadUrl } from './mojang-metadata';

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

export type DownloadErrorCode =
  | 'unsupported_host'
  | 'http'
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'size_mismatch'
  | 'hash_mismatch'
  | 'exists'
  | 'io';

export type DownloadResult =
  | { ok: true; bytes: number; sha1: string }
  | { ok: false; error: { code: DownloadErrorCode; message: string } };

function defaultFetch(url: string, init: { signal: AbortSignal; redirect: 'error' }): Promise<DownloadResponseLike> {
  return fetch(url, init) as unknown as Promise<DownloadResponseLike>;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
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
  const fetchFn = options.fetchFn ?? defaultFetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let abortReason: 'timeout' | 'cancelled' | null = null;
  let timer: NodeJS.Timeout | undefined;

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

  const fileStream = createWriteStream(partPath, { flags: 'w' });
  let streamError: Error | null = null;
  fileStream.on('error', (error: Error) => {
    streamError = error;
  });

  const cleanup = async (): Promise<void> => {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    options.signal?.removeEventListener('abort', onExternalAbort);
    fileStream.destroy();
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
      if (streamError !== null) {
        throw streamError;
      }
      hash.update(buffer);
      if (!fileStream.write(buffer)) {
        await once(fileStream, 'drain');
      }
      report(false);
    }

    await new Promise<void>((resolve, reject) => {
      fileStream.end(() => resolve());
      fileStream.once('error', reject);
    });
    if (streamError !== null) {
      throw streamError;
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
    if (streamError !== null) {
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
