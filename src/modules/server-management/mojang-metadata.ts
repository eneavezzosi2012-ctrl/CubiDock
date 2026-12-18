import type {
  MetadataErrorCode,
  MinecraftVersionDetails,
  MinecraftVersionSummary,
} from '../../shared/minecraft';
import { validateVersionId } from '../../shared/servers';
import { sha1Hex } from './hash';

export type {
  MetadataErrorCode,
  MinecraftVersionDetails,
  MinecraftVersionSummary,
  ServerDownloadInfo,
} from '../../shared/minecraft';

export const VERSION_MANIFEST_URL =
  'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

const ALLOWED_METADATA_HOSTS = new Set(['piston-meta.mojang.com']);
// Verified 2026-12-18 across all 105 releases in version_manifest_v2.json:
// piston-data.mojang.com (67 releases) and launcher.mojang.com (32 releases).
const ALLOWED_DOWNLOAD_HOSTS = new Set(['piston-data.mojang.com', 'launcher.mojang.com']);
const MAX_MANIFEST_BYTES = 5 * 1024 * 1024;
const MAX_VERSION_JSON_BYTES = 2 * 1024 * 1024;
const MAX_SERVER_JAR_BYTES = 512 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const SHA1_PATTERN = /^[0-9a-f]{40}$/;

export type MetadataResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { code: MetadataErrorCode; message: string } };

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type FetchLike = (
  url: string,
  init: { signal: AbortSignal; redirect: 'error' },
) => Promise<FetchResponseLike>;

export interface MetadataClientOptions {
  fetchFn?: FetchLike;
  timeoutMs?: number;
}

export interface VersionManifest {
  latestRelease: string;
  versions: MinecraftVersionSummary[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isAllowedMetadataUrl(url: string): boolean {
  return isAllowedHttpsUrl(url, ALLOWED_METADATA_HOSTS);
}

export function isAllowedDownloadUrl(url: string): boolean {
  return isAllowedHttpsUrl(url, ALLOWED_DOWNLOAD_HOSTS);
}

function isAllowedHttpsUrl(url: string, hosts: ReadonlySet<string>): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') {
    return false;
  }
  return hosts.has(parsed.hostname);
}

function defaultFetch(url: string, init: { signal: AbortSignal; redirect: 'error' }): Promise<FetchResponseLike> {
  return fetch(url, init);
}

async function fetchBytes(
  url: string,
  allowed: (url: string) => boolean,
  maxBytes: number,
  options: MetadataClientOptions,
): Promise<MetadataResult<Buffer>> {
  if (!allowed(url)) {
    return {
      ok: false,
      error: { code: 'unsupported_host', message: 'The URL is not an allowed official Mojang host.' },
    };
  }
  const fetchFn = options.fetchFn ?? defaultFetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetchFn(url, { signal: controller.signal, redirect: 'error' });
    if (!response.ok) {
      return {
        ok: false,
        error: { code: 'http', message: `The server returned HTTP ${String(response.status)}.` },
      };
    }
    const contentLength = response.headers?.get('content-length');
    if (contentLength !== null && contentLength !== undefined) {
      const parsedLength = Number(contentLength);
      if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
        return {
          ok: false,
          error: { code: 'invalid_data', message: 'The response is larger than expected.' },
        };
      }
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      return {
        ok: false,
        error: { code: 'invalid_data', message: 'The response is larger than expected.' },
      };
    }
    return { ok: true, value: buffer };
  } catch {
    if (timedOut) {
      return { ok: false, error: { code: 'timeout', message: 'The request timed out.' } };
    }
    return { ok: false, error: { code: 'network', message: 'The request failed.' } };
  } finally {
    clearTimeout(timer);
  }
}

export function parseVersionManifest(raw: unknown): VersionManifest | null {
  if (!isRecord(raw)) {
    return null;
  }
  const latest = raw.latest;
  if (!isRecord(latest) || typeof latest.release !== 'string') {
    return null;
  }
  const latestRelease = latest.release;
  if (!Array.isArray(raw.versions)) {
    return null;
  }
  const versions: MinecraftVersionSummary[] = [];
  let latestFound = false;
  for (const entry of raw.versions) {
    if (!isRecord(entry) || typeof entry.type !== 'string') {
      return null;
    }
    if (entry.type !== 'release') {
      continue;
    }
    if (
      typeof entry.id !== 'string' ||
      typeof entry.url !== 'string' ||
      typeof entry.sha1 !== 'string' ||
      typeof entry.releaseTime !== 'string' ||
      !SHA1_PATTERN.test(entry.sha1) ||
      Number.isNaN(Date.parse(entry.releaseTime)) ||
      !isAllowedMetadataUrl(entry.url)
    ) {
      return null;
    }
    if (validateVersionId(entry.id, 'id', []) === null) {
      return null;
    }
    const isLatestRelease = entry.id === latestRelease;
    if (isLatestRelease) {
      latestFound = true;
    }
    versions.push({
      id: entry.id,
      type: 'release',
      url: entry.url,
      sha1: entry.sha1,
      releaseTime: entry.releaseTime,
      isLatestRelease,
    });
  }
  if (!latestFound || versions.length === 0) {
    return null;
  }
  return { latestRelease, versions };
}

type VersionDetailsParseResult =
  | { ok: true; value: MinecraftVersionDetails }
  | { ok: false; code: 'no_server_download' | 'unsupported_host' | 'invalid_data' };

function parseVersionDetailsResult(
  raw: unknown,
  expectedId: string,
): VersionDetailsParseResult {
  if (!isRecord(raw)) {
    return { ok: false, code: 'invalid_data' };
  }
  if (raw.id !== expectedId || raw.type !== 'release') {
    return { ok: false, code: 'invalid_data' };
  }
  if (raw.downloads === undefined) {
    return { ok: false, code: 'no_server_download' };
  }
  if (!isRecord(raw.downloads)) {
    return { ok: false, code: 'invalid_data' };
  }
  const server = raw.downloads.server;
  if (server === undefined || server === null) {
    return { ok: false, code: 'no_server_download' };
  }
  if (!isRecord(server)) {
    return { ok: false, code: 'invalid_data' };
  }
  if (typeof server.url !== 'string') {
    return { ok: false, code: 'invalid_data' };
  }
  if (!isAllowedDownloadUrl(server.url)) {
    return { ok: false, code: 'unsupported_host' };
  }
  if (
    typeof server.sha1 !== 'string' ||
    typeof server.size !== 'number' ||
    !SHA1_PATTERN.test(server.sha1) ||
    !Number.isInteger(server.size) ||
    server.size <= 0 ||
    server.size > MAX_SERVER_JAR_BYTES
  ) {
    return { ok: false, code: 'invalid_data' };
  }
  let requiredJavaMajor: number | null = null;
  if (raw.javaVersion !== undefined) {
    if (!isRecord(raw.javaVersion)) {
      return { ok: false, code: 'invalid_data' };
    }
    const major = raw.javaVersion.majorVersion;
    if (typeof major !== 'number' || !Number.isInteger(major) || major < 1 || major > 100) {
      return { ok: false, code: 'invalid_data' };
    }
    requiredJavaMajor = major;
  }
  return {
    ok: true,
    value: {
      id: expectedId,
      versionType: 'release',
      requiredJavaMajor,
      serverDownload: {
        url: server.url,
        sha1: server.sha1,
        size: server.size,
      },
    },
  };
}

export function parseVersionDetails(raw: unknown, expectedId: string): MinecraftVersionDetails | null {
  const result = parseVersionDetailsResult(raw, expectedId);
  return result.ok ? result.value : null;
}

export async function fetchVersionManifest(
  options: MetadataClientOptions = {},
): Promise<MetadataResult<VersionManifest>> {
  const fetched = await fetchBytes(
    VERSION_MANIFEST_URL,
    isAllowedMetadataUrl,
    MAX_MANIFEST_BYTES,
    options,
  );
  if (!fetched.ok) {
    return fetched;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fetched.value.toString('utf8'));
  } catch {
    return {
      ok: false,
      error: { code: 'invalid_data', message: 'The version manifest is not valid JSON.' },
    };
  }
  const manifest = parseVersionManifest(parsed);
  if (manifest === null) {
    return {
      ok: false,
      error: { code: 'invalid_data', message: 'The version manifest has an unexpected format.' },
    };
  }
  return { ok: true, value: manifest };
}

export async function fetchVersionDetails(
  version: MinecraftVersionSummary,
  options: MetadataClientOptions = {},
): Promise<MetadataResult<MinecraftVersionDetails>> {
  const fetched = await fetchBytes(
    version.url,
    isAllowedMetadataUrl,
    MAX_VERSION_JSON_BYTES,
    options,
  );
  if (!fetched.ok) {
    return fetched;
  }
  if (sha1Hex(fetched.value) !== version.sha1) {
    return {
      ok: false,
      error: {
        code: 'hash_mismatch',
        message: 'The version metadata failed SHA-1 verification.',
      },
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fetched.value.toString('utf8'));
  } catch {
    return {
      ok: false,
      error: { code: 'invalid_data', message: 'The version metadata is not valid JSON.' },
    };
  }
  const details = parseVersionDetailsResult(parsed, version.id);
  if (!details.ok) {
    if (details.code === 'no_server_download') {
      return {
        ok: false,
        error: {
          code: 'no_server_download',
          message: 'This Minecraft release has no official server download.',
        },
      };
    }
    if (details.code === 'unsupported_host') {
      return {
        ok: false,
        error: {
          code: 'unsupported_host',
          message: 'The server download URL is not an allowed official Mojang host.',
        },
      };
    }
    return {
      ok: false,
      error: { code: 'invalid_data', message: 'The version metadata has an unexpected format.' },
    };
  }
  return { ok: true, value: details.value };
}
