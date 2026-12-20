import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server, type Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test } from '@playwright/test';
import { encodeVarInt } from '../../src/modules/system-monitoring/server-ping';
import { closeApp, configDirFor, launchCubidock, makeConfigRoot, removeDir } from './helpers';

const execFileAsync = promisify(execFile);

const FIXTURE_SOURCE = `
import java.io.BufferedReader;
import java.io.InputStreamReader;

public class FixtureServer {
  public static void main(String[] args) throws Exception {
    System.out.println("Fixture server ready");
    System.out.flush();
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
const openSockets: Socket[] = [];
const openServers: Server[] = [];
let fixtureJar = '';
let fixtureBuildDir = '';

async function makeDataDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-monitoring-'));
  dataDirs.push(dir);
  return dir;
}

async function getFreePort(): Promise<number> {
  const server = createServer();
  openServers.push(server);
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('No port'));
        return;
      }
      const port = address.port;
      server.close(() => {
        openServers.splice(openServers.indexOf(server), 1);
        resolve(port);
      });
    });
  });
}

function statusResponsePacket(jsonText: string): Buffer {
  const json = Buffer.from(jsonText, 'utf8');
  const body = Buffer.concat([encodeVarInt(0), encodeVarInt(json.length), json]);
  return Buffer.concat([encodeVarInt(body.length), body]);
}

async function startFakePingServer(port: number): Promise<void> {
  const server = createServer((socket) => {
    openSockets.push(socket);
    socket.once('data', () => {
      socket.write(statusResponsePacket('{"players":{"online":3,"max":20}}'));
    });
  });
  openServers.push(server);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

async function writeRegistry(configRoot: string, serverDir: string, port: number): Promise<void> {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const record = {
    id: SERVER_ID,
    name: 'Monitored Server',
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
    port,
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

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test.beforeAll(async () => {
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-monitor-fixture-'));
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
  for (const socket of openSockets.splice(0)) {
    socket.destroy();
  }
  for (const server of openServers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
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

test('Monitoring shows real system data, unavailable-vs-zero server metrics, real ping and recent activity', async () => {
  test.setTimeout(60_000);
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const serverDir = await makeDataDir();
  await copyFile(fixtureJar, path.join(serverDir, 'server.jar'));
  await writeFile(path.join(serverDir, 'server.properties'), 'level-name=world\n', 'utf8');
  const port = await getFreePort();
  await writeRegistry(configRoot, serverDir, port);

  const { app, window } = await launchCubidock(configRoot);
  try {
    // System monitoring on Dashboard: real data, not zeros or placeholders.
    await expect(window.getByTestId('dashboard-uptime')).not.toHaveText('Unavailable');
    await expect(window.getByTestId('dashboard-memory')).not.toHaveText('Unavailable');
    await expect(window.getByTestId('dashboard-disk')).not.toHaveText('Unavailable');
    await expect(window.getByTestId('dashboard-memory')).toContainText('/');
    await expect(window.getByTestId('dashboard-disk')).toContainText('/');
    await expect
      .poll(async () => window.getByTestId('dashboard-cpu').textContent(), { timeout: 12_000 })
      .toMatch(/^\d+(\.\d+)?%$/);
    await expect(window.getByText('No recent activity yet.')).toBeVisible();

    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await expect(window.getByRole('heading', { level: 2, name: 'Monitored Server' })).toBeVisible();

    // Stopped server: metrics are Unavailable, never 0.
    await expect(window.getByTestId(`server-memory-${SERVER_ID}`)).toHaveText('Unavailable');
    await expect(window.getByTestId(`server-uptime-${SERVER_ID}`)).toHaveText('Unavailable');
    await expect(window.getByTestId(`server-players-${SERVER_ID}`)).toHaveText('Unavailable');

    // Start the real fixture process: memory and uptime become real values.
    await window.getByRole('button', { name: 'Start', exact: true }).click();
    const statusBadge = window.getByTestId(`server-status-${SERVER_ID}`);
    await expect(statusBadge).toHaveText('Running', { timeout: 15_000 });
    const running = await window.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            servers: {
              list: () => Promise<{ statuses: Array<{ serverId: string; pid: number | null }> }>;
            };
          };
        }
      ).cubidock;
      return api.servers.list();
    });
    const pid = running.statuses.find((item) => item.serverId === SERVER_ID)?.pid ?? null;
    if (pid !== null) {
      trackedPids.push(pid);
    }
    await expect
      .poll(async () => window.getByTestId(`server-memory-${SERVER_ID}`).textContent(), {
        timeout: 12_000,
      })
      .toMatch(/\d+(\.\d+)? (B|KB|MB|GB|TB)/);
    await expect
      .poll(async () => window.getByTestId(`server-uptime-${SERVER_ID}`).textContent(), {
        timeout: 12_000,
      })
      .toMatch(/\d+s/);
    // The fixture does not answer the Minecraft ping: players stay Unavailable (never 0).
    await expect(window.getByTestId(`server-players-${SERVER_ID}`)).toHaveText('Unavailable');

    // A real local Server List Ping responder on the server port yields real player counts.
    await startFakePingServer(port);
    await expect
      .poll(async () => window.getByTestId(`server-players-${SERVER_ID}`).textContent(), {
        timeout: 12_000,
      })
      .toBe('3 / 20');

    // Server detail page shows the same per-server metrics.
    await window.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${SERVER_ID}`);
    await expect(window.getByTestId('server-detail-memory')).toHaveText(/\d/);
    await expect(window.getByTestId('server-detail-uptime')).toHaveText(/\d+s/);
    await expect(window.getByTestId('server-detail-players')).toHaveText('3 / 20');
    await expect(window.getByText('Minecraft Java Edition', { exact: true })).toBeVisible();
    await expect(
      window.getByText(`localhost:${String(port)} (Port ${String(port)})`, { exact: true }),
    ).toBeVisible();
    const detailDirectory = window.getByTestId('server-meta-directory');
    await expect(detailDirectory).toHaveText(serverDir);
    await expect(detailDirectory).toHaveAttribute('title', serverDir);
    await expect(window.getByRole('tab', { name: 'Backups', exact: true })).toBeVisible();

    // Dashboard activity records the real start event.
    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    const activity = window.getByTestId('activity-list');
    await expect(activity).toContainText('Server started: Monitored Server');

    // Stop the server: metrics return to Unavailable and stop is recorded.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await window.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(statusBadge).toHaveText('Stopped', { timeout: 15_000 });
    await expect(window.getByTestId(`server-memory-${SERVER_ID}`)).toHaveText('Unavailable');
    await expect(window.getByTestId(`server-uptime-${SERVER_ID}`)).toHaveText('Unavailable');
    await expect(window.getByTestId(`server-players-${SERVER_ID}`)).toHaveText('Unavailable');

    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    await expect(window.getByTestId('activity-list')).toContainText(
      'Server stopped: Monitored Server',
    );
    const items = window.getByTestId('activity-item');
    await expect(items.first()).toContainText('Server stopped: Monitored Server');

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
