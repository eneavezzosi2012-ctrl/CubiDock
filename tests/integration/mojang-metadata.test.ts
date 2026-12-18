import { describe, expect, it } from 'vitest';
import {
  fetchVersionDetails,
  fetchVersionManifest,
} from '../../src/modules/server-management/mojang-metadata';

describe('official Mojang metadata (real network)', () => {
  it('fetches the real manifest and the latest release details', async () => {
    const manifest = await fetchVersionManifest();
    expect(manifest.ok, JSON.stringify(manifest)).toBe(true);
    if (!manifest.ok) {
      return;
    }
    expect(manifest.value.versions.length).toBeGreaterThan(0);
    expect(manifest.value.versions.every((v) => v.type === 'release')).toBe(true);
    const latest = manifest.value.versions.find((v) => v.isLatestRelease);
    expect(latest).toBeDefined();
    if (latest === undefined) {
      return;
    }
    expect(latest.id).toBe(manifest.value.latestRelease);

    const details = await fetchVersionDetails(latest);
    expect(details.ok, JSON.stringify(details)).toBe(true);
    if (!details.ok) {
      return;
    }
    expect(details.value.id).toBe(latest.id);
    expect(details.value.serverDownload.sha1).toMatch(/^[0-9a-f]{40}$/);
    expect(details.value.serverDownload.size).toBeGreaterThan(0);
    expect(details.value.serverDownload.url.startsWith('https://piston-data.mojang.com/')).toBe(true);
    expect(details.value.requiredJavaMajor).not.toBeNull();
  });
});
