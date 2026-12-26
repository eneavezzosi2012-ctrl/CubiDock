import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  appRoot,
  closeApp,
  launchCubidock,
  makeConfigRoot,
  removeDir,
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

test('networking guided setup on Linux and manual update check on About', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Networking', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'Networking' })).toBeVisible();
    await expect(window.getByTestId('networking-no-admin-note')).toContainText(
      'never changes router or firewall settings',
    );

    // Linux is a guided-only platform: transparent setup explanation and
    // allowlisted official links, with no managed agent controls.
    await expect(window.getByTestId('networking-agent')).toContainText(
      'Guided setup (automatic agent control is Windows-only)',
    );
    await expect(window.getByTestId('networking-agent')).toContainText('WaterdogPE');
    await expect(window.getByTestId('networking-start')).toHaveCount(0);
    await expect(window.getByTestId('networking-stop')).toHaveCount(0);
    await expect(window.getByTestId('networking-select-binary')).toHaveCount(0);
    for (const linkId of [
      'playitTunnels',
      'playitDownload',
      'playitReleases',
      'playitJavaGuide',
      'playitBedrockGuide',
      'playitTerms',
    ]) {
      await expect(window.getByTestId(`networking-link-${linkId}`)).toBeVisible();
    }
    await expect(window.getByText('Minecraft Java Edition (TCP)')).toBeVisible();
    await expect(window.getByText('Minecraft Bedrock (UDP / NetherNet)')).toBeVisible();
    await expect(
      window.getByText('Bedrock Dedicated Server cannot connect to Playit directly.', {
        exact: false,
      }),
    ).toContainText('19142');
    await expect(
      window.getByText('never requests administrator rights', { exact: false }),
    ).toBeVisible();

    await nav.getByRole('link', { name: 'About CubiDock', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'About CubiDock' })).toBeVisible();
    await expect(window.getByTestId('update-panel')).toBeVisible();
    await expect(window.getByTestId('update-installed')).toHaveText(
      `Installed version: ${packageJson.version}`,
    );
    await expect(window.getByTestId('update-panel')).toContainText(
      'never downloads or installs updates automatically',
    );
    await expect(window.getByTestId('update-check')).toBeEnabled();
    // The check runs only on click: no network call or result at startup.
    await expect(window.getByTestId('update-result')).toHaveCount(0);

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
