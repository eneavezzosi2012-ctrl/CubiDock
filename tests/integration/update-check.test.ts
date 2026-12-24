import { describe, expect, it } from 'vitest';
import { checkForUpdates } from '../../src/modules/update-checking/release-check';
import { APP_VERSION } from '../../src/shared/app-info';

describe('GitHub releases update check (real network)', () => {
  it('queries the real official CubiDock releases API and parses the result', async () => {
    const result = await checkForUpdates({ installedVersion: APP_VERSION });
    if (!result.ok) {
      // GitHub allows 60 unauthenticated requests per hour per IP. Treat a
      // rate limit as an honest, expected failure in shared CI environments.
      expect(result.error.code, JSON.stringify(result)).toBe('rate_limited');
      return;
    }
    expect(result.installedVersion).toBe(APP_VERSION);
    expect(['no_releases', 'up_to_date', 'update_available']).toContain(result.status);
    if (result.status !== 'no_releases') {
      expect(result.release.tag).toMatch(/^v?[0-9]+\.[0-9]+\.[0-9]+/);
      expect(result.release.version.length).toBeGreaterThan(0);
    }
  }, 20_000);
});
