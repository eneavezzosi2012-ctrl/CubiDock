import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { closeApp, configDirFor, launchCubidock, makeConfigRoot, removeDir } from './helpers';

const execFileAsync = promisify(execFile);

const FIXTURE_SOURCE = `
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.file.Files;
import java.nio.file.Path;

public class FixtureServer {
  public static void main(String[] args) throws Exception {
    String mode = "normal";
    Path modeFile = Path.of("fixture-mode.txt");
    if (Files.exists(modeFile)) {
      mode = Files.readString(modeFile).trim();
    }
    System.out.println("Fixture server starting mode=" + mode);
    System.out.flush();
    if (mode.equals("crash")) {
      Thread.sleep(150);
      System.err.println("Simulated crash");
      System.err.flush();
      System.exit(3);
    }
    BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
    String line;
    while ((line = reader.readLine()) != null) {
      if (line.trim().equals("stop")) {
        Thread.sleep(100);
        System.out.println("Stopping");
        System.out.flush();
        return;
      }
    }
  }
}
`;

const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';
const configRoots: string[] = [];
const dataDirs: string[] = [];
const trackedPids: number[] = [];
let fixtureJar = '';
let fixtureBuildDir = '';

interface SnapshotLike {
  serverId: string;
  status: string;
  pid: number | null;
  lastError: string | null;
}

interface ServersListLike {
  ok: boolean;
  servers: Array<{ id: string; name: string }>;
  statuses: SnapshotLike[];
}

async function makeDataDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-servers-'));
  dataDirs.push(dir);
  return dir;
}

async function writeFixtureServer(dir: string, mode: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await copyFile(fixtureJar, path.join(dir, 'server.jar'));
  await writeFile(path.join(dir, 'fixture-mode.txt'), mode, 'utf8');
}

async function writeRegistry(configRoot: string, serverDir: string): Promise<void> {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const record = {
    id: SERVER_ID,
    name: 'Fixture Server',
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
    port: 25570,
    motd: 'A Minecraft Server',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
  };
  await writeRegistryRecords(configRoot, [record]);
}

async function writeRegistryRecords(configRoot: string, records: unknown[]): Promise<void> {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  await writeFile(
    path.join(configDir, 'servers.json'),
    JSON.stringify({ schemaVersion: 1, servers: records }),
    'utf8',
  );
}

async function readStatuses(window: import('@playwright/test').Page): Promise<SnapshotLike[]> {
  return window.evaluate(async () => {
    const api = (
      globalThis as unknown as {
        cubidock: { servers: { list: () => Promise<ServersListLike> } };
      }
    ).cubidock;
    const result = await api.servers.list();
    return result.statuses;
  });
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test.beforeAll(async () => {
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-fixture-'));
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
    if (isAlive(pid)) {
      try {
        process.kill(pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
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

test('My Servers and Dashboard show real server data, real process status and live counts', async () => {
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const serverDir = await makeDataDir();
  await mkdir(serverDir, { recursive: true });
  await writeFixtureServer(serverDir, 'normal');
  await writeRegistry(configRoot, serverDir);

  const { app, window } = await launchCubidock(configRoot);
  try {
    // Dashboard counts from the registry.
    await expect(window.getByTestId('dashboard-total')).toHaveText('1');
    await expect(window.getByTestId('dashboard-running')).toHaveText('0');
    await expect(window.getByTestId('dashboard-stopped')).toHaveText('1');
    await expect(window.getByTestId('dashboard-crashed')).toHaveCount(0);

    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await expect(window.getByRole('heading', { level: 2, name: 'Fixture Server' })).toBeVisible();
    const statusBadge = window.getByTestId(`server-status-${SERVER_ID}`);
    await expect(statusBadge).toHaveText('Stopped');
    await expect(window.getByText('Minecraft Java Edition', { exact: true })).toBeVisible();
    await expect(window.getByText('Version 26.4.1', { exact: true })).toBeVisible();
    await expect(window.getByText('Local address', { exact: true })).toBeVisible();
    await expect(window.getByText('localhost:25570 (Port 25570)', { exact: true })).toBeVisible();
    const directoryValue = window.getByTestId('server-meta-directory');
    await expect(directoryValue).toHaveText(serverDir);
    await expect(directoryValue).toHaveAttribute('title', serverDir);

    await expect(window.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
    await expect(window.getByRole('button', { name: 'Stop', exact: true })).toBeDisabled();
    await expect(window.getByRole('button', { name: 'Restart', exact: true })).toBeDisabled();

    // Start: status becomes Running only after a real process is spawned.
    await window.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(statusBadge).toHaveText('Running', { timeout: 15_000 });
    let statuses = await readStatuses(window);
    const runningStatus = statuses.find((item) => item.serverId === SERVER_ID);
    expect(runningStatus?.pid).not.toBeNull();
    const firstPid = runningStatus?.pid ?? 0;
    trackedPids.push(firstPid);
    expect(isAlive(firstPid)).toBe(true);

    // Dashboard live counts update.
    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(window.getByTestId('dashboard-total')).toHaveText('1');
    await expect(window.getByTestId('dashboard-running')).toHaveText('1');
    await expect(window.getByTestId('dashboard-stopped')).toHaveText('0');

    // Restart via the card: a new real process replaces the old one.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await expect(window.getByRole('button', { name: 'Restart', exact: true })).toBeEnabled();
    await window.getByRole('button', { name: 'Restart', exact: true }).click();
    await expect
      .poll(
        async () => {
          const current = await readStatuses(window);
          const snapshot = current.find((item) => item.serverId === SERVER_ID);
          return snapshot?.status === 'running' && snapshot.pid !== null && snapshot.pid !== firstPid
            ? snapshot.pid
            : null;
        },
        { timeout: 15_000 },
      )
      .not.toBeNull();
    statuses = await readStatuses(window);
    const secondPid = statuses.find((item) => item.serverId === SERVER_ID)?.pid ?? 0;
    trackedPids.push(secondPid);
    expect(secondPid).not.toBe(firstPid);
    expect(isAlive(secondPid)).toBe(true);
    expect(isAlive(firstPid)).toBe(false);

    // Stop gracefully via stdin: status returns to Stopped and the process exits.
    await expect(statusBadge).toHaveText('Running');
    await window.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(statusBadge).toHaveText('Stopped', { timeout: 15_000 });
    expect(isAlive(secondPid)).toBe(false);

    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(window.getByTestId('dashboard-total')).toHaveText('1');
    await expect(window.getByTestId('dashboard-running')).toHaveText('0');
    await expect(window.getByTestId('dashboard-stopped')).toHaveText('1');

    // Crash detection: unexpected exit shows Crashed with real error info.
    await writeFile(path.join(serverDir, 'fixture-mode.txt'), 'crash', 'utf8');
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await window.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(statusBadge).toHaveText('Crashed', { timeout: 15_000 });
    await expect(window.getByText(/Server exited unexpectedly/)).toBeVisible();
    await expect(window.getByRole('button', { name: 'Start', exact: true })).toBeEnabled();
    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(window.getByTestId('dashboard-running')).toHaveText('0');
    await expect(window.getByTestId('dashboard-stopped')).toHaveText('0');
    await expect(window.getByTestId('dashboard-crashed')).toHaveText('1');

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('corrupted servers.json is preserved and My Servers shows a recovery notice', async () => {
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  await writeFile(path.join(configDir, 'servers.json'), '{ not valid json', 'utf8');

  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await expect(window.getByRole('heading', { name: 'Server list file was corrupted' })).toBeVisible();
    await expect(window.getByRole('status').filter({ hasText: 'servers.corrupt-' })).toBeVisible();
    await expect(window.getByText('No servers yet.')).toBeVisible();
    const entries = await readdir(configDir);
    expect(entries.some((name) => name.startsWith('servers.corrupt-'))).toBe(true);
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

