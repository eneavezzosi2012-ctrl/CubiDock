import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  appRoot,
  closeApp,
  launchCubidock,
  makeConfigRoot,
  removeDir,
  REQUIRED_DISCLAIMER,
  STRICT_CSP,
} from './helpers';

const packageJson = JSON.parse(readFileSync(path.join(appRoot, 'package.json'), 'utf8')) as {
  version: string;
};

let configRoot = '';

test.beforeEach(async () => {
  configRoot = await makeConfigRoot();
});

test.afterEach(async () => {
  await removeDir(configRoot);
});

test('sidebar routes, real pages, About/Partners and security baseline', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    await expect(window).toHaveTitle('CubiDock');

    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await expect(nav.getByRole('link')).toHaveText([
      'Dashboard',
      'My Servers',
      'Create Server',
      'Backups',
      'Networking',
      'Settings',
      'Partners',
      'About CubiDock',
    ]);

    const main = window.locator('#main-content');

    // Default route is Dashboard with real counts (zero servers in isolated config).
    await expect(window.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
    await expect(window.getByTestId('dashboard-version')).toHaveText(
      `Version ${packageJson.version}`,
    );
    await expect(window.getByTestId('dashboard-total')).toHaveText('0');
    await expect(window.getByTestId('dashboard-running')).toHaveText('0');
    await expect(window.getByTestId('dashboard-stopped')).toHaveText('0');
    await expect(window.getByTestId('dashboard-crashed')).toHaveCount(0);
    await expect(
      window.getByText('No servers yet. Create your first server to see it here.'),
    ).toBeVisible();

    // My Servers shows an honest empty state.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await expect.poll(() => window.url()).toContain('#/servers');
    await expect(window.getByRole('heading', { level: 1, name: 'My Servers' })).toBeVisible();
    await expect(window.getByText('No servers yet.')).toBeVisible();
    await expect(nav.getByRole('link', { name: 'My Servers', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Backups is a real page now; with zero servers it shows an honest empty state.
    const backupsLink = nav.getByRole('link', { name: 'Backups', exact: true });
    await backupsLink.click();
    await expect.poll(() => window.url()).toContain('#/backups');
    await expect(window.getByRole('heading', { level: 1, name: 'Backups' })).toBeVisible();
    await expect(
      window.getByText('No servers yet. Create a server before you can create backups.'),
    ).toBeVisible();
    await expect(backupsLink).toHaveAttribute('aria-current', 'page');
    await expect(window.getByText('not available yet', { exact: false })).toHaveCount(0);

    // Networking is a real page now. On Linux it shows the guided Playit setup
    // explanation with allowlisted official links and no managed start controls.
    const networkingLink = nav.getByRole('link', { name: 'Networking', exact: true });
    await networkingLink.click();
    await expect.poll(() => window.url()).toContain('#/networking');
    await expect(window.getByRole('heading', { level: 1, name: 'Networking' })).toBeVisible();
    await expect(networkingLink).toHaveAttribute('aria-current', 'page');
    await expect(window.getByTestId('networking-no-admin-note')).toBeVisible();
    await expect(window.getByTestId('networking-agent')).toContainText('Guided setup');
    await expect(window.getByTestId('networking-start')).toHaveCount(0);
    await expect(window.getByTestId('networking-link-playitTunnels')).toBeVisible();
    await expect(window.getByTestId('networking-link-playitBedrockGuide')).toBeVisible();
    await expect(window.getByText('not available yet', { exact: false })).toHaveCount(0);

    // Create Server route shows the real wizard (step 1: Edition).
    const createLink = nav.getByRole('link', { name: 'Create Server', exact: true });
    await createLink.click();
    await expect.poll(() => window.url()).toContain('#/create-server');
    await expect(window.getByRole('heading', { level: 1, name: 'Create Server' })).toBeVisible();
    await expect(window.getByRole('heading', { level: 2, name: 'Choose edition' })).toBeVisible();
    await expect(
      window.getByText(
        'Bedrock on Linux is planned for P2. It is not available in this version of CubiDock.',
      ),
    ).toBeVisible();
    await expect(createLink).toHaveAttribute('aria-current', 'page');
    await expect(window.getByText('Server creation is not available yet', { exact: false })).toHaveCount(0);

    // Settings route works and renders real controls.
    await nav.getByRole('link', { name: 'Settings', exact: true }).click();
    await expect.poll(() => window.url()).toContain('#/settings');
    await expect(window.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    // Partners: neutral empty state, no links/images/content.
    await nav.getByRole('link', { name: 'Partners', exact: true }).click();
    await expect.poll(() => window.url()).toContain('#/partners');
    await expect(window.getByRole('heading', { level: 1, name: 'Partners' })).toBeVisible();
    await expect(window.getByText('No partners yet.')).toBeVisible();
    expect(await main.locator('a, button, input, select, textarea, img').count()).toBe(0);

    // About: version and exact disclaimer.
    await nav.getByRole('link', { name: 'About CubiDock', exact: true }).click();
    await expect.poll(() => window.url()).toContain('#/about');
    await expect(window.getByRole('heading', { level: 1, name: 'About CubiDock' })).toBeVisible();
    await expect(window.getByText(`Version ${packageJson.version}`, { exact: true })).toBeVisible();
    await expect(window.getByText(REQUIRED_DISCLAIMER, { exact: true })).toBeVisible();
    await expect(window.getByTestId('update-panel')).toBeVisible();
    await expect(window.getByTestId('update-check')).toBeEnabled();
    // Manual check only: no result is present before the user clicks.
    await expect(window.getByTestId('update-result')).toHaveCount(0);

    // Unknown hash falls back to Dashboard.
    await window.evaluate(() => {
      globalThis.location.hash = '#/does-not-exist';
    });
    await expect(window.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();

    const security = await window.evaluate(() => {
      const probe = globalThis as unknown as {
        require?: unknown;
        process?: unknown;
        cubidock?: Record<string, Record<string, unknown>>;
      };
      const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
      return {
        requireType: typeof probe.require,
        processType: typeof probe.process,
        cubidockKeys: Object.keys(probe.cubidock ?? {}).sort(),
        environmentKeys: Object.keys(probe.cubidock?.environment ?? {}).sort(),
        settingsKeys: Object.keys(probe.cubidock?.settings ?? {}).sort(),
        dialogKeys: Object.keys(probe.cubidock?.dialog ?? {}).sort(),
        versionsKeys: Object.keys(probe.cubidock?.versions ?? {}).sort(),
        javaKeys: Object.keys(probe.cubidock?.java ?? {}).sort(),
        serversKeys: Object.keys(probe.cubidock?.servers ?? {}).sort(),
        filesKeys: Object.keys(probe.cubidock?.files ?? {}).sort(),
        configKeys: Object.keys(probe.cubidock?.config ?? {}).sort(),
        linksKeys: Object.keys(probe.cubidock?.links ?? {}).sort(),
        backupsKeys: Object.keys(probe.cubidock?.backups ?? {}).sort(),
        monitoringKeys: Object.keys(probe.cubidock?.monitoring ?? {}).sort(),
        activityKeys: Object.keys(probe.cubidock?.activity ?? {}).sort(),
        networkingKeys: Object.keys(probe.cubidock?.networking ?? {}).sort(),
        updateKeys: Object.keys(probe.cubidock?.update ?? {}).sort(),
        csp: meta?.getAttribute('content') ?? '',
        lang: document.documentElement.lang,
        theme: document.documentElement.dataset.theme ?? '',
      };
    });
    expect(security.requireType).toBe('undefined');
    expect(security.processType).toBe('undefined');
    expect(security.cubidockKeys).toEqual([
      'activity',
      'backups',
      'bedrock',
      'config',
      'dialog',
      'environment',
      'files',
      'java',
      'links',
      'monitoring',
      'networking',
      'servers',
      'settings',
      'update',
      'versions',
    ]);
    expect(security.environmentKeys).toEqual(['get']);
    expect(security.settingsKeys).toEqual(['get', 'update']);
    expect(security.dialogKeys).toEqual(['selectDirectory', 'selectFile']);
    expect(security.versionsKeys).toEqual(['details', 'list']);
    expect(security.javaKeys).toEqual(['detect', 'validate']);
    expect(security.serversKeys).toEqual([
      'consoleHistory',
      'delete',
      'exportConsole',
      'install',
      'list',
      'onConsoleLine',
      'onInstallProgress',
      'onStatusChanged',
      'openDirectory',
      'restart',
      'sendCommand',
      'start',
      'stop',
    ]);
    expect(security.filesKeys).toEqual(['delete', 'list', 'read', 'save']);
    expect(security.configKeys).toEqual(['get', 'save']);
    expect(security.linksKeys).toEqual(['open']);
    expect(security.backupsKeys).toEqual(['create', 'delete', 'list', 'restore']);
    expect(security.monitoringKeys).toEqual(['get', 'onSnapshot']);
    expect(security.activityKeys).toEqual(['list', 'onChanged']);
    expect(security.networkingKeys).toEqual([
      'configureBinary',
      'connectionInfo',
      'onStatusChanged',
      'openLogin',
      'start',
      'status',
      'stop',
    ]);
    expect(security.updateKeys).toEqual(['check', 'openRelease']);
    expect(security.csp).toBe(STRICT_CSP);
    expect(security.lang).toBe('en');
    expect(security.theme).toBe('light');

    const windowClosed = window.waitForEvent('close');
    await window.close();
    await windowClosed;
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
