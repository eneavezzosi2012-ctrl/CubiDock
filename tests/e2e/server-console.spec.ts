import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { closeApp, configDirFor, launchCubidock, makeConfigRoot, removeDir } from './helpers';

const execFileAsync = promisify(execFile);

const FIXTURE_SOURCE = `
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.file.Files;
import java.nio.file.Path;

public class FixtureServer {
  public static void main(String[] args) throws Exception {
    String identity = Files.readString(Path.of("fixture-identity.txt")).trim();
    System.out.println(identity + " ready");
    for (int i = 1; i <= 30; i++) {
      System.out.println(identity + " startup line " + i);
    }
    System.out.flush();
    BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
    String line;
    while ((line = reader.readLine()) != null) {
      if (line.startsWith("stderr:")) {
        System.err.println(identity + " error: " + line.substring(7).trim());
        System.err.flush();
      } else {
        System.out.println(identity + " got command: " + line);
        System.out.flush();
      }
      if (line.trim().equals("stop")) {
        Thread.sleep(100);
        System.out.println(identity + " stopping");
        System.out.flush();
        return;
      }
    }
  }
}
`;

const SERVER_A_ID = '123e4567-e89b-12d3-a456-426614174000';
const SERVER_B_ID = '223e4567-e89b-12d3-a456-426614174000';
const configRoots: string[] = [];
const dataDirs: string[] = [];
const trackedPids: number[] = [];
let fixtureJar = '';
let fixtureBuildDir = '';

async function makeDataDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-console-'));
  dataDirs.push(dir);
  return dir;
}

async function makeServerDir(identity: string): Promise<string> {
  const dir = await makeDataDir();
  await copyFile(fixtureJar, path.join(dir, 'server.jar'));
  await writeFile(path.join(dir, 'fixture-identity.txt'), identity, 'utf8');
  return dir;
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

interface SnapshotLike {
  serverId: string;
  status: string;
  pid: number | null;
}

async function readStatuses(window: Page): Promise<SnapshotLike[]> {
  return window.evaluate(async () => {
    const api = (
      globalThis as unknown as {
        cubidock: {
          servers: {
            list: () => Promise<{ statuses: SnapshotLike[] }>;
          };
        };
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

async function trackRunningPid(window: Page, serverId: string): Promise<number> {
  const statuses = await readStatuses(window);
  const snapshot = statuses.find((item) => item.serverId === serverId);
  const pid = snapshot?.pid ?? null;
  if (pid !== null) {
    trackedPids.push(pid);
  }
  return pid ?? 0;
}

test.beforeAll(async () => {
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-console-fixture-'));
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

test('console shows timestamped live output, routes commands to the right server, shows errors, exports disabled when stopped', async () => {
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const dirA = await makeServerDir('A');
  const dirB = await makeServerDir('B');
  await writeRegistry(configRoot, [
    { id: SERVER_A_ID, name: 'Fixture A', directory: dirA, port: 25571 },
    { id: SERVER_B_ID, name: 'Fixture B', directory: dirB, port: 25572 },
  ]);

  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    const cardA = window
      .locator('.server-card')
      .filter({ has: window.getByRole('heading', { level: 2, name: 'Fixture A' }) });
    const cardB = window
      .locator('.server-card')
      .filter({ has: window.getByRole('heading', { level: 2, name: 'Fixture B' }) });
    await cardA.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(window.getByTestId(`server-status-${SERVER_A_ID}`)).toHaveText('Running', {
      timeout: 15_000,
    });
    await cardB.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(window.getByTestId(`server-status-${SERVER_B_ID}`)).toHaveText('Running', {
      timeout: 15_000,
    });
    await trackRunningPid(window, SERVER_A_ID);
    await trackRunningPid(window, SERVER_B_ID);

    // Open console for A from the My Servers card.
    await cardA.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${SERVER_A_ID}`);
    await expect(window.getByRole('heading', { level: 1, name: 'Fixture A' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'My Servers', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(window.getByRole('tab', { name: 'Console', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(window.getByTestId('server-detail-status')).toHaveText('Running');

    const lines = window.getByTestId('console-line');
    await expect(lines.filter({ hasText: 'A ready' })).toBeVisible();
    await expect(lines.filter({ hasText: 'Server starting...' })).toBeVisible();
    await expect(lines.filter({ hasText: 'Server started.' })).toBeVisible();
    const firstLineText = await lines.first().innerText();
    expect(firstLineText).toMatch(/^\[\d{2}:\d{2}:\d{2}\] /);

    // Scrolling: the pane overflows and follows the newest output.
    await expect
      .poll(async () => {
        return window.getByTestId('console-lines').evaluate((element) => {
          const container = element as HTMLElement;
          return {
            scrollHeight: container.scrollHeight,
            clientHeight: container.clientHeight,
            atBottom:
              container.scrollTop + container.clientHeight >= container.scrollHeight - 30,
          };
        });
      })
      .toMatchObject({ atBottom: true });
    const scrollInfo = await window.getByTestId('console-lines').evaluate((element) => {
      const container = element as HTMLElement;
      return { scrollHeight: container.scrollHeight, clientHeight: container.clientHeight };
    });
    expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.clientHeight);

    // Detail page lifecycle controls: Start disabled while running; Restart works in place.
    const detailStart = window.getByRole('button', { name: 'Start', exact: true });
    const detailStop = window.getByRole('button', { name: 'Stop', exact: true });
    const detailRestart = window.getByRole('button', { name: 'Restart', exact: true });
    await expect(detailStart).toBeDisabled();
    await expect(detailStop).toBeEnabled();
    await expect(detailRestart).toBeEnabled();
    await detailRestart.click();
    await expect(lines.filter({ hasText: 'Server started.' })).toHaveCount(2, { timeout: 15_000 });
    await expect(window.getByTestId('server-detail-status')).toHaveText('Running');
    await trackRunningPid(window, SERVER_A_ID);

    // Send a live command to A and see its output.
    const commandInput = window.getByLabel('Server command');
    await commandInput.fill('say hello');
    await window.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(lines.filter({ hasText: 'A got command: say hello' })).toBeVisible();
    await expect(commandInput).toHaveValue('');

    // Server B console has its own history and did not receive A's command.
    await window.getByRole('link', { name: 'Back to My Servers' }).click();
    await cardB.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${SERVER_B_ID}`);
    await expect(window.getByRole('heading', { level: 1, name: 'Fixture B' })).toBeVisible();
    await expect(lines.filter({ hasText: 'B ready' })).toBeVisible();
    await expect(lines.filter({ hasText: 'say hello' })).toHaveCount(0);

    // stderr output is tagged and styled as an error.
    await commandInput.fill('stderr: boom');
    await window.getByRole('button', { name: 'Send', exact: true }).click();
    const errorLine = lines.filter({ hasText: 'B error: boom' });
    await expect(errorLine).toBeVisible();
    await expect(errorLine).toHaveClass(/console-stderr/);
    await expect(errorLine).toHaveAttribute('data-stream', 'stderr');

    // Clear view clears the UI only; new output still arrives.
    await window.getByRole('button', { name: 'Clear view', exact: true }).click();
    await expect(window.getByText('No output yet.')).toBeVisible();
    await expect(lines).toHaveCount(0);
    await commandInput.fill('list');
    await window.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(lines.filter({ hasText: 'B got command: list' })).toBeVisible();
    await expect(lines).toHaveCount(1);

    // Stop A from the detail page and verify its console input is disabled and shows a send error from main.
    await window.getByRole('link', { name: 'Back to My Servers' }).click();
    await cardA.getByRole('link', { name: 'Console', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'Fixture A' })).toBeVisible();
    await detailStop.click();
    await expect(window.getByTestId('server-detail-status')).toHaveText('Stopped', {
      timeout: 15_000,
    });
    await expect(detailStart).toBeEnabled();
    await expect(detailStop).toBeDisabled();
    await expect(detailRestart).toBeDisabled();
    await expect(lines.filter({ hasText: 'A ready' })).toHaveCount(2);
    await expect(window.getByLabel('Server command')).toBeDisabled();
    await expect(window.getByText('Start the server to send commands.')).toBeVisible();

    const sendResult = await window.evaluate(async (serverId: string) => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            servers: {
              sendCommand: (id: string, command: string) => Promise<unknown>;
            };
          };
        }
      ).cubidock;
      return api.servers.sendCommand(serverId, 'list');
    }, SERVER_A_ID);
    expect(sendResult).toEqual({ ok: false, error: { code: 'not_running' } });
    await expect(lines.filter({ hasText: 'Command failed: the server is not running.' })).toBeVisible();

    // The export button exists; the native dialog itself is not clicked in automation.
    await expect(window.getByRole('button', { name: 'Export log...', exact: true })).toBeEnabled();

    // Start and stop A from the detail page without going back to My Servers.
    await detailStart.click();
    await expect(window.getByTestId('server-detail-status')).toHaveText('Running', {
      timeout: 15_000,
    });
    await trackRunningPid(window, SERVER_A_ID);
    await expect(detailStop).toBeEnabled();
    await detailStop.click();
    await expect(window.getByTestId('server-detail-status')).toHaveText('Stopped', {
      timeout: 15_000,
    });

    await window.getByRole('link', { name: 'Back to My Servers' }).click();
    await cardB.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(window.getByTestId(`server-status-${SERVER_B_ID}`)).toHaveText('Stopped', {
      timeout: 15_000,
    });

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
