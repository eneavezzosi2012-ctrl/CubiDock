import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow, Dialog, IpcMain, IpcMainInvokeEvent, WebContents } from 'electron';
import { afterEach, describe, expect, it } from 'vitest';
import {
  registerIpcHandlers,
  type IpcHandlerDeps,
  type JavaDetectionLike,
  type MetadataClientLike,
} from '../../src/main/ipc';
import { createSettingsStore } from '../../src/modules/configuration/settings-store';
import type { ServerRuntime } from '../../src/modules/server-management/lifecycle';
import type {
  MetadataResult,
  VersionManifest,
} from '../../src/modules/server-management/mojang-metadata';
import { createServerStore } from '../../src/modules/server-management/server-store';
import { IPC_CHANNELS, type DirectoryPurpose, type FilePurpose } from '../../src/shared/ipc';
import type { MinecraftVersionDetails } from '../../src/shared/minecraft';
import type { ServerRecordV1 } from '../../src/shared/server-registry';
import type {
  InstallServerResult,
  ServerRuntimeSnapshot,
} from '../../src/shared/server-runtime';
import type { JavaValidationResult } from '../../src/modules/java-runtime/detection';

const DIR_DEFAULTS = {
  defaultServerDirectory: '/home/user/Documents/CubiDock/servers',
  downloadDirectory: '/home/user/Downloads/CubiDock',
};
const ALLOWED_URL = 'file:///opt/cubidock/dist/renderer/index.html';
const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';

const RECORD: ServerRecordV1 = {
  id: SERVER_ID,
  name: 'My Server',
  edition: 'java',
  versionId: '26.4.1',
  versionType: 'release',
  directory: '/home/user/Documents/CubiDock/servers/my-server',
  javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
  ramMinMb: 512,
  ramMaxMb: 2048,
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

const MANIFEST_RESULT: MetadataResult<VersionManifest> = {
  ok: true,
  value: {
    latestRelease: '26.4.1',
    versions: [
      {
        id: '26.4.1',
        type: 'release',
        url: 'https://piston-meta.mojang.com/v1/packages/2e78ccd27d8b41f8450ba452a9d47689ee544578/26.4.1.json',
        sha1: '2e78ccd27d8b41f8450ba452a9d47689ee544578',
        releaseTime: '2026-12-17T14:36:40+00:00',
        isLatestRelease: true,
      },
    ],
  },
};

const DETAILS_RESULT: MetadataResult<MinecraftVersionDetails> = {
  ok: true,
  value: {
    id: '26.4.1',
    versionType: 'release',
    requiredJavaMajor: 25,
    serverDownload: {
      url: 'https://piston-data.mojang.com/v1/objects/20079a472e74225dc17f924ae69eb7710b372f58/server.jar',
      sha1: '20079a472e74225dc17f924ae69eb7710b372f58',
      size: 64187408,
    },
  },
};

const STOPPED_SNAPSHOT: ServerRuntimeSnapshot = {
  serverId: SERVER_ID,
  status: 'stopped',
  pid: null,
  exitCode: null,
  signal: null,
  lastError: null,
  startedAt: null,
};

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
  shellCalls: string[];
  sentEvents: Array<{ channel: string; payload: unknown }>;
  runtimeCalls: Array<{ action: string; id: string }>;
  installCalls: unknown[];
  setDialogResult(result: { canceled: boolean; filePaths: string[] }): void;
  setDialogError(error: unknown): void;
  setShellError(error: unknown): void;
  setManifestResult(result: MetadataResult<VersionManifest>): void;
  setDetailsResult(result: MetadataResult<MinecraftVersionDetails>): void;
  setJavaDetectResult(result: Awaited<ReturnType<JavaDetectionLike['detectJavaRuntimes']>>): void;
  setJavaValidateResult(result: JavaValidationResult): void;
  setInstallResult(result: InstallServerResult): void;
  setRuntimeResult(result: Awaited<ReturnType<ServerRuntime['start']>>): void;
  setStatuses(statuses: ServerRuntimeSnapshot[]): void;
  trustedSender: WebContents;
  otherSender: WebContents;
  makeEvent(options?: { sender?: WebContents; frameUrl?: string | null; destroyed?: boolean }): IpcMainInvokeEvent;
  settingsPath: string;
  serverStore: ReturnType<typeof createServerStore>;
}

async function makeHarness(): Promise<TestHarness> {
  const dir = await makeTempDir();
  const handlers = new Map<string, Handler>();
  const dialogCalls: DialogCall[] = [];
  const shellCalls: string[] = [];
  const sentEvents: Array<{ channel: string; payload: unknown }> = [];
  const runtimeCalls: Array<{ action: string; id: string }> = [];
  const installCalls: unknown[] = [];
  const trustedSender = {
    id: 1,
    send: (channel: string, payload: unknown) => sentEvents.push({ channel, payload }),
    isDestroyed: () => false,
  } as unknown as WebContents;
  const otherSender = { id: 2 } as unknown as WebContents;
  let dialogResult: { canceled: boolean; filePaths: string[] } = { canceled: true, filePaths: [] };
  let dialogError: unknown = null;
  let shellError: unknown = null;
  let manifestResult: MetadataResult<VersionManifest> = MANIFEST_RESULT;
  let detailsResult: MetadataResult<MinecraftVersionDetails> = DETAILS_RESULT;
  let javaDetectResult: Awaited<ReturnType<JavaDetectionLike['detectJavaRuntimes']>> = [
    { path: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java', versionString: '25.0.5.1', major: 25 },
  ];
  let javaValidateResult: JavaValidationResult = {
    ok: true,
    runtime: { path: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java', versionString: '25.0.5.1', major: 25 },
  };
  let installResult: InstallServerResult = { ok: true, server: RECORD };
  let runtimeResult: Awaited<ReturnType<ServerRuntime['start']>> = {
    ok: true,
    snapshot: STOPPED_SNAPSHOT,
  };
  let statuses: ServerRuntimeSnapshot[] = [STOPPED_SNAPSHOT];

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

  const fakeShell = {
    openExternal: async (url: string) => {
      if (shellError !== null) {
        throw shellError;
      }
      shellCalls.push(url);
    },
  } as unknown as IpcHandlerDeps['shell'];

  const settingsStore = createSettingsStore({
    directory: dir,
    defaults: DIR_DEFAULTS,
    platform: 'posix',
  });
  const serverStore = createServerStore({ directory: dir, platform: 'posix' });

  const runtime: ServerRuntime = {
    list: async () => statuses,
    getSnapshot: () => null,
    start: async (id) => {
      runtimeCalls.push({ action: 'start', id });
      return runtimeResult;
    },
    stop: async (id) => {
      runtimeCalls.push({ action: 'stop', id });
      return runtimeResult;
    },
    restart: async (id) => {
      runtimeCalls.push({ action: 'restart', id });
      return runtimeResult;
    },
    sendCommand: async (id, command) => {
      runtimeCalls.push({ action: `send:${command}`, id });
      return { ok: true };
    },
    beginServerDelete: async () => ({ ok: true }),
    endServerDelete: () => undefined,
    shutdownAll: async () => undefined,
    dispose: () => undefined,
  };

  const metadataClient: MetadataClientLike = {
    fetchVersionManifest: async () => manifestResult,
    fetchVersionDetails: async () => detailsResult,
  };
  const javaDetection: JavaDetectionLike = {
    detectJavaRuntimes: async () => javaDetectResult,
    validateJavaExecutable: async () => javaValidateResult,
  };

  const deps: IpcHandlerDeps = {
    ipcMain: fakeIpcMain,
    dialog: fakeDialog,
    shell: fakeShell,
    settingsStore,
    serverStore,
    runtime,
    getTrustedWebContents: () => trustedSender,
    getWindow: () => null as unknown as BrowserWindow | null,
    isAllowedFrameUrl: (url) => url === ALLOWED_URL || url.startsWith(`${ALLOWED_URL}#`),
    platform: 'posix',
    metadataClient,
    javaDetection,
    installServerFn: async (options) => {
      installCalls.push(options);
      options.onProgress?.({ phase: 'metadata' });
      options.onProgress?.({ phase: 'done' });
      return installResult;
    },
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
    shellCalls,
    sentEvents,
    runtimeCalls,
    installCalls,
    setDialogResult(result) {
      dialogResult = result;
    },
    setDialogError(error) {
      dialogError = error;
    },
    setShellError(error) {
      shellError = error;
    },
    setManifestResult(result) {
      manifestResult = result;
    },
    setDetailsResult(result) {
      detailsResult = result;
    },
    setJavaDetectResult(result) {
      javaDetectResult = result;
    },
    setJavaValidateResult(result) {
      javaValidateResult = result;
    },
    setInstallResult(result) {
      installResult = result;
    },
    setRuntimeResult(result) {
      runtimeResult = result;
    },
    setStatuses(next) {
      statuses = next;
    },
    trustedSender,
    otherSender,
    makeEvent,
    settingsPath: path.join(dir, 'settings.json'),
    serverStore,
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
  it('registers exactly the M3 invoke channels', async () => {
    const harness = await makeHarness();
    const eventChannels: string[] = [
      IPC_CHANNELS.serversInstallProgress,
      IPC_CHANNELS.serversStatusChanged,
    ];
    const expected = Object.values(IPC_CHANNELS)
      .filter((channel) => !eventChannels.includes(channel))
      .sort();
    expect([...harness.handlers.keys()].sort()).toEqual(expected);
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

describe('dialog:select-file handler', () => {
  it('opens a file picker for the java purpose and validates the path', async () => {
    const harness = await makeHarness();
    harness.setDialogResult({ canceled: false, filePaths: ['/usr/lib/jvm/java-25/bin/java'] });
    const result = await harness.invoke(
      IPC_CHANNELS.dialogSelectFile,
      harness.makeEvent(),
      'java' satisfies FilePurpose,
    );
    expect(result).toEqual({ ok: true, canceled: false, path: '/usr/lib/jvm/java-25/bin/java' });
    expect(harness.dialogCalls[0]?.options).toEqual(
      expect.objectContaining({ title: 'Select Java executable', properties: ['openFile'] }),
    );

    harness.setDialogResult({ canceled: false, filePaths: ['relative/java'] });
    expect(
      await harness.invoke(IPC_CHANNELS.dialogSelectFile, harness.makeEvent(), 'java'),
    ).toEqual({ ok: false, error: { code: 'validation' } });

    for (const bad of ['server', '', null, {}]) {
      expect(
        await harness.invoke(IPC_CHANNELS.dialogSelectFile, harness.makeEvent(), bad),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(
      await harness.invoke(
        IPC_CHANNELS.dialogSelectFile,
        harness.makeEvent({ sender: harness.otherSender }),
        'java',
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});

describe('versions handlers', () => {
  it('returns the release list and maps metadata errors', async () => {
    const harness = await makeHarness();
    const result = await harness.invoke(IPC_CHANNELS.versionsList, harness.makeEvent());
    expect(result).toEqual({
      ok: true,
      latestRelease: '26.4.1',
      versions: [expect.objectContaining({ id: '26.4.1', isLatestRelease: true })],
    });

    harness.setManifestResult({ ok: false, error: { code: 'network', message: 'offline' } });
    expect(await harness.invoke(IPC_CHANNELS.versionsList, harness.makeEvent())).toEqual({
      ok: false,
      error: { code: 'network' },
    });
    expect(
      await harness.invoke(
        IPC_CHANNELS.versionsList,
        harness.makeEvent({ sender: harness.otherSender }),
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });

  it('returns version details and validates the version id', async () => {
    const harness = await makeHarness();
    const result = await harness.invoke(IPC_CHANNELS.versionsDetails, harness.makeEvent(), '26.4.1');
    expect(result).toEqual({ ok: true, details: DETAILS_RESULT.ok ? DETAILS_RESULT.value : null });

    for (const bad of ['../26.4.1', '', 42, null, {}]) {
      expect(
        await harness.invoke(IPC_CHANNELS.versionsDetails, harness.makeEvent(), bad),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(
      await harness.invoke(IPC_CHANNELS.versionsDetails, harness.makeEvent(), '0.0.0'),
    ).toEqual({ ok: false, error: { code: 'validation' } });

    harness.setDetailsResult({ ok: false, error: { code: 'hash_mismatch', message: 'bad hash' } });
    expect(
      await harness.invoke(IPC_CHANNELS.versionsDetails, harness.makeEvent(), '26.4.1'),
    ).toEqual({ ok: false, error: { code: 'hash_mismatch' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.versionsDetails,
        harness.makeEvent({ sender: harness.otherSender }),
        '26.4.1',
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});

describe('java handlers', () => {
  it('detects runtimes and validates a java executable', async () => {
    const harness = await makeHarness();
    expect(await harness.invoke(IPC_CHANNELS.javaDetect, harness.makeEvent())).toEqual({
      ok: true,
      runtimes: [
        { path: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java', versionString: '25.0.5.1', major: 25 },
      ],
    });
    expect(
      await harness.invoke(IPC_CHANNELS.javaValidate, harness.makeEvent(), '/usr/bin/java'),
    ).toEqual({
      ok: true,
      runtime: { path: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java', versionString: '25.0.5.1', major: 25 },
    });

    harness.setJavaValidateResult({ ok: false, error: { code: 'not_java' } });
    expect(
      await harness.invoke(IPC_CHANNELS.javaValidate, harness.makeEvent(), '/usr/bin/node'),
    ).toEqual({ ok: false, error: { code: 'not_java' } });
    for (const bad of [null, 42, {}, ['/usr/bin/java']]) {
      expect(
        await harness.invoke(IPC_CHANNELS.javaValidate, harness.makeEvent(), bad),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(
      await harness.invoke(
        IPC_CHANNELS.javaDetect,
        harness.makeEvent({ sender: harness.otherSender }),
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});

describe('servers handlers', () => {
  it('lists servers with runtime statuses and recovery info', async () => {
    const harness = await makeHarness();
    await harness.serverStore.add(RECORD);
    const result = await harness.invoke(IPC_CHANNELS.serversList, harness.makeEvent());
    expect(result).toEqual({
      ok: true,
      servers: [RECORD],
      statuses: [STOPPED_SNAPSHOT],
      recovery: null,
    });
    expect(
      await harness.invoke(
        IPC_CHANNELS.serversList,
        harness.makeEvent({ sender: harness.otherSender }),
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });

  it('requires eulaAccepted === true and a valid request shape for servers:install', async () => {
    const harness = await makeHarness();
    const validRequest = {
      config: { name: 'My Server' },
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
    };
    for (const eulaAccepted of [false, 'true', 1, null, undefined]) {
      const result = await harness.invoke(IPC_CHANNELS.serversInstall, harness.makeEvent(), {
        ...validRequest,
        eulaAccepted,
      });
      expect(result).toEqual({ ok: false, error: { code: 'eula_required' } });
    }
    expect(
      await harness.invoke(IPC_CHANNELS.serversInstall, harness.makeEvent(), {
        ...validRequest,
        extra: true,
      }),
    ).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversInstall, harness.makeEvent(), 'not-an-object'),
    ).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.serversInstall,
        harness.makeEvent({ sender: harness.otherSender }),
        validRequest,
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(harness.installCalls).toHaveLength(0);
  });

  it('installs through the installer and forwards progress to the trusted window', async () => {
    const harness = await makeHarness();
    const result = await harness.invoke(IPC_CHANNELS.serversInstall, harness.makeEvent(), {
      config: { name: 'My Server' },
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
    });
    expect(result).toEqual({ ok: true, server: RECORD });
    expect(harness.installCalls).toHaveLength(1);
    expect(harness.installCalls[0]).toMatchObject({
      config: { name: 'My Server' },
      versionId: '26.4.1',
      javaExecutablePath: '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
      eulaAccepted: true,
      platform: 'posix',
    });
    expect(harness.sentEvents).toEqual([
      { channel: IPC_CHANNELS.serversInstallProgress, payload: { phase: 'metadata' } },
      { channel: IPC_CHANNELS.serversInstallProgress, payload: { phase: 'done' } },
    ]);

    harness.setInstallResult({ ok: false, error: { code: 'java_incompatible' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversInstall, harness.makeEvent(), {
        config: { name: 'My Server' },
        versionId: '26.4.1',
        javaExecutablePath: '/usr/lib/jvm/java-21-openjdk-amd64/bin/java',
        eulaAccepted: true,
      }),
    ).toEqual({ ok: false, error: { code: 'java_incompatible' } });
  });

  it('routes start, stop and restart with a valid server id', async () => {
    const harness = await makeHarness();
    for (const [channel, action] of [
      [IPC_CHANNELS.serversStart, 'start'],
      [IPC_CHANNELS.serversStop, 'stop'],
      [IPC_CHANNELS.serversRestart, 'restart'],
    ] as const) {
      const result = await harness.invoke(channel, harness.makeEvent(), SERVER_ID);
      expect(result).toEqual({ ok: true, snapshot: STOPPED_SNAPSHOT });
      expect(harness.runtimeCalls[harness.runtimeCalls.length - 1]).toEqual({
        action,
        id: SERVER_ID,
      });
      for (const bad of ['not-a-uuid', '', null, 42, {}]) {
        expect(await harness.invoke(channel, harness.makeEvent(), bad)).toEqual({
          ok: false,
          error: { code: 'validation' },
        });
      }
      expect(
        await harness.invoke(channel, harness.makeEvent({ sender: harness.otherSender }), SERVER_ID),
      ).toEqual({ ok: false, error: { code: 'forbidden' } });
    }
  });
});

describe('links:open handler', () => {
  it('opens only allowlisted official links', async () => {
    const harness = await makeHarness();
    expect(await harness.invoke(IPC_CHANNELS.linksOpen, harness.makeEvent(), 'eula')).toEqual({
      ok: true,
    });
    expect(harness.shellCalls).toEqual(['https://aka.ms/MinecraftEULA']);

    for (const bad of ['https://example.com/', 'https://aka.ms/MinecraftEULA', 'other', null, 42]) {
      expect(await harness.invoke(IPC_CHANNELS.linksOpen, harness.makeEvent(), bad)).toEqual({
        ok: false,
        error: { code: 'validation' },
      });
    }
    expect(harness.shellCalls).toHaveLength(1);

    harness.setShellError(new Error('no browser'));
    expect(await harness.invoke(IPC_CHANNELS.linksOpen, harness.makeEvent(), 'adoptium')).toEqual({
      ok: false,
      error: { code: 'failed' },
    });
    expect(
      await harness.invoke(
        IPC_CHANNELS.linksOpen,
        harness.makeEvent({ sender: harness.otherSender }),
        'java',
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});
