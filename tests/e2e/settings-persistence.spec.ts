import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  closeApp,
  configDirFor,
  getTheme,
  launchCubidock,
  makeConfigRoot,
  openSettingsPage,
  removeDir,
  settingsPathFor,
} from './helpers';

interface StoredSettings {
  schemaVersion: number;
  theme: string;
  defaultServerDirectory: string;
  downloadDirectory: string;
  ram: { minRamMb: number; maxRamMb: number };
  notifications: boolean;
  logRetentionDays: number;
  language: string;
}

let configRoot = '';

test.beforeEach(async () => {
  configRoot = await makeConfigRoot();
});

test.afterEach(async () => {
  await removeDir(configRoot);
});

async function readStoredSettings(): Promise<StoredSettings | null> {
  try {
    const raw = await readFile(settingsPathFor(configRoot), 'utf8');
    return JSON.parse(raw) as StoredSettings;
  } catch {
    return null;
  }
}

test('theme applies immediately and persists across real restarts', async () => {
  let { app, window } = await launchCubidock(configRoot);
  try {
    expect(await getTheme(window)).toBe('light');
    await openSettingsPage(window);
    await expect(window.getByLabel('Light')).toBeChecked();
    await expect(window.getByLabel('Dark')).not.toBeChecked();

    await window.getByLabel('Dark').check();
    await expect.poll(async () => (await readStoredSettings())?.theme ?? null).toBe('dark');
    expect(await getTheme(window)).toBe('dark');
    await expect(window.getByLabel('Dark')).toBeChecked();
    await app.close();

    ({ app, window } = await launchCubidock(configRoot));
    expect(await getTheme(window)).toBe('dark');
    await openSettingsPage(window);
    await expect(window.getByLabel('Dark')).toBeChecked();

    await window.getByLabel('Light').check();
    await expect.poll(async () => (await readStoredSettings())?.theme ?? null).toBe('light');
    expect(await getTheme(window)).toBe('light');
    await app.close();

    ({ app, window } = await launchCubidock(configRoot));
    expect(await getTheme(window)).toBe('light');
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('validates and saves path/numeric fields on commit; auto-saves toggles; invalid values are never persisted', async () => {
  let { app, window } = await launchCubidock(configRoot);
  try {
    await openSettingsPage(window);

    const backButton = window.getByRole('button', { name: 'Browse…' });
    await expect(backButton).toHaveCount(2);
    const languageSelect = window.getByRole('combobox', { name: 'Language' });
    await expect(languageSelect).toHaveValue('en');
    await expect(languageSelect.locator('option')).toHaveText(['English']);

    // Valid directory saved with Enter.
    const serverDirInput = window.getByLabel('Default server directory');
    const serverDir = '/tmp/cubidock-e2e-servers';
    await serverDirInput.fill(serverDir);
    await serverDirInput.press('Enter');
    await expect
      .poll(async () => (await readStoredSettings())?.defaultServerDirectory ?? null)
      .toBe(serverDir);

    // Invalid relative directory shows inline error and leaves the file unchanged.
    await serverDirInput.fill('relative/path');
    await serverDirInput.press('Enter');
    await expect(window.locator('#default-server-directory-error')).toHaveText(
      'Enter an absolute path. Do not include control characters.',
    );
    expect((await readStoredSettings())?.defaultServerDirectory).toBe(serverDir);

    // Restoring a valid directory saves and clears the inline error.
    await serverDirInput.fill(serverDir);
    await serverDirInput.press('Enter');
    await expect(window.locator('#default-server-directory-error')).toHaveCount(0);

    // Valid RAM saved with blur.
    const minRamInput = window.getByLabel('Minimum RAM (MB)');
    const maxRamInput = window.getByLabel('Maximum RAM (MB)');
    await minRamInput.fill('1024');
    await minRamInput.blur();
    await expect.poll(async () => (await readStoredSettings())?.ram.minRamMb ?? null).toBe(1024);

    // Reversed RAM fails validation and does not save.
    await maxRamInput.fill('512');
    await maxRamInput.press('Enter');
    await expect(
      window.getByText('Minimum RAM must not be greater than maximum RAM.'),
    ).toBeVisible();
    expect((await readStoredSettings())?.ram).toEqual({ minRamMb: 1024, maxRamMb: 2048 });

    // Out-of-range RAM fails validation.
    await minRamInput.fill('10');
    await minRamInput.press('Enter');
    await expect(
      window.getByText('Enter whole numbers between 256 and 65536 MB.'),
    ).toBeVisible();
    expect((await readStoredSettings())?.ram).toEqual({ minRamMb: 1024, maxRamMb: 2048 });

    // Fix RAM: saves on blur.
    await minRamInput.fill('1024');
    await maxRamInput.fill('4096');
    await maxRamInput.blur();
    await expect.poll(async () => (await readStoredSettings())?.ram.maxRamMb ?? null).toBe(4096);
    await expect(
      window.getByText('Enter whole numbers between 256 and 65536 MB.'),
    ).toHaveCount(0);

    // Log retention invalid, then valid.
    const retentionInput = window.getByLabel('Keep logs for (days)');
    await retentionInput.fill('0');
    await retentionInput.press('Enter');
    await expect(
      window.getByText('Enter a whole number of days between 1 and 365.'),
    ).toBeVisible();
    expect((await readStoredSettings())?.logRetentionDays).toBe(14);
    await retentionInput.fill('30');
    await retentionInput.press('Enter');
    await expect
      .poll(async () => (await readStoredSettings())?.logRetentionDays ?? null)
      .toBe(30);
    await expect(
      window.getByText('Enter a whole number of days between 1 and 365.'),
    ).toHaveCount(0);

    // Download directory invalid, then valid with blur.
    const downloadDirInput = window.getByLabel('Download directory');
    const previousDownloadDir = (await readStoredSettings())?.downloadDirectory ?? '';
    await downloadDirInput.fill('relative/downloads');
    await downloadDirInput.press('Enter');
    await expect(window.locator('#download-directory-error')).toHaveText(
      'Enter an absolute path. Do not include control characters.',
    );
    expect((await readStoredSettings())?.downloadDirectory).toBe(previousDownloadDir);
    const downloadDir = '/tmp/cubidock-e2e-downloads';
    await downloadDirInput.fill(downloadDir);
    await downloadDirInput.blur();
    await expect
      .poll(async () => (await readStoredSettings())?.downloadDirectory ?? null)
      .toBe(downloadDir);

    // Notifications auto-save on change.
    const notifications = window.getByLabel('Enable desktop notifications');
    await expect(notifications).toBeChecked();
    await notifications.uncheck();
    await expect.poll(async () => (await readStoredSettings())?.notifications ?? null).toBe(false);

    await app.close();

    // Relaunch: all values persisted.
    ({ app, window } = await launchCubidock(configRoot));
    await openSettingsPage(window);
    await expect(window.getByLabel('Default server directory')).toHaveValue(serverDir);
    await expect(window.getByLabel('Download directory')).toHaveValue(downloadDir);
    await expect(window.getByLabel('Minimum RAM (MB)')).toHaveValue('1024');
    await expect(window.getByLabel('Maximum RAM (MB)')).toHaveValue('4096');
    await expect(window.getByLabel('Keep logs for (days)')).toHaveValue('30');
    await expect(window.getByLabel('Enable desktop notifications')).not.toBeChecked();
    await expect(window.getByRole('combobox', { name: 'Language' })).toHaveValue('en');
    await expect(window.getByLabel('Light')).toBeChecked();
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('recovers from corrupted JSON, preserves the original file and shows a notice', async () => {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const original = '{ this is not valid json';
  await writeFile(settingsPathFor(configRoot), original, 'utf8');

  const { app, window } = await launchCubidock(configRoot);
  try {
    expect(await getTheme(window)).toBe('light');
    await openSettingsPage(window);
    await expect(window.getByRole('heading', { name: 'Settings file was corrupted' })).toBeVisible();
    await expect(window.getByRole('status').filter({ hasText: 'settings.corrupt-' })).toBeVisible();

    const entries = await readdir(configDir);
    const backups = entries.filter((name) => name.startsWith('settings.corrupt-'));
    expect(backups).toHaveLength(1);
    expect(entries).not.toContain('settings.json');
    const backupPath = path.join(configDir, backups[0] ?? '');
    expect(await readFile(backupPath, 'utf8')).toBe(original);

    // Changing a setting writes valid defaults + the new value; backup stays intact.
    await window.getByLabel('Dark').check();
    await expect.poll(async () => (await readStoredSettings())?.theme ?? null).toBe('dark');
    const saved = await readStoredSettings();
    expect(saved).toEqual(
      expect.objectContaining({
        schemaVersion: 1,
        theme: 'dark',
        ram: { minRamMb: 512, maxRamMb: 2048 },
        notifications: true,
        logRetentionDays: 14,
        language: 'en',
      }),
    );
    expect(await readFile(backupPath, 'utf8')).toBe(original);
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('recovers from schema-invalid JSON, preserves the file and shows a notice', async () => {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const original = JSON.stringify({ schemaVersion: 1, theme: 'neon' });
  await writeFile(settingsPathFor(configRoot), original, 'utf8');

  const { app, window } = await launchCubidock(configRoot);
  try {
    await openSettingsPage(window);
    await expect(window.getByRole('heading', { name: 'Settings file was corrupted' })).toBeVisible();
    const entries = await readdir(configDir);
    const backups = entries.filter((name) => name.startsWith('settings.corrupt-'));
    expect(backups).toHaveLength(1);
    expect(await readFile(path.join(configDir, backups[0] ?? ''), 'utf8')).toBe(original);
    await expect(window.getByLabel('Light')).toBeChecked();
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
