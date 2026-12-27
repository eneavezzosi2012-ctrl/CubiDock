import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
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
import type { NetworkingManager } from '../../src/modules/networking/provider';
import type { UpdateFetchResponseLike } from '../../src/modules/update-checking/release-check';
import {
  createUpdateService,
  type UpdateService,
} from '../../src/modules/update-checking/update-service';
import type { NetworkingStatusSnapshot } from '../../src/shared/networking';
import { createConsoleHub, type ConsoleHub } from '../../src/modules/logging/console-hub';
import type { ServerRuntime } from '../../src/modules/server-management/lifecycle';
import type {
  MetadataResult,
  VersionManifest,
} from '../../src/modules/server-management/mojang-metadata';
import { createServerStore } from '../../src/modules/server-management/server-store';
import { IPC_CHANNELS, type DirectoryPurpose, type FilePurpose } from '../../src/shared/ipc';
import type { MinecraftVersionDetails } from '../../src/shared/minecraft';
import type { MonitoringSnapshot } from '../../src/shared/monitoring';
import type { BedrockServerRecord, ServerRecordV1 } from '../../src/shared/server-registry';
import type {
  InstallServerResult,
  SendCommandResult,
  ServerRuntimeSnapshot,
} from '../../src/shared/server-runtime';
import type { JavaValidationResult } from '../../src/modules/java-runtime/detection';
import type { PathPlatform } from '../../src/shared/settings';

const PLATFORM: PathPlatform = process.platform === 'win32' ? 'win32' : 'posix';
const TEST_JAVA_PATH =
  PLATFORM === 'win32'
    ? 'C:\\Program Files\\Eclipse Adoptium\\jdk-25\\bin\\java.exe'
    : '/usr/lib/jvm/java-25-openjdk-amd64/bin/java';
const TEST_JAVA_21_PATH =
  PLATFORM === 'win32'
    ? 'C:\\Program Files\\Eclipse Adoptium\\jdk-21\\bin\\java.exe'
    : '/usr/lib/jvm/java-21-openjdk-amd64/bin/java';
const TEST_NON_JAVA_PATH =
  PLATFORM === 'win32' ? 'C:\\Program Files\\nodejs\\node.exe' : '/usr/bin/node';
const TEST_SELECTED_DIR =
  PLATFORM === 'win32' ? 'C:\\Users\\user\\CubiDock' : '/tmp/selected-dir';
const DIR_DEFAULTS =
  PLATFORM === 'win32'
    ? {
        defaultServerDirectory: 'C:\\Users\\user\\Documents\\CubiDock\\servers',
        downloadDirectory: 'C:\\Users\\user\\Downloads\\CubiDock',
      }
    : {
        defaultServerDirectory: '/home/user/Documents/CubiDock/servers',
        downloadDirectory: '/home/user/Downloads/CubiDock',
      };
const ALLOWED_URL = 'file:///opt/cubidock/dist/renderer/index.html';
const SERVER_ID = '123e4567-e89b-12d3-a456-426614174000';
const OTHER_SERVER_ID = '223e4567-e89b-12d3-a456-426614174000';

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

const RECORD: ServerRecordV1 = {
  id: SERVER_ID,
  name: 'My Server',
  edition: 'java',
  versionId: '26.4.1',
  versionType: 'release',
  directory: path.join(DIR_DEFAULTS.defaultServerDirectory, 'my-server'),
  javaExecutablePath: TEST_JAVA_PATH,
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

const BEDROCK_RECORD: BedrockServerRecord = {
  id: OTHER_SERVER_ID,
  name: 'My Bedrock Server',
  edition: 'bedrock',
  versionId: '1.26.71.1',
  versionType: 'release',
  directory: path.join(DIR_DEFAULTS.defaultServerDirectory, 'my-bedrock-server'),
  port: 19132,
  udpPorts: '',
  maxPlayers: 10,
  gameMode: 'survival',
  difficulty: 'easy',
  worldName: 'Bedrock level',
  serverName: 'Dedicated Server',
  onlineMode: true,
  allowList: true,
  viewDistance: 32,
  licenseAcceptedAt: '2026-12-21T09:00:00.000Z',
  createdAt: '2026-12-21T09:00:00.000Z',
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
  saveDialogCalls: DialogCall[];
  shellCalls: string[];
  openPathCalls: string[];
  sentEvents: Array<{ channel: string; payload: unknown }>;
  runtimeCalls: Array<{ action: string; id: string }>;
  installCalls: unknown[];
  importCalls: unknown[];
  consoleHub: ConsoleHub;
  setDialogResult(result: { canceled: boolean; filePaths: string[] }): void;
  setSaveDialogResult(result: { canceled: boolean; filePath?: string }): void;
  setDialogError(error: unknown): void;
  setShellError(error: unknown): void;
  setOpenPathResult(result: string): void;
  setManifestResult(result: MetadataResult<VersionManifest>): void;
  setDetailsResult(result: MetadataResult<MinecraftVersionDetails>): void;
  setJavaDetectResult(result: Awaited<ReturnType<JavaDetectionLike['detectJavaRuntimes']>>): void;
  setJavaValidateResult(result: JavaValidationResult): void;
  setInstallResult(result: InstallServerResult): void;
  setRuntimeResult(result: Awaited<ReturnType<ServerRuntime['start']>>): void;
  setSendCommandResult(result: SendCommandResult): void;
  setBeginDeleteResult(result: Awaited<ReturnType<ServerRuntime['beginServerDelete']>>): void;
  setRuntimeSnapshot(snapshot: ServerRuntimeSnapshot | null): void;
  setStatuses(statuses: ServerRuntimeSnapshot[]): void;
  setMonitoringSnapshot(snapshot: MonitoringSnapshot): void;
  setBackupLockHeld(value: boolean): void;
  isBackupLockHeld(): boolean;
  trustedSender: WebContents;
  otherSender: WebContents;
  makeEvent(options?: { sender?: WebContents; frameUrl?: string | null; destroyed?: boolean }): IpcMainInvokeEvent;
  settingsPath: string;
  serverStore: ReturnType<typeof createServerStore>;
  dataDir: string;
}

async function makeHarness(
  options: {
    nodePlatform?: string;
    importBedrockFn?: NonNullable<IpcHandlerDeps['importBedrockFn']>;
    networking?: NetworkingManager;
    updateService?: UpdateService;
    windowsStore?: boolean;
  } = {},
): Promise<TestHarness> {
  const dir = await makeTempDir();
  const handlers = new Map<string, Handler>();
  const dialogCalls: DialogCall[] = [];
  const saveDialogCalls: DialogCall[] = [];
  const shellCalls: string[] = [];
  const openPathCalls: string[] = [];
  const sentEvents: Array<{ channel: string; payload: unknown }> = [];
  const runtimeCalls: Array<{ action: string; id: string }> = [];
  const installCalls: unknown[] = [];
  const importCalls: unknown[] = [];
  const consoleHub = createConsoleHub({
    now: () => new Date(2026, 11, 18, 9, 5, 7),
    onLine: (line) => sentEvents.push({ channel: IPC_CHANNELS.serversConsoleLine, payload: line }),
  });
  const trustedFrame = { url: ALLOWED_URL, isDestroyed: () => false };
  const trustedSender = {
    id: 1,
    mainFrame: trustedFrame,
    send: (channel: string, payload: unknown) => sentEvents.push({ channel, payload }),
    isDestroyed: () => false,
  } as unknown as WebContents;
  const otherSender = { id: 2 } as unknown as WebContents;
  let dialogResult: { canceled: boolean; filePaths: string[] } = { canceled: true, filePaths: [] };
  let saveDialogResult: { canceled: boolean; filePath?: string } = { canceled: true };
  let dialogError: unknown = null;
  let shellError: unknown = null;
  let openPathResult = '';
  let sendCommandResult: SendCommandResult = { ok: true };
  let beginDeleteResult: Awaited<ReturnType<ServerRuntime['beginServerDelete']>> = { ok: true };
  let currentSnapshot: ServerRuntimeSnapshot | null = null;
  let backupLockHeld = false;
  let manifestResult: MetadataResult<VersionManifest> = MANIFEST_RESULT;
  let detailsResult: MetadataResult<MinecraftVersionDetails> = DETAILS_RESULT;
  let javaDetectResult: Awaited<ReturnType<JavaDetectionLike['detectJavaRuntimes']>> = [
    { path: TEST_JAVA_PATH, versionString: '25.0.5.1', major: 25 },
  ];
  let javaValidateResult: JavaValidationResult = {
    ok: true,
    runtime: { path: TEST_JAVA_PATH, versionString: '25.0.5.1', major: 25 },
  };
  let installResult: InstallServerResult = { ok: true, server: RECORD };
  let runtimeResult: Awaited<ReturnType<ServerRuntime['start']>> = {
    ok: true,
    snapshot: STOPPED_SNAPSHOT,
  };
  let statuses: ServerRuntimeSnapshot[] = [STOPPED_SNAPSHOT];
  let monitoringSnapshot: MonitoringSnapshot = {
    timestamp: '2026-12-18T09:05:07.000Z',
    system: {
      cpuPercent: null,
      memoryTotalBytes: null,
      memoryUsedBytes: null,
      diskTotalBytes: null,
      diskUsedBytes: null,
      systemUptimeSeconds: null,
    },
    servers: [],
  };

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
    showSaveDialog: async (...args: unknown[]) => {
      const hasWindow = args.length > 1;
      saveDialogCalls.push({ options: args[args.length - 1], hasWindow });
      if (dialogError !== null) {
        throw dialogError;
      }
      return saveDialogResult;
    },
  } as unknown as Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;

  const fakeShell = {
    openExternal: async (url: string) => {
      if (shellError !== null) {
        throw shellError;
      }
      shellCalls.push(url);
    },
    openPath: async (target: string) => {
      if (shellError !== null) {
        throw shellError;
      }
      openPathCalls.push(target);
      return openPathResult;
    },
  } as unknown as IpcHandlerDeps['shell'];

  const settingsStore = createSettingsStore({
    directory: dir,
    defaults: DIR_DEFAULTS,
    platform: PLATFORM,
  });
  const serverStore = createServerStore({ directory: dir, platform: PLATFORM });

  const runtime: ServerRuntime = {
    list: async () => statuses,
    getSnapshot: () => currentSnapshot,
    start: async (id) => {
      runtimeCalls.push({ action: 'start', id });
      if (backupLockHeld) {
        return { ok: false, error: { code: 'busy' } };
      }
      return runtimeResult;
    },
    stop: async (id) => {
      runtimeCalls.push({ action: 'stop', id });
      if (backupLockHeld) {
        return { ok: false, error: { code: 'busy' } };
      }
      return runtimeResult;
    },
    restart: async (id) => {
      runtimeCalls.push({ action: 'restart', id });
      if (backupLockHeld) {
        return { ok: false, error: { code: 'busy' } };
      }
      return runtimeResult;
    },
    sendCommand: async (id, command) => {
      runtimeCalls.push({ action: `send:${command}`, id });
      return sendCommandResult;
    },
    beginServerDelete: async () => {
      if (backupLockHeld) {
        return { ok: false, error: { code: 'busy' } };
      }
      return beginDeleteResult;
    },
    endServerDelete: () => undefined,
    beginServerBackup: (id) => {
      runtimeCalls.push({ action: 'beginBackup', id });
      if (backupLockHeld) {
        return { ok: false, error: { code: 'busy' } };
      }
      const snapshot = currentSnapshot ?? STOPPED_SNAPSHOT;
      if (
        snapshot.status === 'starting' ||
        snapshot.status === 'running' ||
        snapshot.status === 'stopping'
      ) {
        return { ok: false, error: { code: 'server_active' } };
      }
      backupLockHeld = true;
      return { ok: true };
    },
    endServerBackup: (id) => {
      runtimeCalls.push({ action: 'endBackup', id });
      backupLockHeld = false;
    },
    isServerBusy: () => backupLockHeld,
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
    consoleHub,
    monitoringPoller: {
      getLatest: () => monitoringSnapshot,
      collectNow: async () => monitoringSnapshot,
    },
    userDataDirectory: dir,
    now: () => new Date(2026, 11, 18, 9, 5, 7),
    getTrustedWebContents: () => trustedSender,
    getWindow: () => null as unknown as BrowserWindow | null,
    isAllowedFrameUrl: (url) => url === ALLOWED_URL || url.startsWith(`${ALLOWED_URL}#`),
    platform: PLATFORM,
    nodePlatform: options.nodePlatform ?? process.platform,
    metadataClient,
    javaDetection,
    installServerFn: async (installOptions) => {
      installCalls.push(installOptions);
      installOptions.onProgress?.({ phase: 'metadata' });
      installOptions.onProgress?.({ phase: 'done' });
      return installResult;
    },
    importBedrockFn: async (importOptions) => {
      importCalls.push(importOptions);
      if (options.importBedrockFn !== undefined) {
        return options.importBedrockFn(importOptions);
      }
      return { ok: false, error: { code: 'io' } };
    },
    ...(options.networking !== undefined ? { networking: options.networking } : {}),
    ...(options.updateService !== undefined ? { updateService: options.updateService } : {}),
    ...(options.windowsStore !== undefined ? { windowsStore: options.windowsStore } : {}),
  };
  registerIpcHandlers(deps);

  const makeEvent: TestHarness['makeEvent'] = (options = {}) => {
    const sender = options.sender ?? trustedSender;
    const frameUrl = 'frameUrl' in options ? options.frameUrl : ALLOWED_URL;
    const destroyed = options.destroyed ?? false;
    let senderFrame: unknown;
    if (frameUrl === null) {
      senderFrame = null;
    } else if (sender === trustedSender && frameUrl === ALLOWED_URL && !destroyed) {
      senderFrame = trustedFrame;
    } else {
      senderFrame = { url: frameUrl, isDestroyed: () => destroyed };
    }
    return {
      sender,
      senderFrame,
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
    saveDialogCalls,
    shellCalls,
    openPathCalls,
    sentEvents,
    runtimeCalls,
    installCalls,
    importCalls,
    consoleHub,
    dataDir: dir,
    setDialogResult(result) {
      dialogResult = result;
    },
    setSaveDialogResult(result) {
      saveDialogResult = result;
    },
    setDialogError(error) {
      dialogError = error;
    },
    setShellError(error) {
      shellError = error;
    },
    setOpenPathResult(result) {
      openPathResult = result;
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
    setSendCommandResult(result) {
      sendCommandResult = result;
    },
    setBeginDeleteResult(result) {
      beginDeleteResult = result;
    },
    setRuntimeSnapshot(snapshot) {
      currentSnapshot = snapshot;
    },
    setStatuses(next) {
      statuses = next;
    },
    setMonitoringSnapshot(next) {
      monitoringSnapshot = next;
    },
    setBackupLockHeld(value) {
      backupLockHeld = value;
    },
    isBackupLockHeld() {
      return backupLockHeld;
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
  it('registers exactly the invoke IPC channels', async () => {
    const harness = await makeHarness();
    const eventChannels: string[] = [
      IPC_CHANNELS.serversInstallProgress,
      IPC_CHANNELS.serversStatusChanged,
      IPC_CHANNELS.serversConsoleLine,
      IPC_CHANNELS.monitoringSnapshot,
      IPC_CHANNELS.activityChanged,
      IPC_CHANNELS.networkingStatusChanged,
    ];
    const expected = Object.values(IPC_CHANNELS)
      .filter((channel) => !eventChannels.includes(channel))
      .sort();
    expect([...harness.handlers.keys()].sort()).toEqual(expected);
  });
});

describe('app:environment handler', () => {
  it('reports the injected windowsStore flag without simulating a Store runtime', async () => {
    const store = await makeHarness({ windowsStore: true });
    expect(await store.invoke(IPC_CHANNELS.appEnvironment, store.makeEvent())).toEqual({
      ok: true,
      windowsStore: true,
    });
    const github = await makeHarness({ windowsStore: false });
    expect(await github.invoke(IPC_CHANNELS.appEnvironment, github.makeEvent())).toEqual({
      ok: true,
      windowsStore: false,
    });
  });

  it('rejects untrusted senders and extra arguments', async () => {
    const harness = await makeHarness({ windowsStore: false });
    expect(
      await harness.invoke(
        IPC_CHANNELS.appEnvironment,
        harness.makeEvent({ sender: harness.otherSender }),
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(
      await harness.invoke(IPC_CHANNELS.appEnvironment, harness.makeEvent(), 'extra'),
    ).toEqual({ ok: false, error: { code: 'validation' } });
  });

  it('refuses update IPC handlers in the Store build', async () => {
    const updateService = createUpdateService({
      installedVersion: '0.1.0',
      fetchFn: async (): Promise<UpdateFetchResponseLike> => {
        throw new Error('Store build must not fetch GitHub releases');
      },
    });
    const store = await makeHarness({ windowsStore: true, updateService });
    const storeEvent = store.makeEvent();
    expect(await store.invoke(IPC_CHANNELS.updateCheck, storeEvent)).toEqual({
      ok: false,
      error: { code: 'store_managed' },
    });
    expect(
      await store.invoke(IPC_CHANNELS.updateOpenRelease, storeEvent, 'v0.2.0'),
    ).toEqual({ ok: false, error: { code: 'store_managed' } });
    expect(store.shellCalls).toHaveLength(0);

    const github = await makeHarness({ windowsStore: false, updateService });
    const githubEvent = github.makeEvent();
    expect(await github.invoke(IPC_CHANNELS.updateOpenRelease, githubEvent, 'v0.2.0')).toEqual({
      ok: false,
      error: { code: 'forbidden' },
    });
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

  it('rejects events from a frame that is not the trusted main frame', async () => {
    const harness = await makeHarness();
    const event = {
      sender: harness.trustedSender,
      senderFrame: { url: ALLOWED_URL, isDestroyed: () => false },
    } as unknown as IpcMainInvokeEvent;
    expect(await harness.invoke(IPC_CHANNELS.settingsGet, event)).toEqual({
      ok: false,
      error: { code: 'forbidden' },
    });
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
    harness.setDialogResult({ canceled: false, filePaths: [TEST_SELECTED_DIR] });
    const result = await harness.invoke(
      IPC_CHANNELS.dialogSelectDirectory,
      harness.makeEvent(),
      'server' satisfies DirectoryPurpose,
    );
    expect(result).toEqual({ ok: true, canceled: false, path: TEST_SELECTED_DIR });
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
    harness.setDialogResult({ canceled: false, filePaths: [TEST_JAVA_PATH] });
    const result = await harness.invoke(
      IPC_CHANNELS.dialogSelectFile,
      harness.makeEvent(),
      'java' satisfies FilePurpose,
    );
    expect(result).toEqual({ ok: true, canceled: false, path: TEST_JAVA_PATH });
    expect(harness.dialogCalls[0]?.options).toEqual(
      expect.objectContaining({ title: 'Select Java executable', properties: ['openFile'] }),
    );

    harness.setDialogResult({ canceled: false, filePaths: [path.join(harness.dataDir, 'bedrock.zip')] });
    const zipResult = await harness.invoke(
      IPC_CHANNELS.dialogSelectFile,
      harness.makeEvent(),
      'bedrockZip' satisfies FilePurpose,
    );
    expect(zipResult).toEqual({
      ok: true,
      canceled: false,
      path: path.join(harness.dataDir, 'bedrock.zip'),
    });
    expect(harness.dialogCalls[1]?.options).toEqual(
      expect.objectContaining({
        title: 'Select Bedrock Dedicated Server ZIP',
        properties: ['openFile'],
        filters: [{ name: 'ZIP archives', extensions: ['zip'] }],
      }),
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
        { path: TEST_JAVA_PATH, versionString: '25.0.5.1', major: 25 },
      ],
    });
    expect(
      await harness.invoke(IPC_CHANNELS.javaValidate, harness.makeEvent(), TEST_JAVA_PATH),
    ).toEqual({
      ok: true,
      runtime: { path: TEST_JAVA_PATH, versionString: '25.0.5.1', major: 25 },
    });

    harness.setJavaValidateResult({ ok: false, error: { code: 'not_java' } });
    expect(
      await harness.invoke(IPC_CHANNELS.javaValidate, harness.makeEvent(), TEST_NON_JAVA_PATH),
    ).toEqual({ ok: false, error: { code: 'not_java' } });
    for (const bad of [null, 42, {}, [TEST_JAVA_PATH]]) {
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
      javaExecutablePath: TEST_JAVA_PATH,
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
      javaExecutablePath: TEST_JAVA_PATH,
      eulaAccepted: true,
    });
    expect(result).toEqual({ ok: true, server: RECORD });
    expect(harness.installCalls).toHaveLength(1);
    expect(harness.installCalls[0]).toMatchObject({
      config: { name: 'My Server' },
      versionId: '26.4.1',
      javaExecutablePath: TEST_JAVA_PATH,
      eulaAccepted: true,
      platform: PLATFORM,
    });
    expect(harness.sentEvents).toEqual([
      { channel: IPC_CHANNELS.serversInstallProgress, payload: { phase: 'metadata' } },
      { channel: IPC_CHANNELS.serversInstallProgress, payload: { phase: 'done' } },
      {
        channel: IPC_CHANNELS.activityChanged,
        payload: [
          expect.objectContaining({
            type: 'server_created',
            serverId: SERVER_ID,
            serverName: 'My Server',
            detail: '26.4.1',
          }),
        ],
      },
    ]);

    harness.setInstallResult({ ok: false, error: { code: 'java_incompatible' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversInstall, harness.makeEvent(), {
        config: { name: 'My Server' },
        versionId: '26.4.1',
        javaExecutablePath: TEST_JAVA_21_PATH,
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

let serverCounter = 0;

async function addRealServer(harness: TestHarness): Promise<string> {
  serverCounter += 1;
  const serverDir = path.join(harness.dataDir, `server-${String(serverCounter)}`);
  await mkdir(serverDir, { recursive: true });
  const added = await harness.serverStore.add({ ...RECORD, directory: serverDir });
  expect(added.ok).toBe(true);
  return serverDir;
}

async function addBedrockServer(harness: TestHarness): Promise<string> {
  serverCounter += 1;
  const serverDir = path.join(harness.dataDir, `bedrock-${String(serverCounter)}`);
  await mkdir(serverDir, { recursive: true });
  const added = await harness.serverStore.add({ ...BEDROCK_RECORD, directory: serverDir });
  expect(added.ok).toBe(true);
  return serverDir;
}

describe('servers:console handlers', () => {
  it('returns history only for registered servers and validates payloads', async () => {
    const harness = await makeHarness();
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleHistory, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    await harness.serverStore.add(RECORD);
    harness.consoleHub.append(SERVER_ID, 'stdout', 'line one');
    const result = await harness.invoke(
      IPC_CHANNELS.serversConsoleHistory,
      harness.makeEvent(),
      SERVER_ID,
    );
    expect(result).toMatchObject({
      ok: true,
      lines: [{ serverId: SERVER_ID, seq: 1, stream: 'stdout', text: 'line one' }],
    });
    for (const bad of ['not-a-uuid', '', null, 42, {}]) {
      expect(
        await harness.invoke(IPC_CHANNELS.serversConsoleHistory, harness.makeEvent(), bad),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(
      await harness.invoke(
        IPC_CHANNELS.serversConsoleHistory,
        harness.makeEvent({ sender: harness.otherSender }),
        SERVER_ID,
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });

  it('routes console commands to the registered runtime and logs system errors', async () => {
    const harness = await makeHarness();
    await harness.serverStore.add(RECORD);
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleSend, harness.makeEvent(), SERVER_ID, '  say hi  '),
    ).toEqual({ ok: true });
    expect(harness.runtimeCalls[harness.runtimeCalls.length - 1]).toEqual({
      action: 'send:say hi',
      id: SERVER_ID,
    });
    for (const bad of ['stop\nop test', '', '   ', 'x'.repeat(513), 42, null]) {
      expect(
        await harness.invoke(IPC_CHANNELS.serversConsoleSend, harness.makeEvent(), SERVER_ID, bad),
        String(bad),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleSend, harness.makeEvent(), OTHER_SERVER_ID, 'list'),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    harness.setSendCommandResult({ ok: false, error: { code: 'not_running' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleSend, harness.makeEvent(), SERVER_ID, 'list'),
    ).toEqual({ ok: false, error: { code: 'not_running' } });
    const lastEvent = harness.sentEvents[harness.sentEvents.length - 1];
    expect(lastEvent).toMatchObject({
      channel: IPC_CHANNELS.serversConsoleLine,
      payload: {
        serverId: SERVER_ID,
        stream: 'system',
        text: 'Command failed: the server is not running.',
      },
    });
    expect(
      await harness.invoke(
        IPC_CHANNELS.serversConsoleSend,
        harness.makeEvent({ sender: harness.otherSender }),
        SERVER_ID,
        'list',
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });

  it('exports the console through the save dialog', async () => {
    const harness = await makeHarness();
    await harness.serverStore.add(RECORD);
    harness.consoleHub.append(SERVER_ID, 'stdout', 'Done (1.2s)!');
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleExport, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: true, canceled: true, path: null });
    expect(harness.saveDialogCalls).toHaveLength(1);
    expect(
      (harness.saveDialogCalls[0]?.options as { defaultPath?: string }).defaultPath,
    ).toBe(
      path.join(DIR_DEFAULTS.downloadDirectory, 'my-server-console-20261218-090507.log'),
    );
    const exportPath = path.join(harness.dataDir, 'export.log');
    harness.setSaveDialogResult({ canceled: false, filePath: exportPath });
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleExport, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: true, canceled: false, path: exportPath });
    expect(await readFile(exportPath, 'utf8')).toBe('[09:05:07] Done (1.2s)!\n');
    harness.setSaveDialogResult({ canceled: false, filePath: 'relative.log' });
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleExport, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleExport, harness.makeEvent(), OTHER_SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversConsoleExport, harness.makeEvent(), 'bad'),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.serversConsoleExport,
        harness.makeEvent({ sender: harness.otherSender }),
        SERVER_ID,
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});

describe('servers:open-directory handler', () => {
  it('opens only a registered, existing, non-symlink server directory', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    expect(
      await harness.invoke(IPC_CHANNELS.serversOpenDirectory, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: true });
    expect(harness.openPathCalls).toEqual([serverDir]);
    harness.setOpenPathResult('no file manager');
    expect(
      await harness.invoke(IPC_CHANNELS.serversOpenDirectory, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'open_failed' } });
    harness.setOpenPathResult('');
    harness.setShellError(new Error('boom'));
    expect(
      await harness.invoke(IPC_CHANNELS.serversOpenDirectory, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'open_failed' } });
    harness.setShellError(null);
    expect(
      await harness.invoke(IPC_CHANNELS.serversOpenDirectory, harness.makeEvent(), 'bad'),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversOpenDirectory, harness.makeEvent(), OTHER_SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.serversOpenDirectory,
        harness.makeEvent({ sender: harness.otherSender }),
        SERVER_ID,
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });

  it('refuses a symlinked directory and reports a missing directory', async () => {
    const harness = await makeHarness();
    const external = path.join(harness.dataDir, 'external');
    await mkdir(external);
    const linkPath = path.join(harness.dataDir, 'linked-server');
    await symlink(external, linkPath);
    await harness.serverStore.add({ ...RECORD, directory: linkPath });
    expect(
      await harness.invoke(IPC_CHANNELS.serversOpenDirectory, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    await harness.serverStore.remove(SERVER_ID);
    await harness.serverStore.add({ ...RECORD, directory: path.join(harness.dataDir, 'missing') });
    expect(
      await harness.invoke(IPC_CHANNELS.serversOpenDirectory, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(harness.openPathCalls).toEqual([]);
  });
});

describe('servers:delete handler', () => {
  it('removes only the list entry and forgets console history for remove_only', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'notes.txt'), 'keep me', 'utf8');
    harness.consoleHub.append(SERVER_ID, 'stdout', 'line');
    const result = await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
      serverId: SERVER_ID,
      mode: 'remove_only',
      confirmed: true,
    });
    expect(result).toEqual({
      ok: true,
      mode: 'remove_only',
      directoryDeleted: false,
      directoryMissing: false,
    });
    expect(await harness.serverStore.list()).toEqual([]);
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('keep me');
    expect(harness.consoleHub.history(SERVER_ID)).toEqual([]);
  });

  it('deletes disk files only with exact confirmName and confirmed=true', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'server.jar'), 'jar', 'utf8');
    expect(
      await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        mode: 'delete_files',
        confirmed: true,
        confirmName: 'Wrong',
      }),
    ).toEqual({ ok: false, error: { code: 'confirm_name_mismatch' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        mode: 'delete_files',
        confirmed: false,
        confirmName: 'My Server',
      }),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(await readFile(path.join(serverDir, 'server.jar'), 'utf8')).toBe('jar');
    const result = await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
      serverId: SERVER_ID,
      mode: 'delete_files',
      confirmed: true,
      confirmName: 'My Server',
    });
    expect(result).toEqual({
      ok: true,
      mode: 'delete_files',
      directoryDeleted: true,
      directoryMissing: false,
    });
    expect(await harness.serverStore.list()).toEqual([]);
    expect(await readdir(harness.dataDir)).not.toContain(path.basename(serverDir));
  });

  it('enforces payload validation, status gate and server lookup in main', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'notes.txt'), 'keep me', 'utf8');
    for (const payload of [
      null,
      'text',
      [],
      { serverId: SERVER_ID, mode: 'remove_only', confirmed: true, extra: true },
      { serverId: 'bad', mode: 'remove_only', confirmed: true },
      { serverId: SERVER_ID, mode: 'bad', confirmed: true },
    ]) {
      expect(
        await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), payload),
        JSON.stringify(payload),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    harness.setBeginDeleteResult({ ok: false, error: { code: 'server_active' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        mode: 'remove_only',
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'server_active' } });
    expect(await harness.serverStore.list()).toHaveLength(1);
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('keep me');
    harness.setBeginDeleteResult({ ok: true });
    expect(
      await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
        serverId: OTHER_SERVER_ID,
        mode: 'remove_only',
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.serversDelete,
        harness.makeEvent({ sender: harness.otherSender }),
        { serverId: SERVER_ID, mode: 'remove_only', confirmed: true },
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});

describe('files handlers', () => {
  it('lists, reads, saves and deletes only inside the registered server directory', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'notes.txt'), 'hello\n', 'utf8');
    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    await mkdir(path.join(serverDir, 'world'));
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'data', 'utf8');
    const outside = path.join(harness.dataDir, 'outside');
    await mkdir(outside);
    await writeFile(path.join(outside, 'secret.txt'), 'secret\n', 'utf8');
    await symlink(path.join(outside, 'secret.txt'), path.join(serverDir, 'leak.txt'));

    const listing = await harness.invoke(IPC_CHANNELS.filesList, harness.makeEvent(), SERVER_ID, '');
    expect(listing).toMatchObject({
      ok: true,
      path: '',
      entries: expect.arrayContaining([
        expect.objectContaining({ name: 'notes.txt', editable: true }),
        expect.objectContaining({ name: 'server.properties', protected: true }),
        expect.objectContaining({ name: 'leak.txt', kind: 'symlink' }),
      ]),
    });
    expect(
      await harness.invoke(IPC_CHANNELS.filesRead, harness.makeEvent(), SERVER_ID, 'notes.txt'),
    ).toEqual({ ok: true, path: 'notes.txt', content: 'hello\n', size: 6 });
    expect(
      await harness.invoke(IPC_CHANNELS.filesRead, harness.makeEvent(), SERVER_ID, 'server.properties'),
    ).toEqual({ ok: false, error: { code: 'protected_file' } });
    expect(
      await harness.invoke(IPC_CHANNELS.filesRead, harness.makeEvent(), SERVER_ID, 'leak.txt'),
    ).toEqual({ ok: false, error: { code: 'symlink' } });
    expect(
      await harness.invoke(IPC_CHANNELS.filesSave, harness.makeEvent(), SERVER_ID, 'notes.txt', 'updated\n'),
    ).toEqual({ ok: true });
    expect(await readFile(path.join(serverDir, 'notes.txt'), 'utf8')).toBe('updated\n');

    for (const badPath of [
      '../escape.txt',
      '/etc/passwd',
      'world/../../x',
      '\\\\srv\\share\\x',
      'C:\\x.txt',
      'CON',
    ]) {
      expect(
        await harness.invoke(IPC_CHANNELS.filesList, harness.makeEvent(), SERVER_ID, badPath),
        `list ${badPath}`,
      ).toEqual({ ok: false, error: { code: 'invalid_path' } });
      expect(
        await harness.invoke(IPC_CHANNELS.filesRead, harness.makeEvent(), SERVER_ID, badPath),
        `read ${badPath}`,
      ).toEqual({ ok: false, error: { code: 'invalid_path' } });
      expect(
        await harness.invoke(IPC_CHANNELS.filesSave, harness.makeEvent(), SERVER_ID, badPath, 'x'),
        `save ${badPath}`,
      ).toEqual({ ok: false, error: { code: 'invalid_path' } });
      expect(
        await harness.invoke(IPC_CHANNELS.filesDelete, harness.makeEvent(), SERVER_ID, badPath, true),
        `delete ${badPath}`,
      ).toEqual({ ok: false, error: { code: 'invalid_path' } });
    }
    expect(await harness.invoke(IPC_CHANNELS.filesList, harness.makeEvent(), SERVER_ID)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(
      await harness.invoke(IPC_CHANNELS.filesList, harness.makeEvent(), 'bad-uuid', ''),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(IPC_CHANNELS.filesList, harness.makeEvent(), OTHER_SERVER_ID, ''),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.filesList,
        harness.makeEvent({ sender: harness.otherSender }),
        SERVER_ID,
        '',
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });

    expect(
      await harness.invoke(IPC_CHANNELS.filesDelete, harness.makeEvent(), SERVER_ID, 'notes.txt', false),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(IPC_CHANNELS.filesDelete, harness.makeEvent(), SERVER_ID, 'world', true),
    ).toEqual({ ok: false, error: { code: 'not_empty' } });
    expect(
      await harness.invoke(IPC_CHANNELS.filesDelete, harness.makeEvent(), SERVER_ID, 'notes.txt', true),
    ).toEqual({ ok: true });
    expect(await readdir(serverDir)).not.toContain('notes.txt');
    expect(
      await harness.invoke(IPC_CHANNELS.filesDelete, harness.makeEvent(), SERVER_ID, 'server.properties', true),
    ).toEqual({ ok: false, error: { code: 'protected_file' } });
    expect(await readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret\n');
  });
});

describe('bedrock handlers', () => {
  it('reports platform availability only to trusted senders', async () => {
    const linuxHarness = await makeHarness({ nodePlatform: 'linux' });
    expect(
      await linuxHarness.invoke(IPC_CHANNELS.bedrockAvailability, linuxHarness.makeEvent()),
    ).toEqual({ ok: true, supported: false, reason: 'linux_p2' });
    expect(
      await linuxHarness.invoke(
        IPC_CHANNELS.bedrockAvailability,
        linuxHarness.makeEvent({ sender: linuxHarness.otherSender }),
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
    const macHarness = await makeHarness({ nodePlatform: 'darwin' });
    expect(
      await macHarness.invoke(IPC_CHANNELS.bedrockAvailability, macHarness.makeEvent()),
    ).toEqual({ ok: true, supported: false, reason: 'macos_unsupported' });
    const winHarness = await makeHarness({ nodePlatform: 'win32' });
    expect(
      await winHarness.invoke(IPC_CHANNELS.bedrockAvailability, winHarness.makeEvent()),
    ).toEqual({ ok: true, supported: true });
  });

  it('enforces trust, request shape, platform, license and calls the importer on success', async () => {
    const blocked = await makeHarness({ nodePlatform: 'linux' });
    const baseRequest = {
      config: {},
      zipPath: '/tmp/bedrock.zip',
      licenseAccepted: true,
    };
    expect(
      await blocked.invoke(
        IPC_CHANNELS.bedrockImport,
        blocked.makeEvent({ sender: blocked.otherSender }),
        baseRequest,
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(
      await blocked.invoke(IPC_CHANNELS.bedrockImport, blocked.makeEvent(), baseRequest, 'extra'),
    ).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(
      await blocked.invoke(IPC_CHANNELS.bedrockImport, blocked.makeEvent(), {
        ...baseRequest,
        unknown: true,
      }),
    ).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(
      await blocked.invoke(IPC_CHANNELS.bedrockImport, blocked.makeEvent(), {
        config: {},
        zipPath: '/tmp/bedrock.zip',
      }),
    ).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(
      await blocked.invoke(IPC_CHANNELS.bedrockImport, blocked.makeEvent(), baseRequest),
    ).toEqual({ ok: false, error: { code: 'platform_unsupported' } });
    expect(blocked.importCalls).toHaveLength(0);

    const win = await makeHarness({
      nodePlatform: 'win32',
      importBedrockFn: async () => ({ ok: true, server: BEDROCK_RECORD, zipInfo: { sha256: 'a'.repeat(64), versionId: '1.26.71.1', entries: 4, uncompressedBytes: 100 } }),
    });
    expect(
      await win.invoke(IPC_CHANNELS.bedrockImport, win.makeEvent(), {
        ...baseRequest,
        licenseAccepted: false,
      }),
    ).toEqual({ ok: false, error: { code: 'license_required' } });
    expect(win.importCalls).toHaveLength(0);
    const imported = await win.invoke(IPC_CHANNELS.bedrockImport, win.makeEvent(), {
      ...baseRequest,
      expectedSha256: 'a'.repeat(64),
    });
    expect(imported).toMatchObject({ ok: true, server: { id: OTHER_SERVER_ID, edition: 'bedrock' } });
    expect(win.importCalls).toHaveLength(1);
    expect(win.importCalls[0]).toMatchObject({
      platform: PLATFORM,
      licenseAccepted: true,
      expectedSha256: 'a'.repeat(64),
    });
    expect(win.sentEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          channel: IPC_CHANNELS.activityChanged,
          payload: [expect.objectContaining({ type: 'server_created', serverId: OTHER_SERVER_ID })],
        }),
      ]),
    );
  });
});

describe('config handlers', () => {
  it('reads and validates server.properties and blocks saving while active', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    const read = await harness.invoke(IPC_CHANNELS.configGet, harness.makeEvent(), SERVER_ID);
    expect(read).toMatchObject({
      ok: true,
      hasStructuralErrors: false,
      hasInvalidValues: false,
      fields: expect.objectContaining({ port: '25565', motd: 'A Minecraft Server' }),
    });
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, VALID_PROPERTY_FIELDS),
    ).toEqual({ ok: true });
    const disk = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(disk).toContain('server-port=25570');
    expect(disk).toContain('motd=Updated MOTD');
    expect(disk).toContain('online-mode=false');

    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, {
        ...VALID_PROPERTY_FIELDS,
        port: '70000',
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_fields' } });
    await writeFile(path.join(serverDir, 'server.properties'), `${VALID_PROPERTIES}pvp=false\n`, 'utf8');
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, VALID_PROPERTY_FIELDS),
    ).toEqual({ ok: false, error: { code: 'structural_error' } });

    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    harness.setRuntimeSnapshot({ ...STOPPED_SNAPSHOT, status: 'running' });
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, VALID_PROPERTY_FIELDS),
    ).toEqual({ ok: false, error: { code: 'server_active' } });
    harness.setRuntimeSnapshot({ ...STOPPED_SNAPSHOT, status: 'crashed' });
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, VALID_PROPERTY_FIELDS),
    ).toEqual({ ok: true });

    await rm(path.join(serverDir, 'server.properties'));
    expect(await harness.invoke(IPC_CHANNELS.configGet, harness.makeEvent(), SERVER_ID)).toEqual({
      ok: false,
      error: { code: 'missing' },
    });
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, VALID_PROPERTY_FIELDS),
    ).toEqual({ ok: false, error: { code: 'missing' } });
    expect(await harness.invoke(IPC_CHANNELS.configGet, harness.makeEvent(), 'bad')).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(
      await harness.invoke(IPC_CHANNELS.configGet, harness.makeEvent(), OTHER_SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(
      await harness.invoke(IPC_CHANNELS.configGet, harness.makeEvent(), SERVER_ID, 'extra'),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.configSave,
        harness.makeEvent({ sender: harness.otherSender }),
        SERVER_ID,
        VALID_PROPERTY_FIELDS,
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });
});

describe('Bedrock config and file protection handlers', () => {
  it('dispatches config get/save to Bedrock server.properties and validates fields', async () => {
    const harness = await makeHarness();
    const serverDir = await addBedrockServer(harness);
    await writeFile(
      path.join(serverDir, 'server.properties'),
      [
        'server-name=Dedicated Server',
        'gamemode=survival',
        'difficulty=easy',
        'max-players=10',
        'online-mode=true',
        'allow-list=true',
        'server-port=191',
        '# server-udp-ports=',
        'server-portv6=19133',
        'level-name=Bedrock level',
        'view-distance=32',
        '',
      ].join('\n'),
      'utf8',
    );
    const read = await harness.invoke(IPC_CHANNELS.configGet, harness.makeEvent(), OTHER_SERVER_ID);
    expect(read).toMatchObject({
      ok: true,
      fields: expect.objectContaining({
        port: '191',
        portV6: '19133',
        worldName: 'Bedrock level',
        serverName: 'Dedicated Server',
      }),
      hasStructuralErrors: false,
      warnings: [expect.objectContaining({ code: 'port_below_1024', key: 'server-port' })],
    });
    const fields = {
      serverName: 'Updated Bedrock',
      gameMode: 'creative',
      difficulty: 'normal',
      maxPlayers: '20',
      onlineMode: 'false',
      allowList: 'false',
      port: '19140',
      udpPorts: '19140-19150',
      portV6: '19133',
      worldName: 'Bedrock level',
      viewDistance: '24',
    };
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), OTHER_SERVER_ID, fields),
    ).toEqual({ ok: true });
    const disk = await readFile(path.join(serverDir, 'server.properties'), 'utf8');
    expect(disk).toContain('server-port=19140');
    expect(disk).toContain('server-udp-ports=19140-19150');
    expect(disk).toContain('server-portv6=19133');
    expect(disk).toContain('server-name=Updated Bedrock');
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), OTHER_SERVER_ID, {
        ...fields,
        port: '0',
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_fields' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.configSave,
        harness.makeEvent({ sender: harness.otherSender }),
        OTHER_SERVER_ID,
        fields,
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });

  it('protects bedrock_server.exe and server.properties while allowing JSON edits', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'bedrock_server.exe'), 'fixture', 'utf8');
    await writeFile(path.join(serverDir, 'allowlist.json'), '[]\n', 'utf8');
    await writeFile(path.join(serverDir, 'permissions.json'), '{}\n', 'utf8');
    const listing = await harness.invoke(IPC_CHANNELS.filesList, harness.makeEvent(), SERVER_ID, '');
    expect(listing).toMatchObject({
      ok: true,
      entries: expect.arrayContaining([
        expect.objectContaining({ name: 'bedrock_server.exe', protected: true }),
        expect.objectContaining({ name: 'allowlist.json', editable: true, protected: false }),
        expect.objectContaining({ name: 'permissions.json', editable: true, protected: false }),
      ]),
    });
    expect(
      await harness.invoke(IPC_CHANNELS.filesRead, harness.makeEvent(), SERVER_ID, 'bedrock_server.exe'),
    ).toEqual({ ok: false, error: { code: 'protected_file' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.filesDelete,
        harness.makeEvent(),
        SERVER_ID,
        'bedrock_server.exe',
        true,
      ),
    ).toEqual({ ok: false, error: { code: 'protected_file' } });
    expect(
      await harness.invoke(
        IPC_CHANNELS.filesSave,
        harness.makeEvent(),
        SERVER_ID,
        'allowlist.json',
        '[{"name":"Player"}]\n',
      ),
    ).toEqual({ ok: true });
    expect(
      await harness.invoke(IPC_CHANNELS.filesSave, harness.makeEvent(), SERVER_ID, 'permissions.json', '{}\n'),
    ).toEqual({ ok: true });
    expect(await readFile(path.join(serverDir, 'bedrock_server.exe'), 'utf8')).toBe('fixture');
  });
});

describe('backups handlers', () => {
  it('creates, lists, restores and deletes backups with activity events', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    await mkdir(path.join(serverDir, 'world'), { recursive: true });
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'v1', 'utf8');
    await writeFile(path.join(serverDir, 'server.jar'), 'jar', 'utf8');

    expect(await harness.invoke(IPC_CHANNELS.backupsList, harness.makeEvent(), SERVER_ID)).toEqual({
      ok: true,
      backups: [],
    });
    const created = await harness.invoke(IPC_CHANNELS.backupsCreate, harness.makeEvent(), SERVER_ID);
    expect(created).toMatchObject({
      ok: true,
      backup: { readable: true, worldDirectory: 'world' },
    });
    const backup = (created as { ok: true; backup: { fileName: string; sizeBytes: number } }).backup;
    expect(backup.fileName).toMatch(/^backup-\d{8}-\d{6}(-\d+)?\.tar\.gz$/);
    expect(backup.sizeBytes).toBeGreaterThan(0);

    const listed = await harness.invoke(IPC_CHANNELS.backupsList, harness.makeEvent(), SERVER_ID);
    expect(listed).toMatchObject({
      ok: true,
      backups: [expect.objectContaining({ fileName: backup.fileName })],
    });

    // Running server blocks create and restore in main.
    harness.setRuntimeSnapshot({ ...STOPPED_SNAPSHOT, status: 'running' });
    expect(
      await harness.invoke(IPC_CHANNELS.backupsCreate, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'server_active' } });
    expect(
      await harness.invoke(IPC_CHANNELS.backupsRestore, harness.makeEvent(), {
        serverId: SERVER_ID,
        fileName: backup.fileName,
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'server_active' } });
    harness.setRuntimeSnapshot(null);

    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'v2', 'utf8');
    const restored = await harness.invoke(IPC_CHANNELS.backupsRestore, harness.makeEvent(), {
      serverId: SERVER_ID,
      fileName: backup.fileName,
      confirmed: true,
    });
    expect(restored).toMatchObject({
      ok: true,
      backup: { fileName: backup.fileName },
      safetyBackup: { readable: true },
    });
    expect(await readFile(path.join(serverDir, 'world', 'level.dat'), 'utf8')).toBe('v1');
    expect(await readFile(path.join(serverDir, 'server.jar'), 'utf8')).toBe('jar');

    const safetyName = (restored as { ok: true; safetyBackup: { fileName: string } }).safetyBackup
      .fileName;
    expect(
      await harness.invoke(IPC_CHANNELS.backupsDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        fileName: safetyName,
        confirmed: true,
      }),
    ).toEqual({ ok: true });

    const activity = await harness.invoke(IPC_CHANNELS.activityList, harness.makeEvent());
    expect(activity).toMatchObject({
      ok: true,
      events: [
        expect.objectContaining({
          type: 'backup_deleted',
          detail: safetyName,
          serverName: 'My Server',
        }),
        expect.objectContaining({ type: 'backup_restored', detail: backup.fileName }),
        expect.objectContaining({ type: 'backup_created', detail: backup.fileName }),
      ],
    });
  });

  it('validates backup payloads and rejects untrusted senders', async () => {
    const harness = await makeHarness();
    await addRealServer(harness);
    for (const bad of ['bad', '', null, 42, {}]) {
      expect(await harness.invoke(IPC_CHANNELS.backupsList, harness.makeEvent(), bad)).toEqual({
        ok: false,
        error: { code: 'validation' },
      });
      expect(await harness.invoke(IPC_CHANNELS.backupsCreate, harness.makeEvent(), bad)).toEqual({
        ok: false,
        error: { code: 'validation' },
      });
    }
    expect(
      await harness.invoke(IPC_CHANNELS.backupsList, harness.makeEvent(), OTHER_SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    for (const channel of [IPC_CHANNELS.backupsRestore, IPC_CHANNELS.backupsDelete]) {
      for (const payload of [
        null,
        'text',
        [],
        { serverId: SERVER_ID, fileName: 'backup-20261220-101530.tar.gz', confirmed: true, extra: 1 },
        { serverId: SERVER_ID, fileName: '../escape.tar.gz', confirmed: true },
        { serverId: SERVER_ID, fileName: 'backup-20261220-101530.tar.gz', confirmed: false },
        { serverId: 'bad', fileName: 'backup-20261220-101530.tar.gz', confirmed: true },
      ]) {
        expect(
          await harness.invoke(channel, harness.makeEvent(), payload),
          `${channel} ${JSON.stringify(payload)}`,
        ).toEqual({ ok: false, error: { code: 'validation' } });
      }
      expect(
        await harness.invoke(channel, harness.makeEvent({ sender: harness.otherSender }), {
          serverId: SERVER_ID,
          fileName: 'backup-20261220-101530.tar.gz',
          confirmed: true,
        }),
      ).toEqual({ ok: false, error: { code: 'forbidden' } });
    }
    expect(
      await harness.invoke(IPC_CHANNELS.backupsDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        fileName: 'backup-20261220-101530.tar.gz',
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
  });

  it('blocks start, delete, config save and a second backup while a backup lock is held, and releases the lock after failure', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    await writeFile(path.join(serverDir, 'notes.txt'), 'initial', 'utf8');

    harness.setBackupLockHeld(true);
    expect(
      await harness.invoke(IPC_CHANNELS.backupsDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        fileName: 'backup-20261220-101530.tar.gz',
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    expect(
      await harness.invoke(IPC_CHANNELS.filesSave, harness.makeEvent(), SERVER_ID, 'notes.txt', 'changed'),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    expect(
      await harness.invoke(IPC_CHANNELS.filesDelete, harness.makeEvent(), SERVER_ID, 'notes.txt', true),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversStart, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    expect(
      await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        mode: 'remove_only',
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, VALID_PROPERTY_FIELDS),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    expect(
      await harness.invoke(IPC_CHANNELS.backupsCreate, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    expect(
      await harness.invoke(IPC_CHANNELS.backupsRestore, harness.makeEvent(), {
        serverId: SERVER_ID,
        fileName: 'backup-20261220-101530.tar.gz',
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'busy' } });
    harness.setBackupLockHeld(false);

    // A failed backup still releases the lock in finally.
    expect(
      await harness.invoke(IPC_CHANNELS.backupsCreate, harness.makeEvent(), SERVER_ID),
    ).toEqual({ ok: false, error: { code: 'world_missing' } });
    expect(harness.isBackupLockHeld()).toBe(false);
    expect(
      await harness.invoke(IPC_CHANNELS.configSave, harness.makeEvent(), SERVER_ID, VALID_PROPERTY_FIELDS),
    ).toEqual({ ok: true });

    // A failed restore also releases the lock in finally.
    expect(
      await harness.invoke(IPC_CHANNELS.backupsRestore, harness.makeEvent(), {
        serverId: SERVER_ID,
        fileName: 'backup-20261220-101530.tar.gz',
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'not_found' } });
    expect(harness.isBackupLockHeld()).toBe(false);
    expect(harness.runtimeCalls).toEqual(
      expect.arrayContaining([
        { action: 'beginBackup', id: SERVER_ID },
        { action: 'endBackup', id: SERVER_ID },
      ]),
    );
  });

  it('reports corrupt archives from the restore handler', async () => {
    const harness = await makeHarness();
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    await mkdir(path.join(serverDir, 'world'), { recursive: true });
    await writeFile(path.join(serverDir, 'world', 'level.dat'), 'v1', 'utf8');
    const created = await harness.invoke(
      IPC_CHANNELS.backupsCreate,
      harness.makeEvent(),
      SERVER_ID,
    );
    const fileName = (created as { ok: true; backup: { fileName: string } }).backup.fileName;
    await writeFile(path.join(serverDir, 'backups', fileName), 'corrupted', 'utf8');
    expect(
      await harness.invoke(IPC_CHANNELS.backupsRestore, harness.makeEvent(), {
        serverId: SERVER_ID,
        fileName,
        confirmed: true,
      }),
    ).toEqual({ ok: false, error: { code: 'corrupt_archive' } });
  });
});

describe('monitoring and activity handlers', () => {
  it('returns the monitoring snapshot and rejects untrusted senders', async () => {
    const harness = await makeHarness();
    const snapshot: MonitoringSnapshot = {
      timestamp: '2026-12-20T10:00:00.000Z',
      system: {
        cpuPercent: 12.5,
        memoryTotalBytes: 1000,
        memoryUsedBytes: 400,
        diskTotalBytes: 2000,
        diskUsedBytes: 500,
        systemUptimeSeconds: 60,
      },
      servers: [],
    };
    harness.setMonitoringSnapshot(snapshot);
    expect(await harness.invoke(IPC_CHANNELS.monitoringGet, harness.makeEvent())).toEqual({
      ok: true,
      snapshot,
    });
    expect(
      await harness.invoke(
        IPC_CHANNELS.monitoringGet,
        harness.makeEvent({ sender: harness.otherSender }),
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
  });

  it('lists activity events and records install, config and delete events', async () => {
    const harness = await makeHarness();
    expect(await harness.invoke(IPC_CHANNELS.activityList, harness.makeEvent())).toEqual({
      ok: true,
      events: [],
    });
    expect(
      await harness.invoke(
        IPC_CHANNELS.activityList,
        harness.makeEvent({ frameUrl: 'file:///etc/passwd' }),
      ),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });

    await harness.invoke(IPC_CHANNELS.serversInstall, harness.makeEvent(), {
      config: { name: 'My Server' },
      versionId: '26.4.1',
      javaExecutablePath: TEST_JAVA_PATH,
      eulaAccepted: true,
    });
    const serverDir = await addRealServer(harness);
    await writeFile(path.join(serverDir, 'server.properties'), VALID_PROPERTIES, 'utf8');
    expect(
      await harness.invoke(
        IPC_CHANNELS.configSave,
        harness.makeEvent(),
        SERVER_ID,
        VALID_PROPERTY_FIELDS,
      ),
    ).toEqual({ ok: true });
    expect(
      await harness.invoke(IPC_CHANNELS.serversDelete, harness.makeEvent(), {
        serverId: SERVER_ID,
        mode: 'remove_only',
        confirmed: true,
      }),
    ).toMatchObject({ ok: true });

    const activity = await harness.invoke(IPC_CHANNELS.activityList, harness.makeEvent());
    const events = (
      activity as {
        ok: true;
        events: Array<{ type: string; serverName: string; detail: string | null }>;
      }
    ).events;
    expect(events.map((event) => event.type)).toEqual([
      'server_deleted',
      'config_saved',
      'server_created',
    ]);
    expect(events[0]?.serverName).toBe('My Server');
    expect(events[2]?.detail).toBe('26.4.1');
  });
});

const TEST_PLAYIT_BINARY_PATH =
  PLATFORM === 'win32'
    ? 'C:\\Users\\user\\Downloads\\playitd-windows-x86_64-signed.exe'
    : '/opt/playit/playitd-windows-x86_64-signed.exe';

const NETWORKING_SNAPSHOT: NetworkingStatusSnapshot = {
  providerId: 'playit',
  managedSupported: true,
  configured: false,
  binaryPath: null,
  binarySha256: null,
  expectedSha256: null,
  phase: 'unconfigured',
  daemonVersion: null,
  loginLink: null,
  tunnels: [],
  pendingTunnels: [],
  stats: null,
  errorCode: null,
};

function makeFakeNetworking(): {
  manager: NetworkingManager;
  calls: Array<Record<string, unknown>>;
  setStatus(next: NetworkingStatusSnapshot): void;
} {
  const calls: Array<Record<string, unknown>> = [];
  let status: NetworkingStatusSnapshot = NETWORKING_SNAPSHOT;
  const manager: NetworkingManager = {
    getStatus: async (providerId) => {
      calls.push({ method: 'getStatus', providerId });
      return { ok: true, status };
    },
    start: async (providerId) => {
      calls.push({ method: 'start', providerId });
      return { ok: true, status };
    },
    stop: async (providerId) => {
      calls.push({ method: 'stop', providerId });
      return { ok: true, status };
    },
    getConnectionInfo: async (providerId) => {
      calls.push({ method: 'getConnectionInfo', providerId });
      return { ok: true, info: { tunnels: [], pendingTunnels: [], stats: null } };
    },
    configureBinary: async (providerId, binaryPath, expectedSha256) => {
      calls.push({ method: 'configureBinary', providerId, binaryPath, expectedSha256 });
      return { ok: true, status };
    },
    shutdownAll: async () => undefined,
  };
  return {
    manager,
    calls,
    setStatus(next: NetworkingStatusSnapshot) {
      status = next;
    },
  };
}

describe('networking and update handlers', () => {
  it('rejects untrusted senders on all networking and update handlers', async () => {
    const harness = await makeHarness();
    const event = harness.makeEvent({ sender: harness.otherSender });
    const calls: Array<[string, unknown[]]> = [
      [IPC_CHANNELS.networkingStatus, ['playit']],
      [IPC_CHANNELS.networkingStart, ['playit']],
      [IPC_CHANNELS.networkingStop, ['playit']],
      [IPC_CHANNELS.networkingConnectionInfo, ['playit']],
      [IPC_CHANNELS.networkingOpenLogin, ['playit']],
      [
        IPC_CHANNELS.networkingConfigureBinary,
        [{ providerId: 'playit', binaryPath: TEST_PLAYIT_BINARY_PATH }],
      ],
      [IPC_CHANNELS.updateCheck, []],
      [IPC_CHANNELS.updateOpenRelease, ['v0.2.0']],
    ];
    for (const [channel, args] of calls) {
      expect(await harness.invoke(channel, event, ...args), channel).toEqual({
        ok: false,
        error: { code: 'forbidden' },
      });
    }
    expect(harness.shellCalls).toHaveLength(0);
  });

  it('validates networking and update requests strictly', async () => {
    const fake = makeFakeNetworking();
    const harness = await makeHarness({ networking: fake.manager });
    const event = harness.makeEvent();
    expect(await harness.invoke(IPC_CHANNELS.networkingStatus, event)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingStatus, event, 'other')).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingStatus, event, 'playit', 'extra')).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingStart, event, 42)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingStop, event)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingConnectionInfo, event, 'nope')).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingOpenLogin, event, 'nope')).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    const badConfigs: unknown[] = [
      null,
      'x',
      [],
      {},
      { providerId: 'playit' },
      { providerId: 'other', binaryPath: TEST_PLAYIT_BINARY_PATH },
      { providerId: 'playit', binaryPath: TEST_PLAYIT_BINARY_PATH, extra: true },
      { providerId: 'playit', binaryPath: 'relative/playitd.exe' },
      { providerId: 'playit', binaryPath: TEST_PLAYIT_BINARY_PATH, expectedSha256: 'zz' },
      { providerId: 'playit', binaryPath: TEST_PLAYIT_BINARY_PATH, expectedSha256: 42 },
    ];
    for (const payload of badConfigs) {
      expect(
        await harness.invoke(IPC_CHANNELS.networkingConfigureBinary, event, payload),
        JSON.stringify(payload),
      ).toEqual({ ok: false, error: { code: 'validation' } });
    }
    expect(await harness.invoke(IPC_CHANNELS.updateCheck, event, 'extra')).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.updateOpenRelease, event)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await harness.invoke(IPC_CHANNELS.updateOpenRelease, event, 42)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(fake.calls).toHaveLength(0);
    expect(harness.shellCalls).toHaveLength(0);
  });

  it('forwards networking actions and validates login links before opening', async () => {
    const fake = makeFakeNetworking();
    const configured: NetworkingStatusSnapshot = {
      ...NETWORKING_SNAPSHOT,
      configured: true,
      binaryPath: TEST_PLAYIT_BINARY_PATH,
      binarySha256: 'a'.repeat(64),
      phase: 'stopped',
    };
    const waitingWithLogin: NetworkingStatusSnapshot = {
      ...configured,
      phase: 'waiting_for_login',
      loginLink: 'https://playit.gg/account/login/device-code-123',
    };
    fake.setStatus(configured);
    const harness = await makeHarness({ networking: fake.manager });
    const event = harness.makeEvent();
    const configuredResult = await harness.invoke(IPC_CHANNELS.networkingConfigureBinary, event, {
      providerId: 'playit',
      binaryPath: TEST_PLAYIT_BINARY_PATH,
      expectedSha256: 'B'.repeat(64),
    });
    expect(configuredResult).toEqual({ ok: true, status: configured });
    expect(fake.calls).toContainEqual({
      method: 'configureBinary',
      providerId: 'playit',
      binaryPath: TEST_PLAYIT_BINARY_PATH,
      expectedSha256: 'b'.repeat(64),
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingStatus, event, 'playit')).toEqual({
      ok: true,
      status: configured,
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingStart, event, 'playit')).toEqual({
      ok: true,
      status: configured,
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingStop, event, 'playit')).toEqual({
      ok: true,
      status: configured,
    });
    expect(await harness.invoke(IPC_CHANNELS.networkingConnectionInfo, event, 'playit')).toEqual({
      ok: true,
      info: { tunnels: [], pendingTunnels: [], stats: null },
    });

    fake.setStatus(waitingWithLogin);
    expect(await harness.invoke(IPC_CHANNELS.networkingOpenLogin, event, 'playit')).toEqual({
      ok: true,
    });
    expect(harness.shellCalls).toEqual(['https://playit.gg/account/login/device-code-123']);

    const badLinks: Array<string | null> = [
      null,
      'http://playit.gg/account/login/x',
      'https://evil.example/login',
      'https://user:pass@playit.gg/login',
      'https://playit.gg:444/login',
      'javascript:alert(1)',
    ];
    for (const link of badLinks) {
      fake.setStatus({ ...waitingWithLogin, loginLink: link });
      expect(
        await harness.invoke(IPC_CHANNELS.networkingOpenLogin, event, 'playit'),
        String(link),
      ).toEqual({ ok: false, error: { code: 'not_available' } });
    }
    expect(harness.shellCalls).toHaveLength(1);
  });

  it('checks releases and opens only the last fetched release tag', async () => {
    const body = JSON.stringify([
      {
        tag_name: 'v0.2.0',
        draft: false,
        prerelease: false,
        name: 'CubiDock 0.2.0',
        published_at: '2026-12-20T10:00:00Z',
        html_url: 'https://evil.example/release',
      },
    ]);
    const updateService = createUpdateService({
      installedVersion: '0.1.0',
      fetchFn: async (): Promise<UpdateFetchResponseLike> => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        arrayBuffer: async () =>
          new TextEncoder().encode(body).buffer.slice(0) as ArrayBuffer,
      }),
    });
    const harness = await makeHarness({ updateService });
    const event = harness.makeEvent();
    expect(await harness.invoke(IPC_CHANNELS.updateCheck, event)).toEqual({
      ok: true,
      installedVersion: '0.1.0',
      status: 'update_available',
      release: {
        tag: 'v0.2.0',
        version: '0.2.0',
        name: 'CubiDock 0.2.0',
        publishedAt: '2026-12-20T10:00:00Z',
      },
    });
    expect(await harness.invoke(IPC_CHANNELS.updateOpenRelease, event, 'v0.3.0')).toEqual({
      ok: false,
      error: { code: 'forbidden' },
    });
    expect(
      await harness.invoke(
        IPC_CHANNELS.updateOpenRelease,
        event,
        'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v0.2.0',
      ),
    ).toEqual({ ok: false, error: { code: 'validation' } });
    expect(harness.shellCalls).toHaveLength(0);
    expect(await harness.invoke(IPC_CHANNELS.updateOpenRelease, event, 'v0.2.0')).toEqual({
      ok: true,
    });
    expect(harness.shellCalls).toEqual([
      'https://github.com/eneavezzosi2012-ctrl/CubiDock/releases/tag/v0.2.0',
    ]);
    harness.setShellError(new Error('failed to open'));
    expect(await harness.invoke(IPC_CHANNELS.updateOpenRelease, event, 'v0.2.0')).toEqual({
      ok: false,
      error: { code: 'failed' },
    });
    expect(harness.shellCalls).toHaveLength(1);
  });

  it('rejects release URLs outside the allowlist even from the update service', async () => {
    const updateService: UpdateService = {
      check: async () => ({ ok: true, installedVersion: '0.1.0', status: 'no_releases' }),
      openRelease: () => ({ ok: true, url: 'https://evil.example/release' }),
    };
    const harness = await makeHarness({ updateService });
    expect(
      await harness.invoke(IPC_CHANNELS.updateOpenRelease, harness.makeEvent(), 'v1.0.0'),
    ).toEqual({ ok: false, error: { code: 'forbidden' } });
    expect(harness.shellCalls).toHaveLength(0);
  });
});
