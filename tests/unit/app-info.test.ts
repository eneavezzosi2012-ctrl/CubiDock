import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  APP_DISCLAIMER,
  APP_NAME,
  APP_VERSION,
  M1_STATUS_MESSAGE,
} from '../../src/shared/app-info';

const REQUIRED_DISCLAIMER =
  'CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.';

describe('app-info constants', () => {
  it('uses the CubiDock app name', () => {
    expect(APP_NAME).toBe('CubiDock');
  });

  it('matches the package.json version', () => {
    const packageJson = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { version: string };
    expect(APP_VERSION).toBe(packageJson.version);
  });

  it('uses the required disclaimer verbatim', () => {
    expect(APP_DISCLAIMER).toBe(REQUIRED_DISCLAIMER);
  });

  it('shows an honest M1 skeleton message', () => {
    expect(M1_STATUS_MESSAGE.length).toBeGreaterThan(0);
  });
});
