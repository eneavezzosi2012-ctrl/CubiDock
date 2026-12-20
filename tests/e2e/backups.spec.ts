import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { expect, test, type Page } from '@playwright/test';
import { verifyBackupArchive } from '../../src/modules/backups/archive';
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
let fixtureJar = '';
let fixtureBuildDir = '';

const PROPERTIES = [
  'server-port=25570',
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

interface SnapshotLike {
  serverId: string;
  status: string;
  pid: number | null;
}

interface ServersListLike {
  ok: boolean;
  statuses: SnapshotLike[];
}

async function makeDataDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-backups-'));
  dataDirs.push(dir);
  return dir;
}

async function setupServerDir(options: { withFixtureJar: boolean }): Promise<string> {
  const dir = await makeDataDir();
  await writeFile(path.join(dir, 'server.properties'), PROPERTIES, 'utf8');
  await writeFile(path.join(dir, 'eula.txt'), 'eula=true\n', 'utf8');
  await writeFile(path.join(dir, 'whitelist.json'), '[]\n', 'utf8');
  await writeFile(path.join(dir, 'ops.json'), '[]\n', 'utf8');
  await mkdir(path.join(dir, 'logs'), { recursive: true });
  await writeFile(path.join(dir, 'logs', 'latest.log'), 'log line\n', 'utf8');
  await mkdir(path.join(dir, 'crash-reports'), { recursive: true });
  await writeFile(path.join(dir, 'crash-reports', 'old.txt'), 'crash\n', 'utf8');
  await mkdir(path.join(dir, 'world', 'region'), { recursive: true });
  await mkdir(path.join(dir, 'world', 'empty-dir'), { recursive: true });
  await writeFile(path.join(dir, 'world', 'level.dat'), 'world-v1', 'utf8');
  await writeFile(path.join(dir, 'world', 'region', 'r.0.0.mca'), 'region-v1', 'utf8');
  if (options.withFixtureJar) {
    await copyFile(fixtureJar, path.join(dir, 'server.jar'));
  } else {
    await writeFile(path.join(dir, 'server.jar'), 'jar-bytes', 'utf8');
  }
  return dir;
}

async function writeRegistry(
  configRoot: string,
  serverDir: string,
  port: number,
): Promise<void> {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const record = {
    id: SERVER_ID,
    name: 'Backup Server',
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

async function readStatuses(window: Page): Promise<SnapshotLike[]> {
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
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-backup-fixture-'));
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

test('Backups page creates, restores and deletes real backups, detects damage and protects backups/ in Files', async () => {
  test.setTimeout(60_000);
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const serverDir = await setupServerDir({ withFixtureJar: false });
  await writeRegistry(configRoot, serverDir, 25571);

  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'Backups', exact: true }).click();
    await expect(window.getByRole('heading', { level: 1, name: 'Backups' })).toBeVisible();
    await expect(window.locator('#backups-server-select')).toHaveValue(SERVER_ID);
    await expect(window.getByTestId('backups-panel')).toBeVisible();
    await expect(window.getByText('No backups yet.')).toBeVisible();

    // Create a real backup while stopped.
    await window.getByTestId('backup-create').click();
    const notice = window.getByTestId('backup-notice');
    await expect(notice).toContainText('Backup created: backup-');
    const noticeText = (await notice.textContent()) ?? '';
    const fileName = /Backup created: (backup-\d{8}-\d{6}(?:-\d+)?\.tar\.gz)/.exec(noticeText)?.[1];
    expect(fileName).toBeDefined();
    if (fileName === undefined) {
      return;
    }
    const archivePath = path.join(serverDir, 'backups', fileName);
    const archiveInfo = await stat(archivePath);
    expect(archiveInfo.isFile()).toBe(true);
    expect(archiveInfo.size).toBeGreaterThan(0);
    const magic = await readFile(archivePath);
    expect(magic[0]).toBe(0x1f);
    expect(magic[1]).toBe(0x8b);

    const verified = await verifyBackupArchive(archivePath, 'posix');
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      const paths = verified.manifest.files.map((file) => file.path);
      expect(paths).toEqual(
        expect.arrayContaining([
          'server.properties',
          'eula.txt',
          'whitelist.json',
          'ops.json',
          'world/level.dat',
          'world/region/r.0.0.mca',
        ]),
      );
      for (const forbidden of ['server.jar', 'logs/latest.log', 'crash-reports/old.txt']) {
        expect(paths).not.toContain(forbidden);
      }
    }
    await expect(window.getByTestId(`backup-item-${fileName}`)).toContainText('Created');
    await expect(window.getByTestId(`backup-item-${fileName}`)).toContainText('Size');

    // Change the live files after the backup.
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'world-v2', 'utf8');
    await writeFile(path.join(serverDir, 'world', 'stale.txt'), 'stale', 'utf8');
    await rm(path.join(serverDir, 'world', 'region', 'r.0.0.mca'));
    await writeFile(
      path.join(serverDir, 'server.properties'),
      PROPERTIES.replace('motd=A Minecraft Server', 'motd=Changed'),
      'utf8',
    );

    // Restore requires explicit confirmation: Cancel changes nothing.
    await window.getByTestId(`backup-restore-${fileName}`).click();
    const dialog = window.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: 'Restore backup?' })).toBeVisible();
    await expect(dialog).toContainText('creates and verifies a safety backup first');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(window.getByRole('dialog')).toBeHidden();
    expect(await readFile(path.join(serverDir, 'world', 'level.dat'), 'utf8')).toBe('world-v2');

    // Confirm restore: world and configs are replaced, safety backup is created.
    await window.getByTestId(`backup-restore-${fileName}`).click();
    await window.getByTestId('restore-confirm').click();
    await expect(window.getByRole('dialog')).toBeHidden();
    const restoredNotice = window.getByTestId('backup-notice');
    await expect(restoredNotice).toContainText('Backup restored. Safety backup created: backup-');
    const restoredText = (await restoredNotice.textContent()) ?? '';
    const safetyName = /Safety backup created: (backup-\d{8}-\d{6}(?:-\d+)?\.tar\.gz)/.exec(
      restoredText,
    )?.[1];
    expect(safetyName).toBeDefined();
    if (safetyName === undefined) {
      return;
    }
    expect(await readFile(path.join(serverDir, 'world', 'level.dat'), 'utf8')).toBe('world-v1');
    expect(await readFile(path.join(serverDir, 'world', 'region', 'r.0.0.mca'), 'utf8')).toBe(
      'region-v1',
    );
    await expect(stat(path.join(serverDir, 'world', 'stale.txt'))).rejects.toThrow();
    expect((await stat(path.join(serverDir, 'world', 'empty-dir'))).isDirectory()).toBe(true);
    const restoredProperties = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(restoredProperties).toContain('motd=A Minecraft Server');
    expect(restoredProperties).not.toContain('motd=Changed');
    expect(await readFile(path.join(serverDir, 'server.jar'), 'utf8')).toBe('jar-bytes');
    expect(await readFile(path.join(serverDir, 'logs', 'latest.log'), 'utf8')).toBe('log line\n');
    expect(await readFile(path.join(serverDir, 'crash-reports', 'old.txt'), 'utf8')).toBe('crash\n');
    expect((await readdir(path.join(serverDir, 'backups'))).sort()).toEqual(
      [fileName, safetyName].sort(),
    );
    await expect(window.getByTestId(`backup-item-${safetyName}`)).toBeVisible();
    expect((await readdir(serverDir)).some((name) => name.startsWith('.cubidock-restore-'))).toBe(
      false,
    );

    // Delete with confirmation: Cancel keeps the backup, confirm deletes it.
    await window.getByTestId(`backup-delete-${safetyName}`).click();
    const deleteDialog = window.getByRole('dialog');
    await expect(deleteDialog.getByRole('heading', { name: 'Delete backup?' })).toBeVisible();
    await deleteDialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect(await readdir(path.join(serverDir, 'backups'))).toContain(safetyName);
    await window.getByTestId(`backup-delete-${safetyName}`).click();
    await window.getByTestId('delete-backup-confirm').click();
    await expect(window.getByRole('dialog')).toBeHidden();
    await expect(window.getByTestId('backup-notice')).toContainText(`Backup deleted: ${safetyName}`);
    expect(await readdir(path.join(serverDir, 'backups'))).toEqual([fileName]);
    await expect(window.getByTestId(`backup-item-${safetyName}`)).toHaveCount(0);

    // Damaged archive: restore from the UI reports the damage and keeps the live world.
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'live-after-damage', 'utf8');
    await writeFile(archivePath, 'corrupted backup bytes', 'utf8');
    await window.getByTestId(`backup-restore-${fileName}`).click();
    await window.getByTestId('restore-confirm').click();
    await expect(window.getByTestId('restore-error')).toContainText(
      'The backup archive is damaged or not valid and cannot be restored.',
    );
    expect(await readFile(path.join(serverDir, 'world', 'level.dat'), 'utf8')).toBe(
      'live-after-damage',
    );
    await window.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(window.getByText('Damaged backup file')).toBeVisible();
    await expect(window.getByTestId(`backup-restore-${fileName}`)).toBeDisabled();

    // Forged IPC payloads are rejected in main.
    const forged = await window.evaluate(async (payload) => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            backups: {
              restore: (request: unknown) => Promise<unknown>;
              list: (id: string) => Promise<unknown>;
            };
            files: {
              delete: (id: string, target: string, confirmed: boolean) => Promise<unknown>;
              read: (id: string, target: string) => Promise<unknown>;
              save: (id: string, target: string, content: string) => Promise<unknown>;
            };
          };
        }
      ).cubidock;
      return {
        traversalRestore: await api.backups.restore({
          serverId: payload.serverId,
          fileName: '../escape.tar.gz',
          confirmed: true,
        }),
        unconfirmedRestore: await api.backups.restore({
          serverId: payload.serverId,
          fileName: payload.fileName,
          confirmed: false,
        }),
        unknownServer: await api.backups.list('223e4567-e89b-12d3-a456-426614174000'),
        fileDelete: await api.files.delete(payload.serverId, `backups/${payload.fileName}`, true),
        fileRead: await api.files.read(payload.serverId, `backups/${payload.fileName}`),
        fileSave: await api.files.save(payload.serverId, `backups/${payload.fileName}`, 'x'),
      };
    }, { serverId: SERVER_ID, fileName });
    expect(forged.traversalRestore).toEqual({ ok: false, error: { code: 'validation' } });
    expect(forged.unconfirmedRestore).toEqual({ ok: false, error: { code: 'validation' } });
    expect(forged.unknownServer).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(forged.fileDelete).toEqual({ ok: false, error: { code: 'protected_directory' } });
    expect(forged.fileRead).toEqual({ ok: false, error: { code: 'protected_directory' } });
    expect(forged.fileSave).toEqual({ ok: false, error: { code: 'protected_directory' } });
    expect(await readFile(archivePath, 'utf8')).toBe('corrupted backup bytes');

    // Files tab shows backups/ as protected and refuses to open it.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await window.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${SERVER_ID}`);
    await window.getByRole('tab', { name: 'Files', exact: true }).click();
    const backupsRow = window.getByTestId('file-entry-backups');
    await expect(backupsRow).toContainText(
      'The backups folder is protected. Manage backups from the Backups tab.',
    );
    await expect(backupsRow.getByRole('button', { name: 'Delete', exact: true })).toHaveCount(0);
    await backupsRow.getByRole('button', { name: 'backups', exact: true }).click();
    await expect(window.getByText('The backups folder is protected. Manage backups from the Backups tab.')).toBeVisible();
    expect(await readdir(path.join(serverDir, 'backups'))).toEqual([fileName]);

    // Dashboard activity shows the real backup events.
    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    const activity = window.getByTestId('activity-list');
    await expect(activity).toContainText(`Backup created for Backup Server: ${fileName}`);
    await expect(activity).toContainText(`Backup restored for Backup Server: ${fileName}`);
    await expect(activity).toContainText(`Backup deleted for Backup Server: ${safetyName}`);

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('Creating and restoring backups require a stopped server; activity persists across restarts', async () => {
  test.setTimeout(60_000);
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const serverDir = await setupServerDir({ withFixtureJar: true });
  await writeRegistry(configRoot, serverDir, 25572);

  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await window.getByRole('button', { name: 'Start', exact: true }).click();
    const statusBadge = window.getByTestId(`server-status-${SERVER_ID}`);
    await expect(statusBadge).toHaveText('Running', { timeout: 15_000 });
    const runningStatus = (await readStatuses(window)).find((item) => item.serverId === SERVER_ID);
    if (runningStatus?.pid != null) {
      trackedPids.push(runningStatus.pid);
    }

    await nav.getByRole('link', { name: 'Backups', exact: true }).click();
    await expect(window.getByTestId('backups-panel')).toBeVisible();
    await expect(window.getByTestId('backup-create')).toBeDisabled();
    await expect(
      window.getByText('Stop the server before creating or restoring backups.'),
    ).toBeVisible();

    const forgedWhileRunning = await window.evaluate(async (serverId) => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            backups: {
              create: (id: string) => Promise<unknown>;
              restore: (request: unknown) => Promise<unknown>;
            };
          };
        }
      ).cubidock;
      return {
        create: await api.backups.create(serverId),
        restore: await api.backups.restore({
          serverId,
          fileName: 'backup-20261220-101530.tar.gz',
          confirmed: true,
        }),
      };
    }, SERVER_ID);
    expect(forgedWhileRunning).toEqual({
      create: { ok: false, error: { code: 'server_active' } },
      restore: { ok: false, error: { code: 'server_active' } },
    });

    // Stop the fixture server, then backup and activity work.
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    await window.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(statusBadge).toHaveText('Stopped', { timeout: 15_000 });
    await nav.getByRole('link', { name: 'Backups', exact: true }).click();
    await expect(window.getByTestId('backup-create')).toBeEnabled();
    await window.getByTestId('backup-create').click();
    await expect(window.getByTestId('backup-notice')).toContainText('Backup created: backup-');

    await nav.getByRole('link', { name: 'Dashboard', exact: true }).click();
    const activity = window.getByTestId('activity-list');
    await expect(activity).toContainText('Server started: Backup Server');
    await expect(activity).toContainText('Server stopped: Backup Server');
    await expect(activity).toContainText('Backup created for Backup Server: backup-');

    const activityOnDisk = JSON.parse(
      await readFile(path.join(configDirFor(configRoot), 'activity.json'), 'utf8'),
    ) as { schemaVersion: number; events: Array<{ type: string }> };
    expect(activityOnDisk.schemaVersion).toBe(1);
    expect(activityOnDisk.events.map((event) => event.type)).toEqual(
      expect.arrayContaining(['server_started', 'server_stopped', 'backup_created']),
    );

    await app.close();

    // Restart the app: backups and activity persist.
    const relaunched = await launchCubidock(configRoot);
    try {
      const relaunchActivity = relaunched.window.getByTestId('activity-list');
      await expect(relaunchActivity).toContainText('Server started: Backup Server');
      await expect(relaunchActivity).toContainText('Backup created for Backup Server: backup-');
      const relaunchNav = relaunched.window.getByRole('navigation', { name: 'Main navigation' });
      await relaunchNav.getByRole('link', { name: 'Backups', exact: true }).click();
      await expect(relaunched.window.getByTestId('backup-list')).toContainText('backup-');
      await relaunched.app.close();
    } catch (error) {
      await closeApp(relaunched.app);
      throw error;
    }
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
