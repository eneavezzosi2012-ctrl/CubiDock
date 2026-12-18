import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, configDirFor, launchCubidock, makeConfigRoot, removeDir } from './helpers';

const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';

const VALID_PROPERTIES = [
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
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-files-'));
  dataDirs.push(dir);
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

async function writeRegistry(configRoot: string, serverDir: string): Promise<void> {
  const configDir = configDirFor(configRoot);
  await mkdir(configDir, { recursive: true });
  const record = {
    id: SERVER_ID,
    name: 'File Server',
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

test('file manager browses, edits, saves, confirms deletes, protects files and blocks traversal and symlinks', async () => {
  const configRoot = await makeConfigRoot();
  configRoots.push(configRoot);
  const serverDir = await makeDataDir();
  const outsideDir = await makeDataDir();
  await writeFile(path.join(outsideDir, 'secret.txt'), 'outside secret\n', 'utf8');
  await writeFile(path.join(serverDir, 'server.jar'), 'jar-bytes', 'utf8');
  await writeFile(path.join(serverDir, 'eula.txt'), 'eula=true\n', 'utf8');
  await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
  await writeFile(path.join(serverDir, 'notes.txt'), 'hello\n', 'utf8');
  await writeFile(path.join(serverDir, 'script.sh'), 'echo no\n', 'utf8');
  await mkdir(path.join(serverDir, 'logs'));
  await writeFile(path.join(serverDir, 'logs', 'latest.log'), 'log line\n', 'utf8');
  await mkdir(path.join(serverDir, 'world'));
  await writeFile(path.join(serverDir, 'world', 'region.mca'), Buffer.from([0x01, 0x02, 0x03]));
  await mkdir(path.join(serverDir, 'empty-folder'));
  await symlink(path.join(outsideDir, 'secret.txt'), path.join(serverDir, 'leak.txt'));
  await symlink(outsideDir, path.join(serverDir, 'external-link'));
  await writeRegistry(configRoot, serverDir);

  const { app, window } = await launchCubidock(configRoot);
  try {
    const nav = window.getByRole('navigation', { name: 'Main navigation' });
    await nav.getByRole('link', { name: 'My Servers', exact: true }).click();
    const card = window
      .locator('.server-card')
      .filter({ has: window.getByRole('heading', { level: 2, name: 'File Server' }) });
    await card.getByRole('link', { name: 'Console', exact: true }).click();
    await expect.poll(() => window.url()).toContain(`#/servers/${SERVER_ID}`);
    await window.getByRole('tab', { name: 'Files', exact: true }).click();
    await expect(window.getByTestId('file-entry-notes.txt')).toBeVisible();

    // Protected files and symlinks cannot be edited or deleted in the generic file manager.
    const propertiesRow = window.getByTestId('file-entry-server.properties');
    await expect(propertiesRow).toContainText('Protected');
    await expect(propertiesRow).toContainText('Edit server.properties in the Configuration tab.');
    expect(await propertiesRow.getByRole('button').count()).toBe(0);

    const jarRow = window.getByTestId('file-entry-server.jar');
    await expect(jarRow).toContainText('Protected file. It cannot be edited or deleted here.');
    expect(await jarRow.getByRole('button').count()).toBe(0);
    const eulaRow = window.getByTestId('file-entry-eula.txt');
    await expect(eulaRow).toContainText('Protected file. It cannot be edited or deleted here.');
    expect(await eulaRow.getByRole('button').count()).toBe(0);

    for (const linkName of ['leak.txt', 'external-link']) {
      const row = window.getByTestId(`file-entry-${linkName}`);
      await expect(row).toContainText('Symbolic link');
      await expect(row).toContainText('Symbolic links cannot be opened or deleted here.');
      expect(await row.getByRole('button').count()).toBe(0);
    }

    // Browse into a folder, edit and save a text file on disk.
    await window.getByTestId('file-entry-logs').getByRole('button', { name: 'logs' }).click();
    await expect(window.getByTestId('file-entry-latest.log')).toBeVisible();
    await window.getByTestId('file-entry-latest.log').getByRole('button', { name: 'Edit' }).click();
    const editor = window.getByLabel('File content');
    await expect(editor).toHaveValue('log line\n');
    await editor.fill('updated log\n');
    await window.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(window.getByText('Saved.', { exact: true })).toBeVisible();
    expect(await readFile(path.join(serverDir, 'logs', 'latest.log'), 'utf8')).toBe('updated log\n');
    await window.getByRole('button', { name: 'Close editor', exact: true }).click();

    // Breadcrumb back to root, edit and save notes.txt.
    await window.getByRole('button', { name: 'Server directory', exact: true }).click();
    await expect(window.getByTestId('file-entry-notes.txt')).toBeVisible();
    await window.getByTestId('file-entry-notes.txt').getByRole('button', { name: 'Edit' }).click();
    await expect(editor).toHaveValue('hello\n');
    await editor.fill('edited notes\n');
    await window.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(window.getByText('Saved.', { exact: true })).toBeVisible();
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('edited notes\n');
    await window.getByRole('button', { name: 'Close editor', exact: true }).click();

    // Non-editable files cannot be opened in the editor.
    await window.getByTestId('file-entry-world').getByRole('button', { name: 'world' }).click();
    const mcaRow = window.getByTestId('file-entry-region.mca');
    await expect(mcaRow).toBeVisible();
    expect(await mcaRow.getByRole('button', { name: 'Edit' }).count()).toBe(0);
    expect(await mcaRow.getByRole('button', { name: 'Delete' }).count()).toBe(1);
    await window.getByRole('button', { name: 'Server directory', exact: true }).click();
    await expect(window.getByTestId('file-entry-script.sh')).toBeVisible();
    expect(
      await window.getByTestId('file-entry-script.sh').getByRole('button', { name: 'Edit' }).count(),
    ).toBe(0);

    // Delete an empty folder: cancel keeps it, confirm removes it.
    const emptyRow = window.getByTestId('file-entry-empty-folder');
    await emptyRow.getByRole('button', { name: 'Delete' }).click();
    const dialog = window.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Delete empty-folder?' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(await exists(path.join(serverDir, 'empty-folder'))).toBe(true);
    await emptyRow.getByRole('button', { name: 'Delete' }).click();
    await window.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(window.getByRole('dialog')).toBeHidden();
    await expect(window.getByTestId('file-entry-empty-folder')).toHaveCount(0);
    expect(await exists(path.join(serverDir, 'empty-folder'))).toBe(false);

    // Deleting a non-empty folder is refused with a clear message.
    await window.getByTestId('file-entry-world').getByRole('button', { name: 'Delete' }).click();
    await window
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete', exact: true })
      .click();
    await expect(
      window
        .getByRole('dialog')
        .getByRole('alert')
        .filter({ hasText: 'Only empty folders can be deleted. This folder is not empty.' }),
    ).toBeVisible();
    expect(await exists(path.join(serverDir, 'world', 'region.mca'))).toBe(true);
    await window.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();

    // Deleting a single file requires confirmation and removes it from disk.
    await window.getByTestId('file-entry-notes.txt').getByRole('button', { name: 'Delete' }).click();
    await window.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(window.getByRole('dialog')).toBeHidden();
    expect(await exists(path.join(serverDir, 'notes.txt'))).toBe(false);
    await expect(window.getByTestId('file-entry-notes.txt')).toHaveCount(0);

    // Forged IPC payloads are rejected in main; outside files stay intact.
    const forged = await window.evaluate(async (serverId: string) => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            files: {
              list: (id: string, target: string) => Promise<unknown>;
              read: (id: string, target: string) => Promise<unknown>;
              save: (id: string, target: string, content: string) => Promise<unknown>;
              delete: (id: string, target: string, confirmed: boolean) => Promise<unknown>;
            };
          };
        }
      ).cubidock;
      return {
        traversalList: await api.files.list(serverId, '../escape.txt'),
        traversalRead: await api.files.read(serverId, '../escape.txt'),
        traversalSave: await api.files.save(serverId, '../../escape.txt', 'x'),
        traversalDelete: await api.files.delete(serverId, '../outside', true),
        absoluteRead: await api.files.read(serverId, '/etc/passwd'),
        protectedRead: await api.files.read(serverId, 'server.properties'),
        protectedSave: await api.files.save(serverId, 'server.properties', 'server-port=1\n'),
        protectedDelete: await api.files.delete(serverId, 'server.jar', true),
        symlinkRead: await api.files.read(serverId, 'leak.txt'),
        unknownServer: await api.files.list('523e4567-e89b-12d3-a456-426614174000', ''),
      };
    }, SERVER_ID);
    expect(forged).toEqual({
      traversalList: { ok: false, error: { code: 'invalid_path' } },
      traversalRead: { ok: false, error: { code: 'invalid_path' } },
      traversalSave: { ok: false, error: { code: 'invalid_path' } },
      traversalDelete: { ok: false, error: { code: 'invalid_path' } },
      absoluteRead: { ok: false, error: { code: 'invalid_path' } },
      protectedRead: { ok: false, error: { code: 'protected_file' } },
      protectedSave: { ok: false, error: { code: 'protected_file' } },
      protectedDelete: { ok: false, error: { code: 'protected_file' } },
      symlinkRead: { ok: false, error: { code: 'symlink' } },
      unknownServer: { ok: false, error: { code: 'not_found' } },
    });
    expect(await readFile(path.join(outsideDir, 'secret.txt'), 'utf8')).toBe('outside secret\n');
    expect(await readFile(path.join(serverDir, 'server.properties'), 'utf8')).toBe(
      VALID_PROPERTIES,
    );

    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
