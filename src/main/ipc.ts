import type {
  BrowserWindow,
  Dialog,
  IpcMain,
  IpcMainInvokeEvent,
  OpenDialogOptions,
  Shell,
  WebContents,
} from 'electron';
import type { SettingsStore } from '../modules/configuration/settings-store';
import {
  detectJavaRuntimes,
  validateJavaExecutable,
} from '../modules/java-runtime/detection';
import { installServer } from '../modules/server-management/install';
import type { ServerRuntime } from '../modules/server-management/lifecycle';
import {
  fetchVersionDetails,
  fetchVersionManifest,
} from '../modules/server-management/mojang-metadata';
import type { ServerStore } from '../modules/server-management/server-store';
import {
  IPC_CHANNELS,
  type DirectoryPurpose,
  type FilePurpose,
  type JavaDetectResult,
  type JavaValidateResult,
  type OpenLinkResult,
  type SelectDirectoryResult,
  type SelectFileResult,
  type ServersInstallResult,
  type ServersLifecycleResult,
  type ServersListResult,
  type SettingsGetResult,
  type SettingsUpdateResult,
  type VersionDetailsResult,
  type VersionsListResult,
} from '../shared/ipc';
import { isExternalLinkId } from '../shared/java';
import type { InstallServerRequest } from '../shared/server-runtime';
import { validateVersionId } from '../shared/servers';
import { isAbsolutePathForPlatform, type PathPlatform } from '../shared/settings';
import { resolveExternalLink } from './external-links';

export interface MetadataClientLike {
  fetchVersionManifest: typeof fetchVersionManifest;
  fetchVersionDetails: typeof fetchVersionDetails;
}

export interface JavaDetectionLike {
  detectJavaRuntimes: typeof detectJavaRuntimes;
  validateJavaExecutable: typeof validateJavaExecutable;
}

export type InstallServerFn = typeof installServer;

export interface IpcHandlerDeps {
  ipcMain: Pick<IpcMain, 'handle'>;
  dialog: Pick<Dialog, 'showOpenDialog'>;
  shell: Pick<Shell, 'openExternal'>;
  settingsStore: SettingsStore;
  serverStore: ServerStore;
  runtime: ServerRuntime;
  getTrustedWebContents: () => WebContents | null;
  getWindow: () => BrowserWindow | null;
  isAllowedFrameUrl: (url: string) => boolean;
  platform: PathPlatform;
  metadataClient?: MetadataClientLike;
  javaDetection?: JavaDetectionLike;
  installServerFn?: InstallServerFn;
}

function getSenderFrameUrl(event: IpcMainInvokeEvent): string | null {
  try {
    const frame = event.senderFrame as
      | { url?: unknown; isDestroyed?: () => boolean }
      | null
      | undefined;
    if (frame === null || frame === undefined) {
      return null;
    }
    if (typeof frame.isDestroyed === 'function' && frame.isDestroyed()) {
      return null;
    }
    return typeof frame.url === 'string' ? frame.url : null;
  } catch {
    return null;
  }
}

function isDirectoryPurpose(value: unknown): value is DirectoryPurpose {
  return value === 'server' || value === 'download';
}

function isFilePurpose(value: unknown): value is FilePurpose {
  return value === 'java';
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const DIALOG_TITLES: Record<DirectoryPurpose, string> = {
  server: 'Select default server directory',
  download: 'Select download directory',
};

const INSTALL_REQUEST_KEYS = ['config', 'versionId', 'javaExecutablePath', 'eulaAccepted'];

export function registerIpcHandlers(deps: IpcHandlerDeps): void {
  const metadata = deps.metadataClient ?? { fetchVersionManifest, fetchVersionDetails };
  const javaDetection = deps.javaDetection ?? { detectJavaRuntimes, validateJavaExecutable };
  const installFn = deps.installServerFn ?? installServer;

  const isTrustedSender = (event: IpcMainInvokeEvent): boolean => {
    const trusted = deps.getTrustedWebContents();
    if (trusted === null || event.sender !== trusted) {
      return false;
    }
    const frameUrl = getSenderFrameUrl(event);
    if (frameUrl === null) {
      return false;
    }
    return deps.isAllowedFrameUrl(frameUrl);
  };

  deps.ipcMain.handle(IPC_CHANNELS.settingsGet, async (event): Promise<SettingsGetResult> => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    try {
      const loaded = await deps.settingsStore.load();
      return {
        ok: true,
        settings: loaded.settings,
        recovery: loaded.recovery,
        settingsFilePath: loaded.settingsFilePath,
      };
    } catch {
      return { ok: false, error: { code: 'io' } };
    }
  });

  deps.ipcMain.handle(
    IPC_CHANNELS.settingsUpdate,
    async (event, ...args: unknown[]): Promise<SettingsUpdateResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1) {
        return {
          ok: false,
          error: { code: 'validation', issues: [{ path: '', code: 'invalid_object' }] },
        };
      }
      try {
        return await deps.settingsStore.update(args[0]);
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.dialogSelectDirectory,
    async (event, ...args: unknown[]): Promise<SelectDirectoryResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isDirectoryPurpose(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const purpose = args[0];
      const options: OpenDialogOptions = {
        title: DIALOG_TITLES[purpose],
        properties: ['openDirectory', 'createDirectory'],
      };
      try {
        const parentWindow = deps.getWindow();
        const result =
          parentWindow === null
            ? await deps.dialog.showOpenDialog(options)
            : await deps.dialog.showOpenDialog(parentWindow, options);
        if (result.canceled || result.filePaths.length === 0) {
          return { ok: true, canceled: true, path: null };
        }
        const selectedPath = result.filePaths[0];
        if (
          typeof selectedPath !== 'string' ||
          !isAbsolutePathForPlatform(selectedPath, deps.platform)
        ) {
          return { ok: false, error: { code: 'validation' } };
        }
        return { ok: true, canceled: false, path: selectedPath };
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.dialogSelectFile,
    async (event, ...args: unknown[]): Promise<SelectFileResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isFilePurpose(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const options: OpenDialogOptions = {
        title: 'Select Java executable',
        properties: ['openFile'],
      };
      try {
        const parentWindow = deps.getWindow();
        const result =
          parentWindow === null
            ? await deps.dialog.showOpenDialog(options)
            : await deps.dialog.showOpenDialog(parentWindow, options);
        if (result.canceled || result.filePaths.length === 0) {
          return { ok: true, canceled: true, path: null };
        }
        const selectedPath = result.filePaths[0];
        if (
          typeof selectedPath !== 'string' ||
          !isAbsolutePathForPlatform(selectedPath, deps.platform)
        ) {
          return { ok: false, error: { code: 'validation' } };
        }
        return { ok: true, canceled: false, path: selectedPath };
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  deps.ipcMain.handle(IPC_CHANNELS.versionsList, async (event): Promise<VersionsListResult> => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    const result = await metadata.fetchVersionManifest();
    if (!result.ok) {
      const code =
        result.error.code === 'hash_mismatch' || result.error.code === 'no_server_download'
          ? 'invalid_data'
          : result.error.code;
      return { ok: false, error: { code } };
    }
    return {
      ok: true,
      latestRelease: result.value.latestRelease,
      versions: result.value.versions,
    };
  });

  deps.ipcMain.handle(
    IPC_CHANNELS.versionsDetails,
    async (event, ...args: unknown[]): Promise<VersionDetailsResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1) {
        return { ok: false, error: { code: 'validation' } };
      }
      const versionId = validateVersionId(args[0], 'versionId', []);
      if (args[0] === null || versionId === null) {
        return { ok: false, error: { code: 'validation' } };
      }
      const manifest = await metadata.fetchVersionManifest();
      if (!manifest.ok) {
        return { ok: false, error: { code: manifest.error.code } };
      }
      const version = manifest.value.versions.find((item) => item.id === versionId);
      if (version === undefined) {
        return { ok: false, error: { code: 'validation' } };
      }
      const details = await metadata.fetchVersionDetails(version);
      if (!details.ok) {
        return { ok: false, error: { code: details.error.code } };
      }
      return { ok: true, details: details.value };
    },
  );

  deps.ipcMain.handle(IPC_CHANNELS.javaDetect, async (event): Promise<JavaDetectResult> => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    const runtimes = await javaDetection.detectJavaRuntimes({ platform: deps.platform });
    return { ok: true, runtimes };
  });

  deps.ipcMain.handle(
    IPC_CHANNELS.javaValidate,
    async (event, ...args: unknown[]): Promise<JavaValidateResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || typeof args[0] !== 'string') {
        return { ok: false, error: { code: 'validation' } };
      }
      const result = await javaDetection.validateJavaExecutable(args[0], deps.platform);
      if (!result.ok) {
        return { ok: false, error: { code: result.error.code } };
      }
      return { ok: true, runtime: result.runtime };
    },
  );

  deps.ipcMain.handle(IPC_CHANNELS.serversList, async (event): Promise<ServersListResult> => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    try {
      const loaded = await deps.serverStore.load();
      const statuses = await deps.runtime.list();
      return {
        ok: true,
        servers: loaded.registry.servers,
        statuses,
        recovery: loaded.recovery,
      };
    } catch {
      return { ok: false, error: { code: 'io' } };
    }
  });

  deps.ipcMain.handle(
    IPC_CHANNELS.serversInstall,
    async (event, ...args: unknown[]): Promise<ServersInstallResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isRecord(args[0])) {
        return { ok: false, error: { code: 'validation', issues: [{ path: '', code: 'invalid_object' }] } };
      }
      const request = args[0];
      for (const key of Object.keys(request)) {
        if (!INSTALL_REQUEST_KEYS.includes(key)) {
          return {
            ok: false,
            error: { code: 'validation', issues: [{ path: key, code: 'unknown_field' }] },
          };
        }
      }
      if (request.eulaAccepted !== true) {
        return { ok: false, error: { code: 'eula_required' } };
      }
      const installRequest: InstallServerRequest = {
        config: request.config,
        versionId: request.versionId,
        javaExecutablePath: request.javaExecutablePath,
        eulaAccepted: request.eulaAccepted,
      };
      try {
        const loaded = await deps.settingsStore.load();
        return await installFn({
          config: installRequest.config,
          versionId: installRequest.versionId,
          javaExecutablePath: installRequest.javaExecutablePath,
          eulaAccepted: installRequest.eulaAccepted,
          platform: deps.platform,
          serverStore: deps.serverStore,
          settings: loaded.settings,
          onProgress: (progress) => {
            const trusted = deps.getTrustedWebContents();
            if (trusted !== null && !trusted.isDestroyed()) {
              trusted.send(IPC_CHANNELS.serversInstallProgress, progress);
            }
          },
        });
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  const registerLifecycleHandler = (
    channel: string,
    action: 'start' | 'stop' | 'restart',
  ): void => {
    deps.ipcMain.handle(
      channel,
      async (event, ...args: unknown[]): Promise<ServersLifecycleResult> => {
        if (!isTrustedSender(event)) {
          return { ok: false, error: { code: 'forbidden' } };
        }
        if (args.length !== 1 || typeof args[0] !== 'string' || !UUID_PATTERN.test(args[0])) {
          return { ok: false, error: { code: 'validation' } };
        }
        const serverId = args[0];
        try {
          return await deps.runtime[action](serverId);
        } catch {
          return { ok: false, error: { code: 'stop_failed' } };
        }
      },
    );
  };
  registerLifecycleHandler(IPC_CHANNELS.serversStart, 'start');
  registerLifecycleHandler(IPC_CHANNELS.serversStop, 'stop');
  registerLifecycleHandler(IPC_CHANNELS.serversRestart, 'restart');

  deps.ipcMain.handle(
    IPC_CHANNELS.linksOpen,
    async (event, ...args: unknown[]): Promise<OpenLinkResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1) {
        return { ok: false, error: { code: 'validation' } };
      }
      const url = resolveExternalLink(args[0]);
      if (url === null) {
        return {
          ok: false,
          error: { code: isExternalLinkId(args[0]) ? 'forbidden' : 'validation' },
        };
      }
      try {
        await deps.shell.openExternal(url);
        return { ok: true };
      } catch {
        return { ok: false, error: { code: 'failed' } };
      }
    },
  );
}
