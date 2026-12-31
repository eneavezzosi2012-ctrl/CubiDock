import { describe, expect, it } from 'vitest';
import { APP_DISCLAIMER, APP_NAME } from '../../src/shared/app-info';
import {
  BEDROCK_SERVER_NAME_MAX_LENGTH,
  BEDROCK_WORLD_NAME_MAX_LENGTH,
} from '../../src/shared/bedrock';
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

  it('has honest deferred settings text and no stale page placeholders', () => {
    expect(en.pages.partners.empty.length).toBeGreaterThan(0);
    expect(en.settings.notifications.notAvailable).toContain('not available yet');
    expect(en.settings.logRetention.notAvailable).toContain('not available yet');
    expect(en.settings.saved.length).toBeGreaterThan(0);
    expect(Object.keys(en.settings.sections)).toHaveLength(7);
    expect('notAvailable' in en.pages.dashboard).toBe(false);
    expect('notAvailable' in en.pages.servers).toBe(false);
    expect('notAvailable' in en.pages.createServer).toBe(false);
    expect('notAvailable' in en.pages.backups).toBe(false);
  });

  it('states the real Bedrock name limits in validation messages', () => {
    const wizard = en.createServer.bedrock.config.errors;
    const config = en.serverDetail.config.bedrockErrors;
    expect(wizard.worldName).toContain(`1-${String(BEDROCK_WORLD_NAME_MAX_LENGTH)}`);
    expect(wizard.serverName).toContain(`1-${String(BEDROCK_SERVER_NAME_MAX_LENGTH)}`);
    expect(config.worldName).toContain(`1-${String(BEDROCK_WORLD_NAME_MAX_LENGTH)}`);
    expect(config.serverName).toContain(`1-${String(BEDROCK_SERVER_NAME_MAX_LENGTH)}`);
  });

  it('names the Playit daemon file and maps the wrong-binary error', () => {
    expect(en.networking.agent.binaryHelp).toContain('Show all assets');
    expect(en.networking.agent.binaryHelp).toContain('playitd-windows-x86_64-signed.exe');
    expect(en.networking.agent.binaryHelp).toContain("with the 'd'");
    expect(en.networking.agent.binaryHelp).toContain('playit-windows-x86_64-signed.exe');
    expect(en.networking.agent.binaryHelp).toContain("without the 'd'");
    expect(en.networking.agent.errors.wrong_binary).toContain('playitd-windows-x86_64-signed.exe');
    expect(en.networking.agent.errors.daemon_error).toContain('playitd-windows-x86_64-signed.exe');
    expect(en.networking.links.releases).toContain('GitHub');
    expect(en.createServer.config.errors.worldName).toContain('1-64');
    expect(en.serverDetail.config.errors.worldName).toContain('spaces');
  });

  it('explains the click-only Playit login link and maps claim errors', () => {
    expect(en.networking.agent.openLogin).toBe('Open Playit login link');
    expect(en.networking.agent.loginPending).toContain('click the button');
    expect(en.networking.agent.errors.claim_offline.length).toBeGreaterThan(0);
    expect(en.networking.agent.errors.claim_timeout.length).toBeGreaterThan(0);
    expect(en.networking.agent.errors.claim_rejected.length).toBeGreaterThan(0);
    expect(en.networking.agent.errors.claim_invalid_data.length).toBeGreaterThan(0);
    expect(en.networking.agent.errors.claim_failed.length).toBeGreaterThan(0);
  });

  it('has the Store-managed update message and no GitHub release text in it', () => {
    expect(en.update.storeManaged).toBe('Updates are managed by Microsoft Store');
    expect(en.update.storeManaged).not.toContain('http');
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
