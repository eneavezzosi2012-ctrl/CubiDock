import { describe, expect, it } from 'vitest';
import {
  fetchVersionDetails,
  fetchVersionManifest,
  isAllowedDownloadUrl,
  isAllowedMetadataUrl,
  parseVersionDetails,
  parseVersionManifest,
  VERSION_MANIFEST_URL,
  type FetchLike,
  type FetchResponseLike,
  type MinecraftVersionSummary,
} from '../../src/modules/server-management/mojang-metadata';
import { sha1Hex } from '../../src/modules/server-management/hash';

const VALID_SHA1 = '2e78ccd27d8b41f8450ba452a9d47689ee544578';
const SERVER_SHA1 = '20079a472e74225dc17f924ae69eb7710b372f58';

const MANIFEST = {
  latest: { release: '26.4.1', snapshot: '26.4.1' },
  versions: [
    {
      id: '26.4.1',
      type: 'release',
      url: 'https://piston-meta.mojang.com/v1/packages/2e78ccd27d8b41f8450ba452a9d47689ee544578/26.4.1.json',
      time: '2026-12-17T14:42:22+00:00',
      releaseTime: '2026-12-17T14:36:40+00:00',
      sha1: VALID_SHA1,
      complianceLevel: 1,
    },
    {
      id: '26.4.1-snapshot',
      type: 'snapshot',
      url: 'https://piston-meta.mojang.com/v1/packages/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/snapshot.json',
      time: '2026-12-17T14:42:22+00:00',
      releaseTime: '2026-12-17T14:36:40+00:00',
      sha1: VALID_SHA1,
      complianceLevel: 1,
    },
    {
      id: '1.21.4',
      type: 'release',
      url: 'https://piston-meta.mojang.com/v1/packages/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb/1.21.4.json',
      time: '2024-12-03T10:00:00+00:00',
      releaseTime: '2024-12-03T09:00:00+00:00',
      sha1: VALID_SHA1,
      complianceLevel: 1,
    },
  ],
};

const VERSION_JSON = {
  id: '26.4.1',
  type: 'release',
  javaVersion: { component: 'java-runtime-epsilon', majorVersion: 25 },
  downloads: {
    client: {
      sha1: 'c51ee711a01fe08367403248f57ab6be85b372ac',
      size: 42629497,
      url: 'https://piston-data.mojang.com/v1/objects/c51ee711a01fe08367403248f57ab6be85b372ac/client.jar',
    },
    server: {
      sha1: SERVER_SHA1,
      size: 64187408,
      url: `https://piston-data.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
    },
  },
};

function jsonResponse(body: unknown, status = 200): FetchResponseLike {
  const bytes = Buffer.from(typeof body === 'string' ? body : JSON.stringify(body), 'utf8');
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name.toLowerCase() === 'content-length' ? String(bytes.length) : null) },
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}

function makeVersion(): MinecraftVersionSummary {
  const manifest = parseVersionManifest(MANIFEST);
  if (manifest === null) {
    throw new Error('fixture manifest invalid');
  }
  const first = manifest.versions[0];
  if (first === undefined) {
    throw new Error('fixture has no versions');
  }
  return first;
}

describe('URL allowlists', () => {
  it('allows only official HTTPS hosts without credentials or custom ports', () => {
    expect(isAllowedMetadataUrl(VERSION_MANIFEST_URL)).toBe(true);
    expect(isAllowedDownloadUrl(`https://piston-data.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`)).toBe(true);
    expect(
      isAllowedDownloadUrl(
        `https://launcher.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
      ),
    ).toBe(true);
    expect(isAllowedMetadataUrl('http://piston-meta.mojang.com/mc/game/version_manifest_v2.json')).toBe(false);
    expect(isAllowedMetadataUrl('https://piston-meta.mojang.com.evil.com/x.json')).toBe(false);
    expect(isAllowedMetadataUrl('https://piston-meta.mojang.com:8443/x.json')).toBe(false);
    expect(isAllowedMetadataUrl('https://user:pass@piston-meta.mojang.com/x.json')).toBe(false);
    expect(isAllowedMetadataUrl('https://piston-data.mojang.com/v1/objects/x/server.jar')).toBe(false);
    expect(isAllowedDownloadUrl('https://piston-meta.mojang.com/x.json')).toBe(false);
    expect(isAllowedDownloadUrl('https://example.com/server.jar')).toBe(false);
    expect(isAllowedDownloadUrl('not a url')).toBe(false);
  });
});

describe('parseVersionManifest', () => {
  it('returns only release versions and marks the latest stable release', () => {
    const manifest = parseVersionManifest(MANIFEST);
    expect(manifest).not.toBeNull();
    expect(manifest?.latestRelease).toBe('26.4.1');
    expect(manifest?.versions.map((v) => v.id)).toEqual(['26.4.1', '1.21.4']);
    expect(manifest?.versions[0]?.isLatestRelease).toBe(true);
    expect(manifest?.versions[1]?.isLatestRelease).toBe(false);
    expect(manifest?.versions.every((v) => v.type === 'release')).toBe(true);
  });

  it('rejects malformed manifests and invalid release entries', () => {
    expect(parseVersionManifest(null)).toBeNull();
    expect(parseVersionManifest({ latest: {}, versions: [] })).toBeNull();
    expect(parseVersionManifest({ latest: { release: '26.4.1' }, versions: 'nope' })).toBeNull();
    expect(
      parseVersionManifest({
        latest: { release: 'missing' },
        versions: [MANIFEST.versions[0]],
      }),
    ).toBeNull();
    const badUrl = {
      ...MANIFEST,
      versions: [{ ...MANIFEST.versions[0], url: 'https://example.com/26.4.1.json' }],
    };
    expect(parseVersionManifest(badUrl)).toBeNull();
    const badHash = {
      ...MANIFEST,
      versions: [{ ...MANIFEST.versions[0], sha1: 'not-a-sha1' }],
    };
    expect(parseVersionManifest(badHash)).toBeNull();
    const badId = {
      ...MANIFEST,
      versions: [{ ...MANIFEST.versions[0], id: '../26.4.1' }],
    };
    expect(parseVersionManifest(badId)).toBeNull();
  });
});

describe('parseVersionDetails', () => {
  it('extracts the server download and required Java major', () => {
    expect(parseVersionDetails(VERSION_JSON, '26.4.1')).toEqual({
      id: '26.4.1',
      versionType: 'release',
      requiredJavaMajor: 25,
      serverDownload: {
        url: `https://piston-data.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
        sha1: SERVER_SHA1,
        size: 64187408,
      },
    });
  });

  it('accepts launcher.mojang.com server downloads for older releases', () => {
    const oldVersion = {
      ...VERSION_JSON,
      id: '1.8.9',
      downloads: {
        server: {
          sha1: SERVER_SHA1,
          size: 12345678,
          url: `https://launcher.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
        },
      },
    };
    expect(parseVersionDetails(oldVersion, '1.8.9')).toEqual({
      id: '1.8.9',
      versionType: 'release',
      requiredJavaMajor: 25,
      serverDownload: {
        url: `https://launcher.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
        sha1: SERVER_SHA1,
        size: 12345678,
      },
    });
  });

  it('allows missing javaVersion and rejects invalid metadata', () => {
    const noJava = { ...VERSION_JSON, javaVersion: undefined };
    expect(parseVersionDetails(noJava, '26.4.1')?.requiredJavaMajor).toBeNull();
    expect(parseVersionDetails(VERSION_JSON, '1.21.4')).toBeNull();
    expect(parseVersionDetails({ ...VERSION_JSON, type: 'snapshot' }, '26.4.1')).toBeNull();
    expect(
      parseVersionDetails(
        {
          ...VERSION_JSON,
          downloads: {
            server: { ...VERSION_JSON.downloads.server, url: 'https://example.com/server.jar' },
          },
        },
        '26.4.1',
      ),
    ).toBeNull();
    expect(
      parseVersionDetails(
        {
          ...VERSION_JSON,
          downloads: { server: { ...VERSION_JSON.downloads.server, size: 0 } },
        },
        '26.4.1',
      ),
    ).toBeNull();
    expect(
      parseVersionDetails({ ...VERSION_JSON, javaVersion: { majorVersion: 0 } }, '26.4.1'),
    ).toBeNull();
    expect(parseVersionDetails(null, '26.4.1')).toBeNull();
  });
});

describe('fetchVersionManifest', () => {
  it('fetches and parses the manifest', async () => {
    const calls: string[] = [];
    const fetchFn: FetchLike = async (url) => {
      calls.push(url);
      return jsonResponse(MANIFEST);
    };
    const result = await fetchVersionManifest({ fetchFn });
    expect(result.ok).toBe(true);
    expect(calls).toEqual([VERSION_MANIFEST_URL]);
    if (result.ok) {
      expect(result.value.versions).toHaveLength(2);
    }
  });

  it('returns clear errors for HTTP, network, timeout and invalid JSON', async () => {
    const http = await fetchVersionManifest({ fetchFn: async () => jsonResponse('', 503) });
    expect(http).toMatchObject({ ok: false, error: { code: 'http' } });

    const network = await fetchVersionManifest({
      fetchFn: async () => {
        throw new Error('offline');
      },
    });
    expect(network).toMatchObject({ ok: false, error: { code: 'network' } });

    const timeout = await fetchVersionManifest({
      timeoutMs: 10,
      fetchFn: (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    });
    expect(timeout).toMatchObject({ ok: false, error: { code: 'timeout' } });

    const badJson = await fetchVersionManifest({ fetchFn: async () => jsonResponse('{not json') });
    expect(badJson).toMatchObject({ ok: false, error: { code: 'invalid_data' } });

    const badShape = await fetchVersionManifest({ fetchFn: async () => jsonResponse({ latest: {} }) });
    expect(badShape).toMatchObject({ ok: false, error: { code: 'invalid_data' } });
  });
});

describe('fetchVersionDetails', () => {
  it('verifies the version JSON SHA-1 against the manifest entry', async () => {
    const version = makeVersion();
    const bytes = Buffer.from(JSON.stringify(VERSION_JSON), 'utf8');
    const matching: MinecraftVersionSummary = { ...version, sha1: sha1Hex(bytes) };
    const ok = await fetchVersionDetails(matching, { fetchFn: async () => jsonResponse(VERSION_JSON) });
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.requiredJavaMajor).toBe(25);
      expect(ok.value.serverDownload.sha1).toBe(SERVER_SHA1);
    }

    const mismatch = await fetchVersionDetails(version, {
      fetchFn: async () => jsonResponse(VERSION_JSON),
    });
    expect(mismatch).toMatchObject({ ok: false, error: { code: 'hash_mismatch' } });
  });

  it('rejects non-official URLs before fetching', async () => {
    const version = makeVersion();
    let called = false;
    const result = await fetchVersionDetails(
      { ...version, url: 'https://example.com/26.4.1.json' },
      {
        fetchFn: async () => {
          called = true;
          return jsonResponse(VERSION_JSON);
        },
      },
    );
    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported_host' } });
    expect(called).toBe(false);
  });

  it('accepts launcher.mojang.com server downloads', async () => {
    const version = makeVersion();
    const oldVersion = {
      ...VERSION_JSON,
      downloads: {
        server: {
          ...VERSION_JSON.downloads.server,
          url: `https://launcher.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
        },
      },
    };
    const bytes = Buffer.from(JSON.stringify(oldVersion), 'utf8');
    const matching: MinecraftVersionSummary = { ...version, sha1: sha1Hex(bytes) };
    const result = await fetchVersionDetails(matching, {
      fetchFn: async () => jsonResponse(oldVersion),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.serverDownload.url).toBe(
        `https://launcher.mojang.com/v1/objects/${SERVER_SHA1}/server.jar`,
      );
    }
  });

  it('returns no_server_download when a release has no downloads.server field', async () => {
    const version = makeVersion();
    const noServer = { id: VERSION_JSON.id, type: VERSION_JSON.type };
    const bytes = Buffer.from(JSON.stringify(noServer), 'utf8');
    const matching: MinecraftVersionSummary = { ...version, sha1: sha1Hex(bytes) };
    const result = await fetchVersionDetails(matching, {
      fetchFn: async () => jsonResponse(noServer),
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'no_server_download' } });
  });

  it('returns unsupported_host when the server download URL is not an official host', async () => {
    const version = makeVersion();
    const badHost = {
      ...VERSION_JSON,
      downloads: {
        server: { ...VERSION_JSON.downloads.server, url: 'https://example.com/server.jar' },
      },
    };
    const bytes = Buffer.from(JSON.stringify(badHost), 'utf8');
    const matching: MinecraftVersionSummary = { ...version, sha1: sha1Hex(bytes) };
    const result = await fetchVersionDetails(matching, {
      fetchFn: async () => jsonResponse(badHost),
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported_host' } });
  });
});
