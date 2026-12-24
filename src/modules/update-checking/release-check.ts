import type { UpdateCheckResult, UpdateReleaseInfo } from '../../shared/update';

// Primary sources checked 2026-12-24:
// - Repository: https://github.com/eneavezzosi2012-ctrl/CubiDock (public, Apache-2.0)
// - GitHub REST API releases docs (unauthenticated: 60 requests/hour per IP,
//   404 for private/missing resources, Accept and X-GitHub-Api-Version headers).
export const CUBIDOCK_RELEASES_API_URL =
  'https://api.github.com/repos/eneavezzosi2012-ctrl/CubiDock/releases?per_page=10&page=1';
export const CUBIDOCK_RELEASES_PAGE_URL =
  'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases';
export const CUBIDOCK_RELEASE_TAG_BASE_URL =
  'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/';
export const GITHUB_API_VERSION = '2026-03-10';

const MAX_RESPONSE_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;
const MAX_RELEASES = 50;
const TAG_PATTERN = /^v?[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?$/;
const VERSION_PATTERN = /^v?([0-9]+)\.([0-9]+)\.([0-9]+)(?:[-+].*)?$/;

export interface UpdateFetchResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type UpdateFetchLike = (
  url: string,
  init: { signal: AbortSignal; redirect: 'error'; headers: Record<string, string> },
) => Promise<UpdateFetchResponseLike>;

export interface CheckForUpdatesOptions {
  installedVersion: string;
  fetchFn?: UpdateFetchLike;
  timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function defaultFetch(
  url: string,
  init: { signal: AbortSignal; redirect: 'error'; headers: Record<string, string> },
): Promise<UpdateFetchResponseLike> {
  return fetch(url, init);
}

export function isAllowedReleasesApiUrl(url: string): boolean {
  if (url !== CUBIDOCK_RELEASES_API_URL) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  return (
    parsed.protocol === 'https:' &&
    parsed.username === '' &&
    parsed.password === '' &&
    parsed.port === '' &&
    parsed.hostname === 'api.github.com' &&
    parsed.pathname === '/repos/eneavezzosi2012-ctrl/CubiDock/releases'
  );
}

export function isValidReleaseTag(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    TAG_PATTERN.test(value)
  );
}

export function releaseVersionFromTag(tag: string): string {
  return tag.startsWith('v') ? tag.slice(1) : tag;
}

export function isAllowedReleasePageUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.port !== ''
  ) {
    return false;
  }
  if (parsed.hostname !== 'github.com' || parsed.search !== '' || parsed.hash !== '') {
    return false;
  }
  if (parsed.pathname === '/eneavezzosi2012-ctrl/CubiDock/releases') {
    return true;
  }
  const match = /^\/eneavezzosi2012-ctrl\/CubiDock\/releases\/tag\/([^/]+)$/.exec(parsed.pathname);
  return match !== null && isValidReleaseTag(match[1]);
}

export function buildReleasePageUrl(tag: string): string | null {
  if (!isValidReleaseTag(tag)) {
    return null;
  }
  const encoded = encodeURIComponent(tag);
  const url = `${CUBIDOCK_RELEASE_TAG_BASE_URL}${encoded}`;
  if (!isAllowedReleasePageUrl(url)) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.pathname !== `/eneavezzosi2012-ctrl/CubiDock/releases/tag/${encoded}`) {
    return null;
  }
  return url;
}

/**
 * Validates the GitHub releases JSON strictly and returns stable releases
 * (not drafts, not pre-releases) in response order.
 */
export function parseStableReleases(raw: unknown): UpdateReleaseInfo[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_RELEASES) {
    return null;
  }
  const releases: UpdateReleaseInfo[] = [];
  for (const entry of raw) {
    if (!isRecord(entry)) {
      return null;
    }
    if (typeof entry.draft !== 'boolean' || typeof entry.prerelease !== 'boolean') {
      return null;
    }
    if (!isValidReleaseTag(entry.tag_name)) {
      return null;
    }
    let name: string | null = null;
    if (entry.name !== undefined && entry.name !== null) {
      if (typeof entry.name !== 'string' || entry.name.length > 256) {
        return null;
      }
      name = entry.name;
    }
    let publishedAt: string | null = null;
    if (entry.published_at !== undefined && entry.published_at !== null) {
      if (
        typeof entry.published_at !== 'string' ||
        Number.isNaN(Date.parse(entry.published_at))
      ) {
        return null;
      }
      publishedAt = entry.published_at;
    }
    if (entry.draft || entry.prerelease) {
      continue;
    }
    const tag = entry.tag_name;
    releases.push({
      tag,
      version: releaseVersionFromTag(tag),
      name,
      publishedAt,
    });
  }
  return releases;
}

export function compareVersions(installed: string, latest: string): number | null {
  const left = VERSION_PATTERN.exec(installed);
  const right = VERSION_PATTERN.exec(latest);
  if (left === null || right === null) {
    return null;
  }
  for (let index = 1; index <= 3; index += 1) {
    const leftPart = Number(left[index]);
    const rightPart = Number(right[index]);
    if (leftPart < rightPart) {
      return -1;
    }
    if (leftPart > rightPart) {
      return 1;
    }
  }
  return 0;
}

export async function checkForUpdates(
  options: CheckForUpdatesOptions,
): Promise<UpdateCheckResult> {
  if (!isAllowedReleasesApiUrl(CUBIDOCK_RELEASES_API_URL)) {
    return { ok: false, error: { code: 'invalid_data' } };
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
    let response: UpdateFetchResponseLike;
    try {
      response = await fetchFn(CUBIDOCK_RELEASES_API_URL, {
        signal: controller.signal,
        redirect: 'error',
        headers: {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
          'User-Agent': `CubiDock/${options.installedVersion}`,
        },
      });
    } catch {
      return { ok: false, error: { code: timedOut ? 'timeout' : 'network' } };
    }
    if (response.status === 404) {
      return { ok: false, error: { code: 'not_found' } };
    }
    if (response.status === 403 || response.status === 429) {
      return { ok: false, error: { code: 'rate_limited' } };
    }
    if (!response.ok || response.status !== 200) {
      return { ok: false, error: { code: 'http' } };
    }
    const contentLength = response.headers?.get('content-length');
    if (contentLength !== null && contentLength !== undefined) {
      const parsedLength = Number(contentLength);
      if (Number.isFinite(parsedLength) && parsedLength > MAX_RESPONSE_BYTES) {
        return { ok: false, error: { code: 'invalid_data' } };
      }
    }
    let buffer: Buffer;
    try {
      buffer = Buffer.from(await response.arrayBuffer());
    } catch {
      return { ok: false, error: { code: timedOut ? 'timeout' : 'network' } };
    }
    if (buffer.length > MAX_RESPONSE_BYTES) {
      return { ok: false, error: { code: 'invalid_data' } };
    }
    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(buffer.toString('utf8')) as unknown;
    } catch {
      return { ok: false, error: { code: 'invalid_data' } };
    }
    const releases = parseStableReleases(parsedBody);
    if (releases === null) {
      return { ok: false, error: { code: 'invalid_data' } };
    }
    const latest = releases[0];
    if (latest === undefined) {
      return { ok: true, installedVersion: options.installedVersion, status: 'no_releases' };
    }
    const comparison = compareVersions(options.installedVersion, latest.version);
    if (comparison === null) {
      return { ok: false, error: { code: 'invalid_data' } };
    }
    return {
      ok: true,
      installedVersion: options.installedVersion,
      status: comparison < 0 ? 'update_available' : 'up_to_date',
      release: latest,
    };
  } finally {
    clearTimeout(timer);
  }
}
