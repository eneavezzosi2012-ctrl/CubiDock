import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, configDirFor, launchCubidock, makeConfigRoot, removeDir } from './helpers';

const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';

const VALID_PROPERTIES = [
  '#Minecraft server properties',
  '#keep this comment',
  'custom-setting=preserved',
  'server-port=25565',
  'max-players=20',
  'gamemode=survival',
  'difficulty=easy',
  'level-name=world',
  'motd=A Minecraft Server',
  'online-mode=true',
  'pvp=true',
  'view-distance=10',
  'white-list=false',
  '',
].join('\n');

const configRoots: string[] = [];
const dataDirs: string[] = [];

async function makeDataDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-config-'));
  dataDirs.push(dir);
  return dir;
}

async function writeRegistry(configRoot: string, serverDir: string): Promise<void> {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const record = {
    id: SERVER_ID,
    name: 'Config Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory: serverDir,
    javaExecutablePath: '/usr/bin/java',
    ramMinMb: 256,
    ramMaxMb: 256,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'world',
    port: 25565,
    motd: 'A Minecraft Server',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
  };
  await writeFile(
    path.join(configDir, 'servers.json'),
    JSON.stringify({ schemaVersion: 1, servers: [record] }),
    'utf8',
  );
}

test.afterEach(async () => {
  while (configRoots.length > 0) {
    const root = configRoots.pop();
    if (root !== undefined) {
      await removeDir(root);
    }
  }
  while (dataDirs.length > 0) {
    const dir = dataDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

test('config editor validates fields, saves preserving comments and unknown keys, detects invalid files and blocks save', async () => {
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const serverDir = await makeDataDir();
  const propertiesPath = path.join(serverDir, 'server.properties');
  await writeFile(propertiesPath, VALID_PROPERTIES, 'utf8');
  await writeRegistry(configRoot, serverDir);

  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    const card = window
      .locator('.server-card')
      .filter({ has: window.getByRole('heading', { level: 2, name: 'Config Server' }) });
    await card.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${SERVER_ID}`);
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();

    const portInput = window.getByLabel('Server port');
    const motdInput = window.getByLabel('Message of the day (MOTD)');
    const onlineModeSelect = window.getByLabel('Online mode');
    await expect(portInput).toHaveValue('25565');
    await expect(motdInput).toHaveValue('A Minecraft Server');
    await expect(window.getByText('Unknown keys and comments are kept as they are.')).toBeVisible();
    await expect(window.getByRole('alert')).toHaveCount(0);

    // Edit and save; comments and unknown keys stay on disk.
    await portInput.fill('25570');
    await motdInput.fill('New MOTD');
    await onlineModeSelect.selectOption('false');
    const saveButton = window.getByTestId('config-save');
    await expect(saveButton).toBeEnabled();
    await saveButton.click();
    await expect(window.getByText('Saved.', { exact: true })).toBeVisible();
    const savedDisk = await readFile(propertiesPath, 'utf8');
    expect(savedDisk).toContain('#keep this comment\ncustom-setting=preserved\n');
    expect(savedDisk).toContain('server-port=25570\n');
    expect(savedDisk).toContain('motd=New MOTD\n');
    expect(savedDisk).toContain('online-mode=false\n');
    await expect(portInput).toHaveValue('25570');

    // Inline validation blocks saving invalid values.
    await portInput.fill('70000');
    await expect(window.getByText('Enter a whole number between 1 and 65535.')).toBeVisible();
    await expect(saveButton).toBeDisabled();
    await portInput.fill('25570');
    await expect(window.getByText('Enter a whole number between 1 and 65535.')).toHaveCount(0);
    await expect(saveButton).toBeEnabled();

    // Structural error: duplicate key shows the invalid-configuration banner with a line number.
    await writeFile(propertiesPath, `${VALID_PROPERTIES}pvp=false\n`, 'utf8');
    await window.getByRole('tab', { name: 'Console', exact: true }).click();
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();
    const banner = window.getByRole('alert').filter({ hasText: 'Invalid configuration detected' });
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Line 14: duplicate key pvp.');
    await expect(window.getByTestId('config-save')).toBeDisabled();

    // Invalid value on disk shows the banner with its line number.
    const invalidValueFile = VALID_PROPERTIES.replace('server-port=25565', 'server-port=99999');
    await writeFile(propertiesPath, invalidValueFile, 'utf8');
    await window.getByRole('tab', { name: 'Files', exact: true }).click();
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();
    const valueBanner = window.getByRole('alert').filter({ hasText: 'Invalid configuration detected' });
    await expect(valueBanner).toContainText('Line 4: invalid value for server-port.');
    await expect(window.getByLabel('Server port')).toHaveValue('');
    await expect(window.getByTestId('config-save')).toBeDisabled();

    // Missing file: clear message, no save action.
    await rm(propertiesPath);
    await window.getByRole('tab', { name: 'Console', exact: true }).click();
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();
    await expect(
      window.getByText('server.properties is missing from the server directory. Saving is not available.'),
    ).toBeVisible();
    await expect(window.getByTestId('config-save')).toHaveCount(0);

    // Restore a valid file: the editor loads it again and allows saving.
    await writeFile(propertiesPath, VALID_PROPERTIES, 'utf8');
    await window.getByRole('tab', { name: 'Console', exact: true }).click();
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();
    await expect(window.getByLabel('Server port')).toHaveValue('25565');
    await expect(window.getByTestId('config-save')).toBeEnabled();
    await expect(window.getByRole('alert')).toHaveCount(0);

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
