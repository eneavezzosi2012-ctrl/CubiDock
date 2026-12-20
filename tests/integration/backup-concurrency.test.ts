import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  BrowserWindow,
  Dialog,
  IpcMain,
  IpcMainInvokeEvent,
  Shell,
  WebContents,
} from 'electron';
import { afterEach, describe, expect, it } from 'vitest';
import { registerIpcHandlers, type IpcHandlerDeps } from '../../src/main/ipc';
import { createBackup, restoreBackup } from '../../src/modules/backups/backup-service';
import { createSettingsStore } from '../../src/modules/configuration/settings-store';
import { createServerRuntime, type ServerRuntime } from '../../src/modules/server-management/lifecycle';
import { createServerStore } from '../../src/modules/server-management/server-store';
import { IPC_CHANNELS } from '../../src/shared/ipc';
import type { ServerRecordV1 } from '../../src/shared/server-registry';

const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';
const ALLOWED_URL = 'file:///opt/cubidock/dist/renderer/index.html';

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

const VALID_PROPERTY_FIELDS = {
  port: '25570',
  maxPlayers: '20',
  gameMode: 'survival',
  difficulty: 'easy',
  worldName: 'world',
  motd: 'Updated MOTD',
  onlineMode: 'false',
  pvp: 'true',
  viewDistance: '10',
  whiteList: 'false',
};

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const tempDirs: string[] = [];
const runtimes: ServerRuntime[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-backup-lock-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const runtime of runtimes.splice(0)) {
    runtime.dispose();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

function makeRecord(directory: string): ServerRecordV1 {
  return {
    id: SERVER_ID,
    name: 'Locked Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory,
    javaExecutablePath: '/usr/bin/java',
    ramMinMb: 512,
    ramMaxMb: 2048,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'world',
    port: 25565,
    motd: 'Test',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
  };
}

describe('backup concurrency lock integration', () => {
  it('blocks start, delete, config save and a second backup while a backup or restore runs, and unblocks after success or failure', async () => {
    const root = await makeTempDir();
    const configDir = path.join(root, 'config');
    const serverDir = path.join(root, 'server');
    await mkdir(path.join(serverDir, 'world'), { recursive: true });
    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    await writeFile(path.join(serverDir, 'notes.txt'), 'initial', 'utf8');
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'world-v1', 'utf8');

    const serverStore = createServerStore({ directory: configDir, platform: 'posix' });
    expect((await serverStore.add(makeRecord(serverDir))).ok).toBe(true);
    const runtime = createServerRuntime({ serverStore, platform: 'posix' });
    runtimes.push(runtime);

    const handlers = new Map<
      string,
      (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown
    >();
    const ipcMain = {
      handle(
        channel: string,
        listener: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown,
      ) {
        handlers.set(channel, listener);
      },
    } as unknown as Pick<IpcMain, 'handle'>;
    const trustedFrame = { url: ALLOWED_URL, isDestroyed: () => false };
    const trustedSender = {
      id: 1,
      mainFrame: trustedFrame,
      send: () => undefined,
      isDestroyed: () => false,
    } as unknown as WebContents;
    const event = {
      sender: trustedSender,
      senderFrame: trustedFrame,
    } as unknown as IpcMainInvokeEvent;
    const invoke = (channel: string, ...args: unknown[]): Promise<unknown> => {
      const handler = handlers.get(channel);
      if (handler === undefined) {
        throw new Error(`No handler for ${channel}`);
      }
      return Promise.resolve(handler(event, ...args));
    };

    let createHold: Deferred<void> | null = null;
    let createEntered: Deferred<void> | null = null;
    let createFails = false;
    let restoreHold: Deferred<void> | null = null;
    let restoreEntered: Deferred<void> | null = null;
    let restoreFails = false;

    const deps: IpcHandlerDeps = {
      ipcMain,
      dialog: {} as unknown as Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>,
      shell: {} as unknown as Pick<Shell, 'openExternal' | 'openPath'>,
      settingsStore: createSettingsStore({
        directory: configDir,
        defaults: {
          defaultServerDirectory: path.join(root, 'servers'),
          downloadDirectory: path.join(root, 'downloads'),
        },
        platform: 'posix',
      }),
      serverStore,
      runtime,
      userDataDirectory: configDir,
      now: () => new Date('2026-12-20T12:00:00.000Z'),
      getTrustedWebContents: () => trustedSender,
      getWindow: () => null as unknown as BrowserWindow | null,
      isAllowedFrameUrl: (url) => url === ALLOWED_URL || url.startsWith(`${ALLOWED_URL}#`),
      platform: 'posix',
      backupCreate: async (options) => {
        createEntered?.resolve();
        if (createHold !== null) {
          await createHold.promise;
        }
        if (createFails) {
          return { ok: false, error: { code: 'io' } };
        }
        return createBackup(options);
      },
      backupRestore: async (options) => {
        restoreEntered?.resolve();
        if (restoreHold !== null) {
          await restoreHold.promise;
        }
        if (restoreFails) {
          return { ok: false, error: { code: 'io' } };
        }
        return restoreBackup(options);
      },
      onServerDeleted: () => undefined,
    };
    registerIpcHandlers(deps);

    const expectBlocked = async (): Promise<void> => {
      expect(await invoke(IPC_CHANNELS.serversStart, SERVER_ID)).toEqual({
        ok: false,
        error: { code: 'busy' },
      });
      expect(
        await invoke(IPC_CHANNELS.serversDelete, {
          serverId: SERVER_ID,
          mode: 'remove_only',
          confirmed: true,
        }),
      ).toEqual({ ok: false, error: { code: 'busy' } });
      expect(
        await invoke(IPC_CHANNELS.configSave, SERVER_ID, VALID_PROPERTY_FIELDS),
      ).toEqual({ ok: false, error: { code: 'busy' } });
      expect(await invoke(IPC_CHANNELS.backupsCreate, SERVER_ID)).toEqual({
        ok: false,
        error: { code: 'busy' },
      });
      expect(
        await invoke(IPC_CHANNELS.backupsRestore, {
          serverId: SERVER_ID,
          fileName: 'backup-20261220-120000.tar.gz',
          confirmed: true,
        }),
      ).toEqual({ ok: false, error: { code: 'busy' } });
      expect(
        await invoke(IPC_CHANNELS.backupsDelete, {
          serverId: SERVER_ID,
          fileName: 'backup-20261220-120000.tar.gz',
          confirmed: true,
        }),
      ).toEqual({ ok: false, error: { code: 'busy' } });
      expect(
        await invoke(IPC_CHANNELS.filesSave, SERVER_ID, 'notes.txt', 'changed'),
      ).toEqual({ ok: false, error: { code: 'busy' } });
      expect(
        await invoke(IPC_CHANNELS.filesDelete, SERVER_ID, 'notes.txt', true),
      ).toEqual({ ok: false, error: { code: 'busy' } });
    };
    const expectUnlocked = async (): Promise<void> => {
      expect(
        await invoke(IPC_CHANNELS.configSave, SERVER_ID, VALID_PROPERTY_FIELDS),
      ).toEqual({ ok: true });
      expect(await invoke(IPC_CHANNELS.serversStart, SERVER_ID)).toEqual({
        ok: false,
        error: { code: 'missing_jar' },
      });
    };

    // 1. Backup in progress blocks all listed operations.
    createHold = deferred<void>();
    createEntered = deferred<void>();
    const pendingCreate = invoke(IPC_CHANNELS.backupsCreate, SERVER_ID);
    await createEntered.promise;
    expect(runtime.isServerBusy(SERVER_ID)).toBe(true);
    await expectBlocked();
    createHold.resolve();
    const created = await pendingCreate;
    expect(created).toMatchObject({ ok: true, backup: { readable: true, worldDirectory: 'world' } });
    expect(runtime.isServerBusy(SERVER_ID)).toBe(false);
    const fileName = (created as { ok: true; backup: { fileName: string } }).backup.fileName;
    await expectUnlocked();

    // 2. A failed backup releases the lock.
    createHold = deferred<void>();
    createEntered = deferred<void>();
    createFails = true;
    const pendingFailedCreate = invoke(IPC_CHANNELS.backupsCreate, SERVER_ID);
    await createEntered.promise;
    expect(await invoke(IPC_CHANNELS.serversStart, SERVER_ID)).toEqual({
      ok: false,
      error: { code: 'busy' },
    });
    createHold.resolve();
    expect(await pendingFailedCreate).toEqual({ ok: false, error: { code: 'io' } });
    expect(runtime.isServerBusy(SERVER_ID)).toBe(false);
    createHold = null;
    createEntered = null;
    createFails = false;
    await expectUnlocked();

    // 3. Restore in progress blocks all listed operations and unblocks after success.
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'world-v2', 'utf8');
    restoreHold = deferred<void>();
    restoreEntered = deferred<void>();
    const pendingRestore = invoke(IPC_CHANNELS.backupsRestore, {
      serverId: SERVER_ID,
      fileName,
      confirmed: true,
    });
    await restoreEntered.promise;
    expect(runtime.isServerBusy(SERVER_ID)).toBe(true);
    await expectBlocked();
    restoreHold.resolve();
    const restored = await pendingRestore;
    expect(restored).toMatchObject({ ok: true, backup: { fileName } });
    expect(runtime.isServerBusy(SERVER_ID)).toBe(false);
    await expectUnlocked();
    expect(await readFile(path.join(serverDir, 'world', 'level.dat'), 'utf8')).toBe('world-v1');

    // 4. A failed restore releases the lock.
    restoreHold = deferred<void>();
    restoreEntered = deferred<void>();
    restoreFails = true;
    const pendingFailedRestore = invoke(IPC_CHANNELS.backupsRestore, {
      serverId: SERVER_ID,
      fileName,
      confirmed: true,
    });
    await restoreEntered.promise;
    expect(
      await invoke(IPC_CHANNELS.backupsCreate, SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    restoreHold.resolve();
    expect(await pendingFailedRestore).toEqual({ ok: false, error: { code: 'io' } });
    expect(runtime.isServerBusy(SERVER_ID)).toBe(false);
    await expectUnlocked();

    // 5. Delete works again after all locks are released.
    expect(
      await invoke(IPC_CHANNELS.serversDelete, {
        serverId: SERVER_ID,
        mode: 'remove_only',
        confirmed: true,
      }),
    ).toMatchObject({ ok: true, mode: 'remove_only' });
  });
});
