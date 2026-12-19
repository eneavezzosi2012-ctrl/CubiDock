import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, configDirFor, launchCubidock, makeConfigRoot, removeDir } from './helpers';

const execFileAsync = promisify(execFile);

const FIXTURE_SOURCE = `
import java.io.BufferedReader;
import java.io.InputStreamReader;

public class FixtureServer {
  public static void main(String[] args) throws Exception {
    System.out.println("Fixture ready");
    System.out.flush();
    BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
    String line;
    while ((line = reader.readLine()) != null) {
      System.out.println("Got command: " + line);
      System.out.flush();
      if (line.trim().equals("stop")) {
        Thread.sleep(100);
        return;
      }
    }
  }
}
`;

const SERVER_A_ID = '123e4567-e89b-12d3-a456-426614174000';
const SERVER_B_ID = '223e4567-e89b-12d3-a456-426614174000';
const SERVER_C_ID = '323e4567-e89b-12d3-a456-426614174000';
const configRoots: string[] = [];
const dataDirs: string[] = [];
const trackedPids: number[] = [];
let fixtureJar = '';
let fixtureBuildDir = '';

async function makeDataDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  dataDirs.push(dir);
  return dir;
}

async function makeServerDir(): Promise<string> {
  const dir = await makeDataDir('cubidock-e2e-delete-');
  await copyFile(fixtureJar, path.join(dir, 'server.jar'));
  await writeFile(path.join(dir, 'notes.txt'), 'keep me\n', 'utf8');
  await mkdir(path.join(dir, 'world'));
  await writeFile(path.join(dir, 'world', 'level.dat'), 'world-data', 'utf8');
  return dir;
}

async function exists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

interface SnapshotLike {
  serverId: string;
  status: string;
  pid: number | null;
}

async function readStatuses(window: Page): Promise<SnapshotLike[]> {
  return window.evaluate(async () => {
    const api = (
      globalThis as unknown as {
        cubidock: { servers: { list: () => Promise<{ statuses: SnapshotLike[] }> } };
      }
    ).cubidock;
    const result = await api.servers.list();
    return result.statuses;
  });
}

async function writeRegistry(
  configRoot: string,
  servers: Array<{ id: string; name: string; directory: string; port: number }>,
): Promise<void> {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const records = servers.map((server) => ({
    id: server.id,
    name: server.name,
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory: server.directory,
    javaExecutablePath: '/usr/bin/java',
    ramMinMb: 256,
    ramMaxMb: 256,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'world',
    port: server.port,
    motd: 'A Minecraft Server',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
  }));
  await writeFile(
    path.join(configDir, 'servers.json'),
    JSON.stringify({ schemaVersion: 1, servers: records }),
    'utf8',
  );
}

test.beforeAll(async () => {
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-del-fixture-'));
  const sourceDir = path.join(fixtureBuildDir, 'src');
  const classesDir = path.join(fixtureBuildDir, 'classes');
  await mkdir(sourceDir, { recursive: true });
  await mkdir(classesDir, { recursive: true });
  await writeFile(path.join(sourceDir, 'FixtureServer.java'), FIXTURE_SOURCE, 'utf8');
  await execFileAsync('javac', ['-d', classesDir, path.join(sourceDir, 'FixtureServer.java')]);
  fixtureJar = path.join(fixtureBuildDir, 'fixture-server.jar');
  await execFileAsync('jar', [
    '--create',
    '--file',
    fixtureJar,
    '--main-class',
    'FixtureServer',
    '-C',
    classesDir,
    '.',
  ]);
});

test.afterAll(async () => {
  if (fixtureBuildDir.length > 0) {
    await rm(fixtureBuildDir, { recursive: true, force: true });
  }
});

test.afterEach(async () => {
  for (const pid of trackedPids.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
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

test('delete server offers remove-only or disk deletion, requires confirmation and exact name, and is blocked while running', async () => {
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const dirA = await makeServerDir();
  const dirB = await makeServerDir();
  const dirC = path.join(await makeDataDir('cubidock-e2e-delete-missing-'), 'missing-server');
  await writeRegistry(configRoot, [
    { id: SERVER_A_ID, name: 'Keep Server', directory: dirA, port: 25571 },
    { id: SERVER_B_ID, name: 'Wipe Server', directory: dirB, port: 25572 },
    { id: SERVER_C_ID, name: 'Ghost Server', directory: dirC, port: 25573 },
  ]);

  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    const cardA = window
      .locator('.server-card')
      .filter({ has: window.getByRole('heading', { level: 2, name: 'Keep Server' }) });
    const cardB = window
      .locator('.server-card')
      .filter({ has: window.getByRole('heading', { level: 2, name: 'Wipe Server' }) });

    // Start A and verify deletion is blocked in the UI and in main.
    await cardA.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(window.getByTestId(`server-status-${SERVER_A_ID}`)).toHaveText('Running', {
      timeout: 15_000,
    });
    const statuses = await readStatuses(window);
    const pid = statuses.find((item) => item.serverId === SERVER_A_ID)?.pid ?? null;
    if (pid !== null) {
      trackedPids.push(pid);
    }
    await cardA.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${SERVER_A_ID}`);
    const deleteButton = window.getByRole('button', { name: 'Delete server', exact: true });
    await expect(deleteButton).toBeDisabled();
    await expect(window.getByText('Stop the server before deleting it.')).toBeVisible();
    const blocked = await window.evaluate(async (serverId: string) => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            servers: {
              delete: (request: unknown) => Promise<unknown>;
              openDirectory: (id: string) => Promise<unknown>;
            };
          };
        }
      ).cubidock;
      return {
        deleteRunning: await api.servers.delete({
          serverId,
          mode: 'remove_only',
          confirmed: true,
        }),
        deleteUnconfirmed: await api.servers.delete({
          serverId,
          mode: 'remove_only',
          confirmed: false,
        }),
        deleteWrongName: await api.servers.delete({
          serverId,
          mode: 'delete_files',
          confirmed: true,
          confirmName: 'wrong name',
        }),
        openUnknown: await api.servers.openDirectory('523e4567-e89b-12d3-a456-426614174000'),
      };
    }, SERVER_A_ID);
    expect(blocked).toEqual({
      deleteRunning: { ok: false, error: { code: 'server_active' } },
      deleteUnconfirmed: { ok: false, error: { code: 'validation' } },
      deleteWrongName: { ok: false, error: { code: 'confirm_name_mismatch' } },
      openUnknown: { ok: false, error: { code: 'not_found' } },
    });
    expect(await exists(path.join(dirA, 'server.jar'))).toBe(true);
    await expect(window.getByRole('button', { name: 'Open server directory', exact: true })).toBeEnabled();

    // Stop A, then remove it from the list only; files stay on disk.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await cardA.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(window.getByTestId(`server-status-${SERVER_A_ID}`)).toHaveText('Stopped', {
      timeout: 15_000,
    });
    await cardA.getByRole('link', { name: 'Console', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'Keep Server' })).toBeVisible();
    await window.getByRole('button', { name: 'Delete server', exact: true }).click();
    let dialog = window.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Delete Keep Server?' })).toBeVisible();
    await expect(dialog.getByTestId('delete-confirm')).toBeDisabled();
    await dialog.getByLabel('Remove from CubiDock only').check();
    await expect(dialog.getByTestId('delete-confirm')).toBeEnabled();
    // Cancel keeps the server and files.
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await exists(dirA)).toBe(true);
    await window.getByRole('button', { name: 'Delete server', exact: true }).click();
    dialog = window.getByRole('dialog');
    await dialog.getByLabel('Remove from CubiDock only').check();
    await dialog.getByRole('button', { name: 'Remove from CubiDock', exact: true }).click();
    await expect.poll(() => window.url()).toContain('#/servers');
    await expect(
      nav.getByRole('link', { name: 'My Servers', exact: true }),
    ).toHaveAttribute('aria-current', 'page');
    await expect(window.getByRole('heading', { level: 2, name: 'Keep Server' })).toHaveCount(0);
    expect(await exists(path.join(dirA, 'server.jar'))).toBe(true);
    expect(await exists(path.join(dirA, 'world', 'level.dat'))).toBe(true);

    // Server B: disk deletion requires the exact server name and removes the directory.
    await cardB.getByRole('link', { name: 'Console', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'Wipe Server' })).toBeVisible();
    await window.getByRole('button', { name: 'Delete server', exact: true }).click();
    dialog = window.getByRole('dialog');
    await dialog.getByLabel('Remove and delete server directory from disk').check();
    await expect(dialog).toContainText(`Directory: ${dirB}`);
    await expect(dialog.getByTestId('delete-confirm')).toBeDisabled();
    const nameInput = dialog.getByLabel('Type the server name to confirm');
    await nameInput.fill('wipe server');
    await expect(dialog.getByTestId('delete-confirm')).toBeDisabled();
    await nameInput.fill('Wipe Server');
    await expect(dialog.getByTestId('delete-confirm')).toBeEnabled();
    await dialog.getByRole('button', { name: 'Delete server and files', exact: true }).click();
    await expect.poll(() => window.url()).toContain('#/servers');
    await expect(window.getByRole('heading', { level: 2, name: 'Wipe Server' })).toHaveCount(0);
    expect(await exists(dirB)).toBe(false);
    expect(await exists(dirA)).toBe(true);

    // Server C: a missing directory removes the entry and shows a notice before returning.
    const cardC = window
      .locator('.server-card')
      .filter({ has: window.getByRole('heading', { level: 2, name: 'Ghost Server' }) });
    await cardC.getByRole('link', { name: 'Console', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'Ghost Server' })).toBeVisible();
    await window.getByRole('button', { name: 'Delete server', exact: true }).click();
    dialog = window.getByRole('dialog');
    await dialog.getByLabel('Remove and delete server directory from disk').check();
    await dialog.getByLabel('Type the server name to confirm').fill('Ghost Server');
    await dialog.getByRole('button', { name: 'Delete server and files', exact: true }).click();
    const notice = dialog.getByTestId('delete-missing-notice');
    await expect(notice).toBeVisible();
    await expect(notice).toContainText('Ghost Server was removed from the list.');
    await expect(notice).toContainText('already missing on disk');
    await expect(notice).toContainText(dirC);
    expect(new URL(window.url()).hash).toBe(`#/servers/${SERVER_C_ID}`);
    expect(await exists(dirC)).toBe(false);
    await dialog.getByRole('button', { name: 'Back to My Servers', exact: true }).click();
    await expect.poll(() => new URL(window.url()).hash).toBe('#/servers');
    await expect(window.getByRole('heading', { level: 2, name: 'Ghost Server' })).toHaveCount(0);
    const registry = JSON.parse(
      await readFile(path.join(configDirFor(configRoot), 'servers.json'), 'utf8'),
    ) as { servers: unknown[] };
    expect(registry.servers).toEqual([]);

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
