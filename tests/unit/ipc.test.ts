import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow, Dialog, IpcMain, IpcMainInvokeEvent, WebContents } from 'electron';
import { afterEach, describe, expect, it } from 'vitest';
import { registerIpcHandlers, type IpcHandlerDeps } from '../../src/main/ipc';
import { createSettingsStore } from '../../src/modules/configuration/settings-store';
import { IPC_CHANNELS, type DirectoryPurpose } from '../../src/shared/ipc';

const DIR_DEFAULTS = {
  defaultServerDirectory: '/home/user/Documents/CubiDock/servers',
  downloadDirectory: '/home/user/Downloads/CubiDock',
};
const ALLOWED_URL = 'file:///opt/cubidock/dist/renderer/index.html';

type Handler = (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-ipc-'));
  tempDirs.push(dir);
  return dir;
}

interface DialogCall {
  options: unknown;
  hasWindow: boolean;
}

interface TestHarness {
  invoke(channel: string, event: IpcMainInvokeEvent, ...args: unknown[]): Promise<unknown>;
  handlers: Map<string, Handler>;
  dialogCalls: DialogCall[];
  setDialogResult(result: { canceled: boolean; filePaths: string[] }): void;
  setDialogError(error: unknown): void;
  trustedSender: WebContents;
  otherSender: WebContents;
  makeEvent(options?: { sender?: WebContents; frameUrl?: string | null; destroyed?: boolean }): IpcMainInvokeEvent;
  settingsPath: string;
}

async function makeHarness(): Promise<TestHarness> {
  const dir = await makeTempDir();
  const handlers = new Map<string, Handler>();
  const dialogCalls: DialogCall[] = [];
  const trustedSender = { id: 1 } as unknown as WebContents;
  const otherSender = { id: 2 } as unknown as WebContents;
  let dialogResult: { canceled: boolean; filePaths: string[] } = { canceled: true, filePaths: [] };
  let dialogError: unknown = null;

  const fakeIpcMain = {
    handle(channel: string, listener: Handler) {
      handlers.set(channel, listener);
    },
  } as unknown as Pick<IpcMain, 'handle'>;

  const fakeDialog = {
    showOpenDialog: async (...args: unknown[]) => {
      const hasWindow = args.length > 1;
      dialogCalls.push({ options: args[args.length - 1], hasWindow });
      if (dialogError !== null) {
        throw dialogError;
      }
      return dialogResult;
    },
  } as unknown as Pick<Dialog, 'showOpenDialog'>;

  const settingsStore = createSettingsStore({
    directory: dir,
    defaults: DIR_DEFAULTS,
    platform: 'posix',
  });

  const deps: IpcHandlerDeps = {
    ipcMain: fakeIpcMain,
    dialog: fakeDialog,
    settingsStore,
    getTrustedWebContents: () => trustedSender,
    getWindow: () => null as unknown as BrowserWindow | null,
    isAllowedFrameUrl: (url) => url === ALLOWED_URL || url.startsWith(`${ALLOWED_URL}#`),
    platform: 'posix',
  };
  registerIpcHandlers(deps);

  const makeEvent: TestHarness['makeEvent'] = (options = {}) => {
    const sender = options.sender ?? trustedSender;
    const frameUrl = 'frameUrl' in options ? options.frameUrl : ALLOWED_URL;
    return {
      sender,
      senderFrame:
        frameUrl === null
          ? null
          : { url: frameUrl, isDestroyed: () => options.destroyed ?? false },
    } as unknown as IpcMainInvokeEvent;
  };

  return {
    invoke(channel, event, ...args) {
      const handler = handlers.get(channel);
      if (handler === undefined) {
        throw new Error(`No handler for ${channel}`);
      }
      return Promise.resolve(handler(event, ...args));
    },
    handlers,
    dialogCalls,
    setDialogResult(result) {
      dialogResult = result;
    },
    setDialogError(error) {
      dialogError = error;
    },
    trustedSender,
    otherSender,
    makeEvent,
    settingsPath: path.join(dir, 'settings.json'),
  };
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('IPC registration', () => {
  it('registers exactly the three M2 channels', async () => {
    const harness = await makeHarness();
    expect([...harness.handlers.keys()].sort()).toEqual(
      [
        IPC_CHANNELS.settingsGet,
        IPC_CHANNELS.settingsUpdate,
        IPC_CHANNELS.dialogSelectDirectory,
      ].sort(),
    );
  });
});

describe('settings:get handler', () => {
  it('returns defaults for a trusted sender', async () => {
    const harness = await makeHarness();
    const result = await harness.invoke(IPC_CHANNELS.settingsGet, harness.makeEvent());
    expect(result).toEqual({
      ok: true,
      settings: expect.objectContaining({ theme: 'light', language: 'en' }),
      recovery: null,
      settingsFilePath: harness.settingsPath,
    });
  });

  it('rejects untrusted senders and bad frames', async () => {
    const harness = await makeHarness();
    const cases = [
      harness.makeEvent({ sender: harness.otherSender }),
      harness.makeEvent({ frameUrl: 'file:///etc/passwd' }),
      harness.makeEvent({ frameUrl: 'about:blank' }),
      harness.makeEvent({ frameUrl: null }),
      harness.makeEvent({ destroyed: true }),
    ];
    for (const event of cases) {
      expect(await harness.invoke(IPC_CHANNELS.settingsGet, event)).toEqual({
        ok: false,
        error: { code: 'forbidden' },
      });
    }
  });
});

describe('settings:update handler', () => {
  it('persists a valid patch from a trusted sender', async () => {
    const harness = await makeHarness();
    const result = await harness.invoke(IPC_CHANNELS.settingsUpdate, harness.makeEvent(), {
      theme: 'dark',
    });
    expect(result).toEqual({
      ok: true,
      settings: expect.objectContaining({ theme: 'dark' }),
    });
    const onDisk = JSON.parse(await readFile(harness.settingsPath, 'utf8')) as {
      theme: string;
    };
    expect(onDisk.theme).toBe('dark');
  });

  it('rejects invalid payloads without writing', async () => {
    const harness = await makeHarness();
    const badPayloads: unknown[] = [
      { theme: 'neon' },
      { ram: { minRamMb: 4096, maxRamMb: 2048 } },
      { ram: { minRamMb: 10, maxRamMb: 20 } },
      { defaultServerDirectory: 'relative/path' },
      { notifications: 'yes' },
      { logRetentionDays: 0 },
      { language: 'fr' },
      { unknownKey: true },
      { schemaVersion: 2 },
      JSON.parse('{"__proto__": {"polluted": true}}') as unknown,
      null,
      'text',
      [],
    ];
    for (const payload of badPayloads) {
      const result = await harness.invoke(IPC_CHANNELS.settingsUpdate, harness.makeEvent(), payload);
      expect(result).toEqual({
        ok: false,
        error: { code: 'validation', issues: expect.any(Array) },
      });
    }
    // Wrong argument count too.
    expect(await harness.invoke(IPC_CHANNELS.settingsUpdate, harness.makeEvent())).toEqual({
      ok: false,
      error: { code: 'validation', issues: expect.any(Array) },
    });
    expect(await readdir(path.dirname(harness.settingsPath))).toEqual([]);
  });

  it('rejects untrusted senders without writing', async () => {
    const harness = await makeHarness();
    const result = await harness.invoke(
      IPC_CHANNELS.settingsUpdate,
      harness.makeEvent({ sender: harness.otherSender }),
      { theme: 'dark' },
    );
    expect(result).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(await readdir(path.dirname(harness.settingsPath))).toEqual([]);
  });

  it('returns an io error without crashing when the store cannot write', async () => {
    const harness = await makeHarness();
    // Make the settings path a directory so the atomic rename fails.
    const { mkdir } = await import('node:fs/promises');
    await mkdir(harness.settingsPath);
    const result = await harness.invoke(IPC_CHANNELS.settingsUpdate, harness.makeEvent(), {
      theme: 'dark',
    });
    expect(result).toEqual({ ok: false, error: { code: 'io' } });
  });
});

describe('dialog:select-directory handler', () => {
  it('opens the picker for a valid purpose and returns the selected path', async () => {
    const harness = await makeHarness();
    harness.setDialogResult({ canceled: false, filePaths: ['/tmp/selected-dir'] });
    const result = await harness.invoke(
      IPC_CHANNELS.dialogSelectDirectory,
      harness.makeEvent(),
      'server' satisfies DirectoryPurpose,
    );
    expect(result).toEqual({ ok: true, canceled: false, path: '/tmp/selected-dir' });
    expect(harness.dialogCalls).toHaveLength(1);
    expect(harness.dialogCalls[0]?.options).toEqual(
      expect.objectContaining({
        title: 'Select default server directory',
        properties: ['openDirectory', 'createDirectory'],
      }),
    );
  });

  it('maps the download purpose title and handles cancel', async () => {
    const harness = await makeHarness();
    harness.setDialogResult({ canceled: true, filePaths: [] });
    const result = await harness.invoke(
      IPC_CHANNELS.dialogSelectDirectory,
      harness.makeEvent(),
      'download' satisfies DirectoryPurpose,
    );
    expect(result).toEqual({ ok: true, canceled: true, path: null });
    expect(harness.dialogCalls[0]?.options).toEqual(
      expect.objectContaining({ title: 'Select download directory' }),
    );
  });

  it('rejects invalid purposes and untrusted senders without opening the dialog', async () => {
    const harness = await makeHarness();
    for (const bad of ['bad', '', null, {}, ['server']]) {
      expect(
        await harness.invoke(IPC_CHANNELS.dialogSelectDirectory, harness.makeEvent(), bad),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(
      await harness.invoke(
        IPC_CHANNELS.dialogSelectDirectory,
        harness.makeEvent({ frameUrl: 'https://example.com/' }),
        'server',
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(harness.dialogCalls).toHaveLength(0);
  });

  it('rejects a non-absolute path returned by the dialog', async () => {
    const harness = await makeHarness();
    harness.setDialogResult({ canceled: false, filePaths: ['relative/path'] });
    const result = await harness.invoke(
      IPC_CHANNELS.dialogSelectDirectory,
      harness.makeEvent(),
      'server',
    );
    expect(result).toEqual({ ok: false, error: { code: 'validation' } });
  });

  it('returns an io error when the dialog throws', async () => {
    const harness = await makeHarness();
    harness.setDialogError(new Error('dialog failed'));
    const result = await harness.invoke(
      IPC_CHANNELS.dialogSelectDirectory,
      harness.makeEvent(),
      'server',
    );
    expect(result).toEqual({ ok: false, error: { code: 'io' } });
  });
});
