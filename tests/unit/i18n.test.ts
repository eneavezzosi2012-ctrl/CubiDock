import { describe, expect, it } from 'vitest';
import { APP_DISCLAIMER, APP_NAME } from '../../src/shared/app-info';
import en from '../../src/renderer/src/i18n/en.json';
import { getLanguage, setLanguage, t } from '../../src/renderer/src/i18n';

const NAV_LABELS = [
  'Dashboard',
  'My Servers',
  'Create Server',
  'Backups',
  'Networking',
  'Settings',
  'Partners',
  'About CubiDock',
];

describe('i18n dictionary', () => {
  it('contains the exact 8 sidebar labels', () => {
    expect([
      en.nav.dashboard,
      en.nav.servers,
      en.nav.createServer,
      en.nav.backups,
      en.nav.networking,
      en.nav.settings,
      en.nav.partners,
      en.nav.about,
    ]).toEqual(NAV_LABELS);
  });

  it('keeps the required disclaimer verbatim and matching app-info', () => {
    expect(en.pages.about.disclaimer).toBe(APP_DISCLAIMER);
    expect(en.app.name).toBe(APP_NAME);
  });

  it('has non-empty placeholder and settings text', () => {
    expect(en.pages.dashboard.notAvailable).toContain('not available yet');
    expect(en.pages.partners.empty.length).toBeGreaterThan(0);
    expect(en.settings.saved.length).toBeGreaterThan(0);
    expect(Object.keys(en.settings.sections)).toHaveLength(7);
  });

  it('resolves keys and interpolates parameters', () => {
    expect(t('nav.dashboard')).toBe('Dashboard');
    expect(t('pages.about.version', { version: '1.2.3' })).toBe('Version 1.2.3');
    expect(t('settings.recovery.message', { path: '/tmp/x.json' })).toBe(
      'CubiDock loaded safe defaults. The previous file was kept at: /tmp/x.json',
    );
    expect(t('pages.about.version', { other: 'x' })).toBe('Version {version}');
  });

  it('falls back safely for unknown keys and unknown languages', () => {
    expect(t('missing.key')).toBe('missing.key');
    expect(getLanguage()).toBe('en');
    setLanguage('fr');
    expect(getLanguage()).toBe('en');
    setLanguage('en');
    expect(t('nav.settings')).toBe('Settings');
  });
});
