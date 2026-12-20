import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createServer as createNetServer, connect } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { verifyBackupArchive } from '../../src/modules/backups/archive';
import { closeApp, configDirFor, launchCubidock, makeConfigRoot, removeDir } from './helpers';

const tempDirs: string[] = [];
const configRoots: string[] = [];

interface SnapshotLike {
  serverId: string;
  status: string;
  pid: number | null;
  lastError: string | null;
}

interface ServersListLike {
  ok: boolean;
  servers: Array<{
    id: string;
    name: string;
    versionId: string;
    directory: string;
    javaExecutablePath: string;
  }>;
  statuses: SnapshotLike[];
}

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-real-'));
  tempDirs.push(dir);
  return dir;
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createNetServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        server.close();
        reject(new Error('Could not allocate a free port'));
        return;
      }
      const port = address.port;
      server.close(() => resolve(port));
    });
  });
}

function canConnect(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: '127.0.0.1', port });
    const done = (value: boolean): void => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(value);
    };
    socket.setTimeout(1_000, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

async function waitForPortReady(port: number, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let consecutive = 0;
  while (Date.now() < deadline) {
    if (await canConnect(port)) {
      consecutive += 1;
      if (consecutive >= 2) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    } else {
      consecutive = 0;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  throw new Error(`Server did not start listening on port ${String(port)} in time`);
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function findProcessesForDirectory(directory: string): Promise<number[]> {
  if (process.platform !== 'linux') {
    return [];
  }
  const pids: number[] = [];
  let entries: string[];
  try {
    entries = await readdir('/proc');
  } catch {
    return [];
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) {
      continue;
    }
    try {
      const cmdline = await readFile(`/proc/${entry}/cmdline`, 'utf8');
      if (cmdline.includes(directory)) {
        pids.push(Number(entry));
      }
    } catch {
      // Process exited while scanning.
    }
  }
  return pids;
}

async function killLeftovers(directory: string): Promise<void> {
  for (const pid of await findProcessesForDirectory(directory)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

async function readServers(window: Page): Promise<ServersListLike> {
  return window.evaluate(async () => {
    const api = (
      globalThis as unknown as {
        cubidock: { servers: { list: () => Promise<ServersListLike> } };
      }
    ).cubidock;
    return api.servers.list();
  });
}

test.afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await killLeftovers(dir);
      await rm(dir, { recursive: true, force: true });
    }
  }
  while (configRoots.length > 0) {
    const root = configRoots.pop();
    if (root !== undefined) {
      await removeDir(root);
    }
  }
});

test('installs, starts, stops gracefully and quits cleanly with a real official Minecraft Java server', async () => {
  test.setTimeout(300_000);
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const dataDir = await makeTempDir();
  const serverDir = path.join(dataDir, 'real-server');
  const port = await getFreePort();

  const { app, window } = await launchCubidock(configRoot);
  let appClosed = false;
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Create Server', exact: true }).click();

    // Step 1: Edition.
    await window.getByRole('button', { name: 'Next' }).click();

    // Step 2: Version (real official manifest).
    await expect(window.getByRole('heading', { level: 2, name: 'Choose version' })).toBeVisible();
    const versionSelect = window.getByLabel('Minecraft version');
    await expect(versionSelect).toBeVisible({ timeout: 20_000 });
    const versionId = await versionSelect.inputValue();
    expect(versionId.length).toBeGreaterThan(0);
    await window.getByRole('button', { name: 'Next' }).click();

    // Step 3: Configuration.
    await window.getByLabel('Server name').fill('Real E2E Server');
    await window.getByLabel('Installation directory').fill(serverDir);
    await window.getByLabel('Server port').fill(String(port));
    await window.getByRole('button', { name: 'Next' }).click();

    // Step 4: Installation with explicit EULA acceptance.
    await expect(window.getByRole('heading', { level: 2, name: 'Installation' })).toBeVisible();
    await expect(window.getByRole('heading', { level: 3, name: 'Java runtime' })).toBeVisible({
      timeout: 20_000,
    });
    await expect(window.getByText(/This Minecraft version requires Java \d+\./)).toBeVisible();
    await expect(window.getByRole('radio', { name: /Java \d+/ }).first()).toBeVisible();
    const installButton = window.getByRole('button', { name: 'Install server' });
    await expect(installButton).toBeDisabled();
    await window.getByLabel('I have read and agree to the Minecraft EULA').check();
    await expect(installButton).toBeEnabled();
    await installButton.click();

    // Wait for the real download (~64 MB), SHA-1 verification and file writing.
    await expect(window.getByRole('heading', { level: 2, name: 'Server created' })).toBeVisible({
      timeout: 180_000,
    });
    await expect(window.getByText('Real E2E Server is installed.')).toBeVisible();
    await expect(
      window.getByText(`localhost:${String(port)} (Port ${String(port)})`),
    ).toBeVisible();

    // Files on disk.
    const jarInfo = await stat(path.join(serverDir, 'server.jar'));
    expect(jarInfo.isFile()).toBe(true);
    expect(jarInfo.size).toBeGreaterThan(1_000_000);
    const eula = await readFile(path.join(serverDir, 'eula.txt'), 'utf8');
    expect(eula).toContain('eula=true');
    const properties = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(properties).toContain(`server-port=${String(port)}`);
    expect(properties).toContain('level-name=world');
    expect(properties).toContain('max-players=20');
    expect(properties).toContain('motd=A Minecraft Server');
    expect(properties).toContain('online-mode=true');
    expect(properties).toContain('pvp=true');
    expect(properties).toContain('view-distance=10');
    expect(properties).toContain('white-list=false');
    expect(await readdir(serverDir)).toEqual(
      expect.arrayContaining(['server.jar', 'server.properties', 'eula.txt']),
    );

    // Registry entry stores the chosen Java runtime and version.
    const listed = await readServers(window);
    expect(listed.ok).toBe(true);
    expect(listed.servers).toHaveLength(1);
    const server = listed.servers[0];
    expect(server).toBeDefined();
    if (server === undefined) {
      return;
    }
    expect(server.name).toBe('Real E2E Server');
    expect(server.versionId).toBe(versionId);
    expect(server.directory).toBe(serverDir);
    expect(server.javaExecutablePath.length).toBeGreaterThan(0);
    const registryOnDisk = JSON.parse(
      await readFile(path.join(configDirFor(configRoot), 'servers.json'), 'utf8'),
    ) as { servers: Array<{ javaExecutablePath: string }> };
    expect(registryOnDisk.servers[0]?.javaExecutablePath).toBe(server.javaExecutablePath);

    // Start the real server from the completion step.
    await window.getByRole('button', { name: 'Start Server' }).click();
    await expect(window.getByText('Server is running.')).toBeVisible({ timeout: 30_000 });
    let statuses = (await readServers(window)).statuses;
    const running = statuses.find((item) => item.serverId === server.id);
    expect(running?.status).toBe('running');
    expect(running?.pid).not.toBeNull();
    const firstPid = running?.pid ?? 0;
    expect(isAlive(firstPid)).toBe(true);

    // Wait for a stable ready state: the server listens on its port and stays alive.
    await waitForPortReady(port, 120_000);
    expect(isAlive(firstPid)).toBe(true);
    statuses = (await readServers(window)).statuses;
    expect(statuses.find((item) => item.serverId === server.id)?.status).toBe('running');

    // Stop gracefully from My Servers.
    await window.getByRole('link', { name: 'Go to My Servers' }).click();
    await expect(window.getByRole('heading', { level: 2, name: 'Real E2E Server' })).toBeVisible();
    const statusBadge = window.getByTestId(`server-status-${server.id}`);
    await expect(statusBadge).toHaveText('Running');
    await expect(
      window.getByText(`localhost:${String(port)} (Port ${String(port)})`, { exact: true }),
    ).toBeVisible();
    const cardDirectory = window.getByTestId('server-meta-directory');
    await expect(cardDirectory).toHaveText(serverDir);
    await expect(cardDirectory).toHaveAttribute('title', serverDir);
    await window.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(statusBadge).toHaveText('Stopped', { timeout: 60_000 });
    expect(isAlive(firstPid)).toBe(false);
    expect(await findProcessesForDirectory(serverDir)).toEqual([]);

    // M4: detail page Console history shows system lines from the real lifecycle.
    await window.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${server.id}`);
    await expect(window.getByRole('heading', { level: 1, name: 'Real E2E Server' })).toBeVisible();
    const consoleLines = window.getByTestId('console-lines');
    await expect(consoleLines).toContainText('Server starting...');
    await expect(consoleLines).toContainText('Server started.');
    await expect(consoleLines).toContainText('Server stopping...');
    await expect(consoleLines).toContainText('Server stopped.');
    await expect(window.getByLabel('Server command')).toBeDisabled();

    // M4: Files tab protects critical files and edits/deletes real files on disk.
    await writeFile(path.join(serverDir, 'notes.txt'), 'original\n', 'utf8');
    await mkdir(path.join(serverDir, 'empty-dir'));
    await window.getByRole('tab', { name: 'Files', exact: true }).click();
    await expect(window.getByTestId('file-entry-server.jar')).toContainText(
      'Protected file. It cannot be edited or deleted here.',
    );
    await expect(window.getByTestId('file-entry-eula.txt')).toContainText(
      'Protected file. It cannot be edited or deleted here.',
    );
    await expect(window.getByTestId('file-entry-server.properties')).toContainText(
      'Edit server.properties in the Configuration tab.',
    );
    await window.getByTestId('file-entry-notes.txt').getByRole('button', { name: 'Edit' }).click();
    const fileEditor = window.getByLabel('File content');
    await fileEditor.fill('updated by real e2e\n');
    await window.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(window.getByText('Saved.', { exact: true })).toBeVisible();
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('updated by real e2e\n');
    await window.getByRole('button', { name: 'Close editor', exact: true }).click();
    await window.getByTestId('file-entry-empty-dir').getByRole('button', { name: 'Delete' }).click();
    await window.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(window.getByRole('dialog')).toBeHidden();
    expect(await readdir(serverDir)).not.toContain('empty-dir');

    // M4: Configuration tab loads and saves the real server.properties.
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();
    await expect(window.getByLabel('Server port')).toHaveValue(String(port));
    await expect(window.getByLabel('Message of the day (MOTD)')).toHaveValue('A Minecraft Server');
    await window.getByLabel('Message of the day (MOTD)').fill('Updated by E2E');
    await window.getByTestId('config-save').click();
    await expect(window.getByText('Saved.', { exact: true })).toBeVisible();
    const updatedProperties = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(updatedProperties).toContain('motd=Updated by E2E');
    expect(updatedProperties).toContain(`server-port=${String(port)}`);
    expect(updatedProperties).toContain('online-mode=true');

    // Delete is available while stopped; cancel keeps the server.
    await expect(window.getByRole('button', { name: 'Delete server', exact: true })).toBeEnabled();
    await window.getByRole('button', { name: 'Delete server', exact: true }).click();
    await expect(
      window.getByRole('dialog').getByRole('heading', { name: 'Delete Real E2E Server?' }),
    ).toBeVisible();
    await window.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(window.getByRole('dialog')).toBeHidden();

    // M5: create a real verified backup of the official server while stopped.
    await nav.getByRole('link', { name: 'Backups', exact: true }).click();
    await expect.poll(() => window.url()).toContain('#/backups');
    await expect(window.getByRole('heading', { level: 1, name: 'Backups' })).toBeVisible();
    await expect(window.locator('#backups-server-select')).toHaveValue(server.id);
    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-notice')).toContainText('Backup created: backup-');
    const createdText = (await window.getByTestId('backup-notice').textContent()) ?? '';
    const backupName = /Backup created: (backup-\d{8}-\d{6}(?:-\d+)?\.tar\.gz)/.exec(createdText)?.[1];
    expect(backupName).toBeDefined();
    if (backupName === undefined) {
      return;
    }
    const verifiedBackup = await verifyBackupArchive(
      path.join(serverDir, 'backups', backupName),
      'posix',
    );
    expect(verifiedBackup.ok).toBe(true);
    if (verifiedBackup.ok) {
      const paths = verifiedBackup.manifest.files.map((file) => file.path);
      expect(paths).toEqual(
        expect.arrayContaining(['server.properties', 'eula.txt', 'world/level.dat']),
      );
      expect(paths).not.toContain('server.jar');
      expect(paths.some((item) => item.startsWith('logs/'))).toBe(false);
    }

    // Change the config after the backup, then restore the backup from the Backups page.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await window.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${server.id}`);
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();
    await window.getByLabel('Message of the day (MOTD)').fill('Changed after backup');
    await window.getByTestId('config-save').click();
    await expect(window.getByText('Saved.', { exact: true })).toBeVisible();
    await nav.getByRole('link', { name: 'Backups', exact: true }).click();
    await window.getByTestId(`backup-restore-${backupName}`).click();
    await window.getByTestId('restore-confirm').click();
    await expect(window.getByRole('dialog')).toBeHidden();
    await expect(window.getByTestId('backup-notice')).toContainText(
      'Backup restored. Safety backup created: backup-',
    );
    const restoredProperties = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(restoredProperties).toContain('motd=Updated by E2E');
    expect(restoredProperties).not.toContain('Changed after backup');
    expect(await readdir(path.join(serverDir, 'backups'))).toHaveLength(2);
    expect((await stat(path.join(serverDir, 'server.jar'))).size).toBeGreaterThan(1_000_000);
    expect((await stat(path.join(serverDir, 'world', 'level.dat'))).size).toBeGreaterThan(0);

    // Dashboard shows real counts.
    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(window.getByTestId('dashboard-total')).toHaveText('1');
    await expect(window.getByTestId('dashboard-running')).toHaveText('0');
    await expect(window.getByTestId('dashboard-stopped')).toHaveText('1');

    // Start again, then quit CubiDock while the server runs: it must stop gracefully.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await window.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(statusBadge).toHaveText('Running', { timeout: 30_000 });
    await waitForPortReady(port, 120_000);
    const secondStatus = (await readServers(window)).statuses.find(
      (item) => item.serverId === server.id,
    );
    const secondPid = secondStatus?.pid ?? 0;
    expect(secondPid).toBeGreaterThan(0);
    expect(isAlive(secondPid)).toBe(true);

    // M5: real monitoring against the official server: process memory/uptime and real ping.
    await expect(window.getByTestId(`server-memory-${server.id}`)).toHaveText(
      /\d+(\.\d+)? (B|KB|MB|GB|TB)/,
      { timeout: 15_000 },
    );
    await expect(window.getByTestId(`server-uptime-${server.id}`)).toHaveText(/\d+s/, {
      timeout: 15_000,
    });
    await expect(window.getByTestId(`server-players-${server.id}`)).toHaveText('0 / 20', {
      timeout: 15_000,
    });

    // M4: while running, the console accepts a real command and config saving is blocked.
    await window.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${server.id}`);
    const commandInput = window.getByLabel('Server command');
    await expect(commandInput).toBeEnabled();
    await commandInput.fill('list');
    await commandInput.press('Enter');
    await expect(window.getByTestId('console-lines')).toContainText('players online', {
      timeout: 15_000,
    });
    await window.getByRole('tab', { name: 'Configuration', exact: true }).click();
    await expect(window.getByTestId('config-save')).toBeDisabled();
    await expect(window.getByText('Stop the server to save server.properties.')).toBeVisible();

    const closeEvent = app.waitForEvent('close');
    await app.evaluate(({ app: electronApp }) => {
      electronApp.quit();
    });
    await closeEvent;
    appClosed = true;
    expect(isAlive(secondPid)).toBe(false);
    expect(await findProcessesForDirectory(serverDir)).toEqual([]);
  } catch (error) {
    if (!appClosed) {
      await closeApp(app);
    }
    throw error;
  }
});
