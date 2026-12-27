import { describe, expect, it } from 'vitest';
import {
  CUBIDOCK_RELEASES_API_URL,
  buildReleasePageUrl,
  checkForUpdates,
  compareVersions,
  isAllowedReleasePageUrl,
  isValidReleaseTag,
  parseStableReleases,
  type UpdateFetchLike,
  type UpdateFetchResponseLike,
} from '../../src/modules/update-checking/release-check';
import { createUpdateService } from '../../src/modules/update-checking/update-service';
import { getUpdatePanelMode } from '../../src/shared/update';

function makeResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): UpdateFetchResponseLike {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const bytes = new TextEncoder().encode(text);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}

function stableRelease(tag: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    tag_name: tag,
    draft: false,
    prerelease: false,
    name: `CubiDock ${tag}`,
    published_at: '2026-12-20T10:00:00Z',
    html_url: 'https://evil.example/should-be-ignored',
    ...overrides,
  };
}

function makeFetch(status: number, body: unknown, headers: Record<string, string> = {}): UpdateFetchLike {
  return async () => makeResponse(status, body, headers);
}

describe('update panel mode for Store builds', () => {
  it('uses the Store-managed message when process.windowsStore is true and GitHub otherwise', () => {
    expect(getUpdatePanelMode(true)).toBe('store');
    expect(getUpdatePanelMode(false)).toBe('github');
  });
});

describe('update-check URL and tag validation', () => {
  it('validates release tags and builds only the official release tag URL', () => {
    expect(isValidReleaseTag('v1.2.3')).toBe(true);
    expect(isValidReleaseTag('1.2.3')).toBe(true);
    expect(isValidReleaseTag('v1.2.3-beta.1')).toBe(true);
    expect(isValidReleaseTag('v1.2')).toBe(false);
    expect(isValidReleaseTag('v1.2.3 extra')).toBe(false);
    expect(isValidReleaseTag('v1.2.3/../../x')).toBe(false);
    expect(isValidReleaseTag('../v1.2.3')).toBe(false);
    expect(isValidReleaseTag('latest')).toBe(false);
    expect(isValidReleaseTag('')).toBe(false);
    expect(isValidReleaseTag(null)).toBe(false);
    expect(isValidReleaseTag('v'.repeat(65))).toBe(false);

    expect(buildReleasePageUrl('v0.2.0')).toBe(
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v0.2.0',
    );
    expect(buildReleasePageUrl('v1.2.3-beta.1')).toBe(
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v1.2.3-beta.1',
    );
    expect(buildReleasePageUrl('v1.2.3/../../evil')).toBeNull();
    expect(buildReleasePageUrl('https://evil.example/')).toBeNull();
  });

  it('allows only the official CubiDock GitHub release page URLs', () => {
    expect(isAllowedReleasePageUrl('https://github.com/eneavezzosi2012-ctrl/CubiDock/releases')).toBe(true);
    expect(
      isAllowedReleasePageUrl('https://github.com:443/eneavezzosi2012-ctrl/CubiDock/releases'),
    ).toBe(true);
    expect(
      isAllowedReleasePageUrl('https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v0.2.0'),
    ).toBe(true);
    const rejected = [
      'http://github.com/eneavezzosi2012-ctrl/CubiDock/releases',
      'https://github.com.evil.example/eneavezzosi2012-ctrl/CubiDock/releases',
      'https://user:pass@github.com/eneavezzosi2012-ctrl/CubiDock/releases',
      'https://github.com:444/eneavezzosi2012-ctrl/CubiDock/releases',
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/%2e%2e',
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases?x=1',
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases#frag',
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v1.0.0?x=1',
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/a/b',
      'https://github.com/eneavezzosi2012-ctrl/OtherRepo/releases/tag/v1.0.0',
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/../x',
      'javascript:alert(1)',
      'not a url',
    ];
    for (const url of rejected) {
      expect(isAllowedReleasePageUrl(url), url).toBe(false);
    }
  });

  it('compares semantic versions', () => {
    expect(compareVersions('0.1.0', '0.2.0')).toBe(-1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.1.0', '0.0.9')).toBe(1);
    expect(compareVersions('1.0.0', '0.9.9')).toBe(1);
    expect(compareVersions('0.1.0', 'not-a-version')).toBeNull();
  });

  it('validates GitHub release JSON strictly and keeps only stable entries', () => {
    const parsed = parseStableReleases([
      stableRelease('v0.3.0-rc.1', { prerelease: true }),
      stableRelease('v0.4.0', { draft: true }),
      stableRelease('v0.2.0', { name: null, published_at: null }),
      stableRelease('0.1.1'),
    ]);
    expect(parsed).toEqual([
      { tag: 'v0.2.0', version: '0.2.0', name: null, publishedAt: null },
      { tag: '0.1.1', version: '0.1.1', name: 'CubiDock 0.1.1', publishedAt: '2026-12-20T10:00:00Z' },
    ]);
    expect(parseStableReleases([])).toEqual([]);
    expect(parseStableReleases([stableRelease('v1.0.0', { draft: true })])).toEqual([]);
    expect(parseStableReleases({})).toBeNull();
    expect(parseStableReleases([{ tag_name: 'v1.0.0' }])).toBeNull();
    expect(parseStableReleases([stableRelease('not-a-tag')])).toBeNull();
    expect(parseStableReleases([stableRelease('v1.0.0', { name: 5 })])).toBeNull();
    expect(parseStableReleases([stableRelease('v1.0.0', { published_at: 'not-a-date' })])).toBeNull();
    expect(parseStableReleases(Array.from({ length: 51 }, () => stableRelease('v1.0.0')))).toBeNull();
  });
});

describe('checkForUpdates', () => {
  it('requests the allowlisted GitHub releases API without credentials and reports an update', async () => {
    const captured: {
      url?: string;
      init?: { signal: AbortSignal; redirect: 'error'; headers: Record<string, string> };
    } = {};
    const fetchFn: UpdateFetchLike = async (url, init) => {
      captured.url = url;
      captured.init = init;
      return makeResponse(200, [stableRelease('v0.2.0')]);
    };
    const result = await checkForUpdates({ installedVersion: '0.1.0', fetchFn });
    expect(result).toEqual({
      ok: true,
      installedVersion: '0.1.0',
      status: 'update_available',
      release: {
        tag: 'v0.2.0',
        version: '0.2.0',
        name: 'CubiDock v0.2.0',
        publishedAt: '2026-12-20T10:00:00Z',
      },
    });
    expect(captured.url).toBe(CUBIDOCK_RELEASES_API_URL);
    expect(
      captured.url?.startsWith('https://api.github.com/repos/eneavezzosi2012-ctrl/CubiDock/releases'),
    ).toBe(true);
    expect(captured.init?.redirect).toBe('error');
    const headers = captured.init?.headers ?? {};
    expect(headers.Accept).toBe('application/vnd.github+json');
    expect(headers['X-GitHub-Api-Version']).toBe('2026-03-10');
    expect(headers['User-Agent']).toBe('CubiDock/0.1.0');
    expect(Object.keys(headers).some((key) => key.toLowerCase() === 'authorization')).toBe(false);
  });

  it('reports up to date, no releases and skips prereleases', async () => {
    expect(
      await checkForUpdates({ installedVersion: '0.2.0', fetchFn: makeFetch(200, [stableRelease('v0.2.0')]) }),
    ).toEqual({
      ok: true,
      installedVersion: '0.2.0',
      status: 'up_to_date',
      release: {
        tag: 'v0.2.0',
        version: '0.2.0',
        name: 'CubiDock v0.2.0',
        publishedAt: '2026-12-20T10:00:00Z',
      },
    });
    expect(
      await checkForUpdates({ installedVersion: '0.3.0', fetchFn: makeFetch(200, [stableRelease('v0.2.0')]) }),
    ).toMatchObject({ ok: true, status: 'up_to_date' });
    expect(await checkForUpdates({ installedVersion: '0.1.0', fetchFn: makeFetch(200, []) })).toEqual({
      ok: true,
      installedVersion: '0.1.0',
      status: 'no_releases',
    });
    expect(
      await checkForUpdates({
        installedVersion: '0.1.0',
        fetchFn: makeFetch(200, [stableRelease('v0.2.0-rc.1', { prerelease: true })]),
      }),
    ).toEqual({ ok: true, installedVersion: '0.1.0', status: 'no_releases' });
    expect(
      await checkForUpdates({
        installedVersion: '0.1.0',
        fetchFn: makeFetch(200, [
          stableRelease('v0.3.0-rc.1', { prerelease: true }),
          stableRelease('v0.2.0'),
        ]),
      }),
    ).toMatchObject({ ok: true, status: 'update_available', release: { tag: 'v0.2.0' } });
  });

  it('maps HTTP and network errors honestly', async () => {
    const cases: Array<[number, string]> = [
      [404, 'not_found'],
      [403, 'rate_limited'],
      [429, 'rate_limited'],
      [500, 'http'],
      [503, 'http'],
    ];
    for (const [status, code] of cases) {
      expect(
        await checkForUpdates({ installedVersion: '0.1.0', fetchFn: makeFetch(status, { message: 'x' }) }),
        String(status),
      ).toEqual({ ok: false, error: { code } });
    }
    expect(
      await checkForUpdates({
        installedVersion: '0.1.0',
        fetchFn: async () => {
          throw new Error('offline');
        },
      }),
    ).toEqual({ ok: false, error: { code: 'network' } });
    expect(
      await checkForUpdates({
        installedVersion: '0.1.0',
        timeoutMs: 20,
        fetchFn: async (_url, init) =>
          await new Promise<UpdateFetchResponseLike>((_resolve, reject) => {
            init.signal.addEventListener('abort', () => reject(new Error('aborted')));
          }),
      }),
    ).toEqual({ ok: false, error: { code: 'timeout' } });
  });

  it('rejects malformed, oversized or unexpected responses', async () => {
    expect(
      await checkForUpdates({ installedVersion: '0.1.0', fetchFn: makeFetch(200, 'not json') }),
    ).toEqual({ ok: false, error: { code: 'invalid_data' } });
    expect(
      await checkForUpdates({ installedVersion: '0.1.0', fetchFn: makeFetch(200, { message: 'not array' }) }),
    ).toEqual({ ok: false, error: { code: 'invalid_data' } });
    expect(
      await checkForUpdates({
        installedVersion: '0.1.0',
        fetchFn: makeFetch(200, [stableRelease('../v1.0.0')]),
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_data' } });
    expect(
      await checkForUpdates({
        installedVersion: '0.1.0',
        fetchFn: makeFetch(200, [], { 'content-length': String(2 * 1024 * 1024) }),
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_data' } });
    expect(
      await checkForUpdates({
        installedVersion: '0.1.0',
        fetchFn: makeFetch(200, 'x'.repeat(1024 * 1024 + 1)),
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_data' } });
    expect(
      await checkForUpdates({
        installedVersion: 'not-a-version',
        fetchFn: makeFetch(200, [stableRelease('v0.2.0')]),
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_data' } });
  });
});

describe('update service release opening', () => {
  it('opens only the exact last fetched release tag', async () => {
    const service = createUpdateService({
      installedVersion: '0.1.0',
      fetchFn: makeFetch(200, [stableRelease('v0.2.0')]),
    });
    expect(service.openRelease('v0.2.0')).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(service.openRelease('https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v0.2.0')).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(service.openRelease('v1.2.3/../../evil')).toEqual({ ok: false, error: { code: 'validation' } });

    expect(await service.check()).toMatchObject({ ok: true, status: 'update_available' });
    expect(service.openRelease('v0.2.0')).toEqual({
      ok: true,
      url: 'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v0.2.0',
    });
    expect(service.openRelease('v0.3.0')).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(service.openRelease('v0.2.0?x=1')).toEqual({ ok: false, error: { code: 'validation' } });
  });

  it('clears the tag on no releases and keeps it after a failed check', async () => {
    let response: UpdateFetchResponseLike = makeResponse(200, [stableRelease('v0.2.0')]);
    const service = createUpdateService({
      installedVersion: '0.1.0',
      fetchFn: async () => response,
    });
    expect(await service.check()).toMatchObject({ ok: true, status: 'update_available' });

    response = makeResponse(503, {});
    expect(await service.check()).toEqual({ ok: false, error: { code: 'http' } });
    expect(service.openRelease('v0.2.0')).toMatchObject({ ok: true });

    response = makeResponse(200, []);
    expect(await service.check()).toEqual({
      ok: true,
      installedVersion: '0.1.0',
      status: 'no_releases',
    });
    expect(service.openRelease('v0.2.0')).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});
