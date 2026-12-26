import path from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, launchCubidock, makeConfigRoot, removeDir } from './helpers';

let configRoot = '';

test.beforeEach(async () => {
  configRoot = await makeConfigRoot();
});

test.afterEach(async () => {
  await removeDir(configRoot);
});

test('wizard walks through edition, version, configuration and installation steps with validation and EULA gate', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Create Server', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'Create Server' })).toBeVisible();

    // Step 1: Edition.
    await expect(window.getByRole('heading', { level: 2, name: 'Choose edition' })).toBeVisible();
    await expect(window.getByRole('radio', { name: /Minecraft Java Edition/ })).toBeChecked();
    const bedrock = window.getByRole('radio', { name: /Minecraft Bedrock Dedicated Server/ });
    await expect(bedrock).toBeDisabled();
    await expect(
      window.getByText(
        'Bedrock on Linux is planned for P2. It is not available in this version of CubiDock.',
      ),
    ).toBeVisible();
    await window.getByRole('button', { name: 'Next' }).click();

    // Step 2: Version (real official manifest).
    await expect(window.getByRole('heading', { level: 2, name: 'Choose version' })).toBeVisible();
    const versionSelect = window.getByLabel('Minecraft version');
    await expect(versionSelect).toBeVisible({ timeout: 20_000 });
    const selectedVersion = await versionSelect.inputValue();
    expect(selectedVersion.length).toBeGreaterThan(0);
    const selectedOptionText = await versionSelect.locator('option:checked').textContent();
    expect(selectedOptionText).toContain('Latest stable');
    await expect(window.getByTestId('latest-version-badge')).toContainText(selectedVersion);
    const optionCount = await versionSelect.locator('option').count();
    expect(optionCount).toBeGreaterThan(10);

    // Version changes can be selected again; latest stays available.
    await versionSelect.selectOption(selectedVersion);
    await window.getByRole('button', { name: 'Next' }).click();

    // Step 3: Configuration validation.
    await expect(window.getByRole('heading', { level: 2, name: 'Configure server' })).toBeVisible();
    const directoryInput = window.getByLabel('Installation directory');
    await expect(directoryInput).toHaveValue(/CubiDock/);
    await expect(window.getByLabel('Max RAM (MB)')).toHaveValue('2048');
    await expect(window.getByLabel('Server port')).toHaveValue('25565');
    await expect(window.getByLabel('World name')).toHaveValue('world');
    await expect(window.getByLabel('Online mode')).toBeChecked();
    await expect(
      window.getByText(
        'Verifies official Minecraft accounts. Uncheck this for offline or local play without account verification (online-mode=false).',
      ),
    ).toBeVisible();

    await window.getByLabel('Server name').fill('Wizard Test');
    await directoryInput.fill('relative/path');
    await window.getByLabel('Server port').fill('0');
    await window.getByLabel('World name').fill('CON');
    await window.getByRole('button', { name: 'Next' }).click();

    await expect(window.getByText('Enter an absolute path. Do not include control characters.')).toBeVisible();
    await expect(window.getByText('Enter a whole number between 1 and 65535.')).toBeVisible();
    await expect(
      window.getByText(/Do not use path separators or reserved Windows names/),
    ).toBeVisible();
    await expect(window.getByRole('heading', { level: 2, name: 'Configure server' })).toBeVisible();

    const serverDir = path.join(configRoot, 'servers', 'wizard-test');
    await directoryInput.fill(serverDir);
    await window.getByLabel('Server port').fill('25566');
    await window.getByLabel('World name').fill('world');
    await window.getByRole('button', { name: 'Next' }).click();

    // Step 4: Installation (Java detection, compatibility, explicit EULA gate).
    await expect(window.getByRole('heading', { level: 2, name: 'Installation' })).toBeVisible();
    await expect(window.getByRole('heading', { level: 3, name: 'Java runtime' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(window.getByText(/This Minecraft version requires Java \d+\./)).toBeVisible();
    const javaRadios = window.getByRole('radio', { name: /Java \d+/ });
    await expect(javaRadios.first()).toBeVisible();
    await expect(window.getByRole('button', { name: 'Browse for java executable…' })).toBeVisible();
    await expect(window.getByRole('button', { name: 'Open the Minecraft EULA' })).toBeVisible();

    const installButton = window.getByRole('button', { name: 'Install server' });
    await expect(installButton).toBeDisabled();
    const eulaCheckbox = window.getByLabel('I have read and agree to the Minecraft EULA');
    await expect(eulaCheckbox).not.toBeChecked();
    await eulaCheckbox.check();
    await expect(installButton).toBeEnabled();

    // EULA checkbox can be unchecked again; install stays blocked.
    await eulaCheckbox.uncheck();
    await expect(installButton).toBeDisabled();

    // Going back keeps the configuration values.
    await window.getByRole('button', { name: 'Back' }).click();
    await expect(window.getByRole('heading', { level: 2, name: 'Configure server' })).toBeVisible();
    await expect(window.getByLabel('Server name')).toHaveValue('Wizard Test');
    await expect(directoryInput).toHaveValue(serverDir);

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('changing the version after visiting Installation reloads the new version details and Java requirement', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Create Server', exact: true }).click();
    await window.getByRole('button', { name: 'Next' }).click();

    const versionSelect = window.getByLabel('Minecraft version');
    await expect(versionSelect).toBeVisible({ timeout: 20_000 });
    expect(await versionSelect.inputValue()).not.toBe('1.21.1');
    await window.getByRole('button', { name: 'Next' }).click();

    await expect(window.getByRole('heading', { level: 2, name: 'Configure server' })).toBeVisible();
    await window.getByLabel('Server name').fill('Version Change');
    await window
      .getByLabel('Installation directory')
      .fill(path.join(configRoot, 'servers', 'version-change'));
    await window.getByRole('button', { name: 'Next' }).click();

    await expect(window.getByRole('heading', { level: 2, name: 'Installation' })).toBeVisible();
    await expect(window.getByText('This Minecraft version requires Java 25.')).toBeVisible({
      timeout: 20_000,
    });

    await window.getByRole('button', { name: 'Back' }).click();
    await expect(window.getByRole('heading', { level: 2, name: 'Configure server' })).toBeVisible();
    await window.getByRole('button', { name: 'Back' }).click();
    await expect(window.getByRole('heading', { level: 2, name: 'Choose version' })).toBeVisible();

    await versionSelect.selectOption('1.21.1');
    await window.getByRole('button', { name: 'Next' }).click();
    await expect(window.getByRole('heading', { level: 2, name: 'Configure server' })).toBeVisible();
    await window.getByRole('button', { name: 'Next' }).click();

    await expect(window.getByRole('heading', { level: 2, name: 'Installation' })).toBeVisible();
    await expect(window.getByText('This Minecraft version requires Java 21.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(window.getByText('This Minecraft version requires Java 25.')).toHaveCount(0);
    await expect(window.getByRole('heading', { level: 3, name: 'Java runtime' })).toBeVisible();

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('shows a clear non-network message when a release has no official server download', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Create Server', exact: true }).click();
    await window.getByRole('button', { name: 'Next' }).click();

    const versionSelect = window.getByLabel('Minecraft version');
    await expect(versionSelect).toBeVisible({ timeout: 20_000 });
    await versionSelect.selectOption('1.2.4');
    await window.getByRole('button', { name: 'Next' }).click();

    await expect(window.getByRole('heading', { level: 2, name: 'Configure server' })).toBeVisible();
    await window.getByLabel('Server name').fill('Old Release');
    await window
      .getByLabel('Installation directory')
      .fill(path.join(configRoot, 'servers', 'old-release'));
    await window.getByRole('button', { name: 'Next' }).click();

    await expect(window.getByRole('heading', { level: 2, name: 'Installation' })).toBeVisible();
    await expect(
      window.getByText(
        'This Minecraft version has no official server download. Choose another version.',
      ),
    ).toBeVisible({ timeout: 20_000 });
    await expect(window.getByText(/Check your internet connection/i)).toHaveCount(0);
    await expect(window.getByRole('button', { name: 'Retry' })).toBeVisible();

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
