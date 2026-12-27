import { lstat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type {
  BrowserWindow,
  Dialog,
  IpcMain,
  IpcMainInvokeEvent,
  OpenDialogOptions,
  SaveDialogOptions,
  Shell,
  WebContents,
} from 'electron';
import {
  createBackup,
  deleteBackup,
  listBackups,
  restoreBackup,
} from '../modules/backups/backup-service';
import type { SettingsStore } from '../modules/configuration/settings-store';
import {
  deleteEntry,
  listDirectory,
  readTextFile,
  saveTextFile,
} from '../modules/file-management/file-service';
import {
  readServerProperties,
  saveServerProperties,
} from '../modules/file-management/server-properties-service';
import {
  detectJavaRuntimes,
  validateJavaExecutable,
} from '../modules/java-runtime/detection';
import {
  createActivityLog,
  type ActivityInput,
  type ActivityLog,
} from '../modules/logging/activity-log';
import {
  createConsoleHub,
  exportDefaultFileName,
  writeConsoleExportFile,
  type ConsoleHub,
} from '../modules/logging/console-hub';
import type { MonitoringPoller } from '../modules/system-monitoring/monitoring-poller';
import { createNetworkingManager } from '../modules/networking/manager';
import { createPlayitProvider } from '../modules/networking/playit-provider';
import type { NetworkingManager } from '../modules/networking/provider';
import { isAllowedReleasePageUrl } from '../modules/update-checking/release-check';
import {
  createUpdateService,
  type UpdateService,
} from '../modules/update-checking/update-service';
import { importBedrockServer } from '../modules/bedrock-runtime/package-import';
import {
  readBedrockProperties,
  saveBedrockProperties,
} from '../modules/bedrock-runtime/properties-service';
import { deleteServer } from '../modules/server-management/delete';
import { installServer } from '../modules/server-management/install';
import type { ServerRuntime } from '../modules/server-management/lifecycle';
import {
  fetchVersionDetails,
  fetchVersionManifest,
} from '../modules/server-management/mojang-metadata';
import type { ServerStore } from '../modules/server-management/server-store';
import type { ActivityEvent } from '../shared/activity';
import type {
  BackupCreateResult,
  BackupDeleteResult,
  BackupListResult,
  BackupRestoreResult,
} from '../shared/backups';
import {
  BEDROCK_IMPORT_REQUEST_KEYS,
  getBedrockPlatformSupport,
  type BedrockAvailabilityResponse,
  type BedrockImportRequest,
  type BedrockImportResponse,
} from '../shared/bedrock';
import { isBackupFileName } from '../shared/backups';
import type { MonitoringGetResult } from '../shared/monitoring';
import {
  IPC_CHANNELS,
  type AppEnvironmentResult,
  type ConfigGetResult,
  type ConfigSaveResult,
  type DirectoryPurpose,
  type FilePurpose,
  type JavaDetectResult,
  type JavaValidateResult,
  type OpenDirectoryResult,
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
import type {
  FileDeleteResult,
  FileListResult,
  FileReadResult,
  FileSaveResult,
} from '../shared/file-manager';
import { isExternalLinkId } from '../shared/java';
import {
  NETWORKING_CONFIGURE_BINARY_KEYS,
  isNetworkingProviderId,
  normalizeSha256Hex,
  validatePlayitLoginUrl,
  type NetworkingProviderId,
} from '../shared/networking';
import type {
  ConsoleExportResult,
  ConsoleHistoryResult,
  ConsoleSendResult,
} from '../shared/server-console';
import { validateConsoleCommand } from '../shared/server-console';
import type { ServerDeleteResult } from '../shared/server-delete';
import type { ServerRecord } from '../shared/server-registry';
import type { InstallServerRequest, ServerStatus } from '../shared/server-runtime';
import { validateVersionId } from '../shared/servers';
import { isAbsolutePathForPlatform, type PathPlatform } from '../shared/settings';
import { resolveExternalLink } from './external-links';
import { APP_VERSION } from '../shared/app-info';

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
  dialog: Pick<Dialog, 'showOpenDialog' | 'showSaveDialog'>;
  shell: Pick<Shell, 'openExternal' | 'openPath'>;
  settingsStore: SettingsStore;
  serverStore: ServerStore;
  runtime: ServerRuntime;
  consoleHub?: ConsoleHub;
  activityLog?: ActivityLog;
  monitoringPoller?: Pick<MonitoringPoller, 'getLatest' | 'collectNow'>;
  userDataDirectory?: string;
  now?: () => Date;
  getTrustedWebContents: () => WebContents | null;
  getWindow: () => BrowserWindow | null;
  isAllowedFrameUrl: (url: string) => boolean;
  platform: PathPlatform;
  metadataClient?: MetadataClientLike;
  javaDetection?: JavaDetectionLike;
  installServerFn?: InstallServerFn;
  backupCreate?: typeof createBackup;
  backupRestore?: typeof restoreBackup;
  importBedrockFn?: typeof importBedrockServer;
  networking?: NetworkingManager;
  updateService?: UpdateService;
  windowsStore?: boolean;
  nodePlatform?: string;
  onServerDeleted?: (serverId: string) => void;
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
  return value === 'java' || value === 'bedrockZip' || value === 'playitBinary';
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

function sendErrorText(code: string): string {
  switch (code) {
    case 'not_running':
      return 'the server is not running.';
    case 'write_failed':
      return 'could not write to the server process.';
    case 'busy':
      return 'the server is busy.';
    case 'not_found':
      return 'the server was not found.';
    case 'validation':
      return 'the command is not valid.';
    default:
      return 'the command could not be sent.';
  }
}

const DELETE_REQUEST_KEYS = ['serverId', 'mode', 'confirmed', 'confirmName'];

export function registerIpcHandlers(deps: IpcHandlerDeps): void {
  const metadata = deps.metadataClient ?? { fetchVersionManifest, fetchVersionDetails };
  const javaDetection = deps.javaDetection ?? { detectJavaRuntimes, validateJavaExecutable };
  const installFn = deps.installServerFn ?? installServer;
  const createBackupFn = deps.backupCreate ?? createBackup;
  const restoreBackupFn = deps.backupRestore ?? restoreBackup;
  const importBedrockFn = deps.importBedrockFn ?? importBedrockServer;
  const nodePlatform = deps.nodePlatform ?? process.platform;
  const networking =
    deps.networking ??
    createNetworkingManager([
      createPlayitProvider({
        baseDirectory: path.join(
          deps.userDataDirectory ?? path.join(os.tmpdir(), 'cubidock-networking'),
          'networking',
          'playit',
        ),
        platform: deps.platform,
        managedSupported: nodePlatform === 'win32',
        onStatusChange: (snapshot) => {
          const trusted = deps.getTrustedWebContents();
          if (trusted !== null && !trusted.isDestroyed()) {
            trusted.send(IPC_CHANNELS.networkingStatusChanged, snapshot);
          }
        },
      }),
    ]);
  const updateService =
    deps.updateService ?? createUpdateService({ installedVersion: APP_VERSION });
  const consoleHub = deps.consoleHub ?? createConsoleHub();
  const activityLog =
    deps.activityLog ??
    createActivityLog({
      directory: deps.userDataDirectory ?? path.join(os.tmpdir(), 'cubidock-activity'),
      onChange: (events) => {
        const trusted = deps.getTrustedWebContents();
        if (trusted !== null && !trusted.isDestroyed()) {
          trusted.send(IPC_CHANNELS.activityChanged, events);
        }
      },
    });

  const safeRecordActivity = async (input: ActivityInput): Promise<void> => {
    try {
      await activityLog.append(input);
    } catch {
      // Activity recording is best effort and must not fail the main operation.
    }
  };

  const findServer = async (serverId: string) => {
    const servers = await deps.serverStore.list();
    return servers.find((server) => server.id === serverId) ?? null;
  };

  const isTrustedSender = (event: IpcMainInvokeEvent): boolean => {
    const trusted = deps.getTrustedWebContents();
    if (trusted === null || event.sender !== trusted) {
      return false;
    }
    let mainFrame: unknown;
    try {
      mainFrame = trusted.mainFrame;
    } catch {
      return false;
    }
    // Only the main frame of the trusted window may call privileged IPC handlers.
    if (mainFrame === undefined || event.senderFrame !== mainFrame) {
      return false;
    }
    const frameUrl = getSenderFrameUrl(event);
    if (frameUrl === null) {
      return false;
    }
    return deps.isAllowedFrameUrl(frameUrl);
  };

  const windowsStore = deps.windowsStore ?? process.windowsStore === true;

  deps.ipcMain.handle(
    IPC_CHANNELS.appEnvironment,
    async (event, ...args: unknown[]): Promise<AppEnvironmentResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 0) {
        return { ok: false, error: { code: 'validation' } };
      }
      return { ok: true, windowsStore };
    },
  );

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
      let options: OpenDialogOptions;
      if (args[0] === 'java') {
        options = { title: 'Select Java executable', properties: ['openFile'] };
      } else if (args[0] === 'bedrockZip') {
        options = {
          title: 'Select Bedrock Dedicated Server ZIP',
          properties: ['openFile'],
          filters: [{ name: 'ZIP archives', extensions: ['zip'] }],
        };
      } else {
        options = {
          title: 'Select Playit daemon executable',
          properties: ['openFile'],
          filters: [{ name: 'Windows executables', extensions: ['exe'] }],
        };
      }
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
    IPC_CHANNELS.bedrockAvailability,
    async (event): Promise<BedrockAvailabilityResponse> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      const support = getBedrockPlatformSupport(nodePlatform);
      if (support.supported) {
        return { ok: true, supported: true };
      }
      return { ok: true, supported: false, reason: support.reason };
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.bedrockImport,
    async (event, ...args: unknown[]): Promise<BedrockImportResponse> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isRecord(args[0])) {
        return {
          ok: false,
          error: { code: 'validation', issues: [{ path: '', code: 'invalid_object' }] },
        };
      }
      const request = args[0];
      for (const key of Object.keys(request)) {
        if (!(BEDROCK_IMPORT_REQUEST_KEYS as readonly string[]).includes(key)) {
          return {
            ok: false,
            error: { code: 'validation', issues: [{ path: key, code: 'unknown_field' }] },
          };
        }
      }
      for (const key of ['config', 'zipPath', 'licenseAccepted']) {
        if (!Object.prototype.hasOwnProperty.call(request, key)) {
          return {
            ok: false,
            error: { code: 'validation', issues: [{ path: key, code: 'missing_field' }] },
          };
        }
      }
      if (!getBedrockPlatformSupport(nodePlatform).supported) {
        return { ok: false, error: { code: 'platform_unsupported' } };
      }
      if (request.licenseAccepted !== true) {
        return { ok: false, error: { code: 'license_required' } };
      }
      const importRequest: BedrockImportRequest = {
        config: request.config,
        zipPath: request.zipPath,
        licenseAccepted: request.licenseAccepted,
        expectedSha256: request.expectedSha256,
      };
      try {
        const result = await importBedrockFn({
          config: importRequest.config,
          zipPath: importRequest.zipPath,
          licenseAccepted: importRequest.licenseAccepted,
          expectedSha256: importRequest.expectedSha256,
          platform: deps.platform,
          serverStore: deps.serverStore,
          now: deps.now,
          onProgress: (progress) => {
            const trusted = deps.getTrustedWebContents();
            if (trusted !== null && !trusted.isDestroyed()) {
              trusted.send(IPC_CHANNELS.serversInstallProgress, progress);
            }
          },
        });
        if (result.ok) {
          await safeRecordActivity({
            type: 'server_created',
            serverId: result.server.id,
            serverName: result.server.name,
            detail: result.server.versionId,
          });
        }
        return result;
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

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
        const result = await installFn({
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
        if (result.ok) {
          await safeRecordActivity({
            type: 'server_created',
            serverId: result.server.id,
            serverName: result.server.name,
            detail: result.server.versionId,
          });
        }
        return result;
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
    IPC_CHANNELS.serversConsoleHistory,
    async (event, ...args: unknown[]): Promise<ConsoleHistoryResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || typeof args[0] !== 'string' || !UUID_PATTERN.test(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const serverId = args[0];
      try {
        if ((await findServer(serverId)) === null) {
          return { ok: false, error: { code: 'not_found' } };
        }
        return { ok: true, lines: consoleHub.history(serverId) };
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.serversConsoleSend,
    async (event, ...args: unknown[]): Promise<ConsoleSendResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (
        args.length !== 2 ||
        typeof args[0] !== 'string' ||
        !UUID_PATTERN.test(args[0]) ||
        typeof args[1] !== 'string'
      ) {
        return { ok: false, error: { code: 'validation' } };
      }
      const serverId = args[0];
      const validation = validateConsoleCommand(args[1]);
      if (!validation.ok) {
        return { ok: false, error: { code: 'validation' } };
      }
      try {
        if ((await findServer(serverId)) === null) {
          return { ok: false, error: { code: 'not_found' } };
        }
        const result = await deps.runtime.sendCommand(serverId, validation.command);
        if (!result.ok) {
          consoleHub.append(
            serverId,
            'system',
            `Command failed: ${sendErrorText(result.error.code)}`,
          );
          return { ok: false, error: { code: result.error.code } };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.serversConsoleExport,
    async (event, ...args: unknown[]): Promise<ConsoleExportResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || typeof args[0] !== 'string' || !UUID_PATTERN.test(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const serverId = args[0];
      let record;
      try {
        record = await findServer(serverId);
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
      if (record === null) {
        return { ok: false, error: { code: 'not_found' } };
      }
      let downloadDirectory: string;
      try {
        const loaded = await deps.settingsStore.load();
        downloadDirectory = loaded.settings.downloadDirectory;
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
      const getNow = deps.now ?? ((): Date => new Date());
      const options: SaveDialogOptions = {
        title: 'Export console log',
        defaultPath: path.join(
          downloadDirectory,
          exportDefaultFileName(record.name, getNow()),
        ),
      };
      let saveResult;
      try {
        const parentWindow = deps.getWindow();
        saveResult =
          parentWindow === null
            ? await deps.dialog.showSaveDialog(options)
            : await deps.dialog.showSaveDialog(parentWindow, options);
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
      if (
        saveResult.canceled ||
        typeof saveResult.filePath !== 'string' ||
        saveResult.filePath.length === 0
      ) {
        return { ok: true, canceled: true, path: null };
      }
      if (!isAbsolutePathForPlatform(saveResult.filePath, deps.platform)) {
        return { ok: false, error: { code: 'validation' } };
      }
      const written = await writeConsoleExportFile(
        saveResult.filePath,
        consoleHub.buildExport(serverId),
      );
      if (!written.ok) {
        return { ok: false, error: { code: 'io' } };
      }
      return { ok: true, canceled: false, path: saveResult.filePath };
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.serversOpenDirectory,
    async (event, ...args: unknown[]): Promise<OpenDirectoryResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || typeof args[0] !== 'string' || !UUID_PATTERN.test(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      let record;
      try {
        record = await findServer(args[0]);
      } catch {
        return { ok: false, error: { code: 'open_failed' } };
      }
      if (record === null) {
        return { ok: false, error: { code: 'not_found' } };
      }
      try {
        const info = await lstat(record.directory);
        if (!info.isDirectory() || info.isSymbolicLink()) {
          return { ok: false, error: { code: 'validation' } };
        }
      } catch {
        return { ok: false, error: { code: 'not_found' } };
      }
      try {
        const errorMessage = await deps.shell.openPath(record.directory);
        if (typeof errorMessage === 'string' && errorMessage.length > 0) {
          return { ok: false, error: { code: 'open_failed' } };
        }
        return { ok: true };
      } catch {
        return { ok: false, error: { code: 'open_failed' } };
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.serversDelete,
    async (event, ...args: unknown[]): Promise<ServerDeleteResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isRecord(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const request = args[0];
      for (const key of Object.keys(request)) {
        if (!DELETE_REQUEST_KEYS.includes(key)) {
          return { ok: false, error: { code: 'validation' } };
        }
      }
      let settings;
      try {
        settings = (await deps.settingsStore.load()).settings;
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
      const protectedDirectories = [
        settings.defaultServerDirectory,
        settings.downloadDirectory,
      ];
      if (typeof deps.userDataDirectory === 'string') {
        protectedDirectories.push(deps.userDataDirectory);
      }
      try {
        let existing: ServerRecord | null = null;
        if (typeof request.serverId === 'string' && UUID_PATTERN.test(request.serverId)) {
          existing = await findServer(request.serverId).catch(() => null);
        }
        const result = await deleteServer({
          serverId: request.serverId,
          mode: request.mode,
          confirmed: request.confirmed,
          confirmName: request.confirmName,
          serverStore: deps.serverStore,
          runtime: deps.runtime,
          platform: deps.platform,
          protectedDirectories,
        });
        if (result.ok) {
          if (typeof request.serverId === 'string') {
            consoleHub.forget(request.serverId);
            deps.onServerDeleted?.(request.serverId);
          }
          if (existing !== null) {
            await safeRecordActivity({
              type: 'server_deleted',
              serverId: existing.id,
              serverName: existing.name,
              detail: null,
            });
          }
        }
        return result;
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  const resolveServer = async (
    serverId: unknown,
  ): Promise<
    | { ok: true; record: ServerRecord }
    | { ok: false; error: { code: 'validation' | 'not_found' | 'io' } }
  > => {
    if (typeof serverId !== 'string' || !UUID_PATTERN.test(serverId)) {
      return { ok: false, error: { code: 'validation' } };
    }
    try {
      const record = await findServer(serverId);
      if (record === null) {
        return { ok: false, error: { code: 'not_found' } };
      }
      return { ok: true, record };
    } catch {
      return { ok: false, error: { code: 'io' } };
    }
  };

  const resolveServerDirectory = async (
    serverId: unknown,
  ): Promise<
    | { ok: true; directory: string; record: ServerRecord }
    | { ok: false; error: { code: 'validation' | 'not_found' | 'io' } }
  > => {
    const resolved = await resolveServer(serverId);
    if (!resolved.ok) {
      return resolved;
    }
    return { ok: true, directory: resolved.record.directory, record: resolved.record };
  };

  const currentServerStatus = (serverId: string): ServerStatus =>
    deps.runtime.getSnapshot(serverId)?.status ?? 'stopped';

  deps.ipcMain.handle(
    IPC_CHANNELS.filesList,
    async (event, ...args: unknown[]): Promise<FileListResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 2) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServerDirectory(args[0]);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      return listDirectory(target.directory, args[1], { platform: deps.platform });
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.filesRead,
    async (event, ...args: unknown[]): Promise<FileReadResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 2) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServerDirectory(args[0]);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      return readTextFile(target.directory, args[1], { platform: deps.platform });
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.filesSave,
    async (event, ...args: unknown[]): Promise<FileSaveResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 3) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServerDirectory(args[0]);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      if (deps.runtime.isServerBusy(target.record.id)) {
        return { ok: false, error: { code: 'busy' } };
      }
      return saveTextFile(target.directory, args[1], args[2], { platform: deps.platform });
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.filesDelete,
    async (event, ...args: unknown[]): Promise<FileDeleteResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 3) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServerDirectory(args[0]);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      if (deps.runtime.isServerBusy(target.record.id)) {
        return { ok: false, error: { code: 'busy' } };
      }
      return deleteEntry(target.directory, args[1], args[2], { platform: deps.platform });
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.configGet,
    async (event, ...args: unknown[]): Promise<ConfigGetResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServerDirectory(args[0]);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      if (target.record.edition === 'bedrock') {
        return readBedrockProperties(target.directory, { platform: deps.platform });
      }
      return readServerProperties(target.directory, { platform: deps.platform });
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.configSave,
    async (event, ...args: unknown[]): Promise<ConfigSaveResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 2) {
        return { ok: false, error: { code: 'validation' } };
      }
      const serverId = args[0];
      const target = await resolveServerDirectory(serverId);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      if (deps.runtime.isServerBusy(target.record.id)) {
        return { ok: false, error: { code: 'busy' } };
      }
      const snapshot = deps.runtime.getSnapshot(serverId as string);
      const status = snapshot?.status ?? 'stopped';
      if (status !== 'stopped' && status !== 'crashed') {
        return { ok: false, error: { code: 'server_active' } };
      }
      const saved =
        target.record.edition === 'bedrock'
          ? await saveBedrockProperties(target.directory, args[1], {
              platform: deps.platform,
            })
          : await saveServerProperties(target.directory, args[1], {
              platform: deps.platform,
            });
      if (saved.ok) {
        await safeRecordActivity({
          type: 'config_saved',
          serverId: target.record.id,
          serverName: target.record.name,
          detail: null,
        });
      }
      return saved;
    },
  );

  const isBackupRequest = (
    value: unknown,
  ): value is { serverId: unknown; fileName: unknown; confirmed: unknown } => {
    if (!isRecord(value)) {
      return false;
    }
    const keys = Object.keys(value);
    return (
      keys.length === 3 && ['serverId', 'fileName', 'confirmed'].every((key) => keys.includes(key))
    );
  };

  deps.ipcMain.handle(
    IPC_CHANNELS.backupsList,
    async (event, ...args: unknown[]): Promise<BackupListResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServer(args[0]);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      return listBackups(target.record.directory, { platform: deps.platform, now: deps.now });
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.backupsCreate,
    async (event, ...args: unknown[]): Promise<BackupCreateResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServer(args[0]);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      const gate = deps.runtime.beginServerBackup(target.record.id);
      if (!gate.ok) {
        return { ok: false, error: { code: gate.error.code } };
      }
      try {
        const result = await createBackupFn({
          server: target.record,
          status: currentServerStatus(target.record.id),
          platform: deps.platform,
          now: deps.now,
        });
        if (result.ok) {
          await safeRecordActivity({
            type: 'backup_created',
            serverId: target.record.id,
            serverName: target.record.name,
            detail: result.backup.fileName,
          });
        }
        return result;
      } catch {
        return { ok: false, error: { code: 'io' } };
      } finally {
        deps.runtime.endServerBackup(target.record.id);
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.backupsRestore,
    async (event, ...args: unknown[]): Promise<BackupRestoreResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isBackupRequest(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const request = args[0];
      if (request.confirmed !== true || !isBackupFileName(request.fileName)) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServer(request.serverId);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      const gate = deps.runtime.beginServerBackup(target.record.id);
      if (!gate.ok) {
        return { ok: false, error: { code: gate.error.code } };
      }
      try {
        const result = await restoreBackupFn({
          server: target.record,
          status: currentServerStatus(target.record.id),
          fileName: request.fileName,
          confirmed: true,
          platform: deps.platform,
          now: deps.now,
        });
        if (result.ok) {
          await safeRecordActivity({
            type: 'backup_restored',
            serverId: target.record.id,
            serverName: target.record.name,
            detail: result.backup.fileName,
          });
        }
        return result;
      } catch {
        return { ok: false, error: { code: 'io' } };
      } finally {
        deps.runtime.endServerBackup(target.record.id);
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.backupsDelete,
    async (event, ...args: unknown[]): Promise<BackupDeleteResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isBackupRequest(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const request = args[0];
      if (request.confirmed !== true || !isBackupFileName(request.fileName)) {
        return { ok: false, error: { code: 'validation' } };
      }
      const target = await resolveServer(request.serverId);
      if (!target.ok) {
        return { ok: false, error: { code: target.error.code } };
      }
      if (deps.runtime.isServerBusy(target.record.id)) {
        return { ok: false, error: { code: 'busy' } };
      }
      const result = await deleteBackup({
        serverDir: target.record.directory,
        fileName: request.fileName,
        confirmed: true,
        platform: deps.platform,
      });
      if (result.ok) {
        await safeRecordActivity({
          type: 'backup_deleted',
          serverId: target.record.id,
          serverName: target.record.name,
          detail: request.fileName,
        });
      }
      return result;
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.monitoringGet,
    async (event): Promise<MonitoringGetResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      const poller = deps.monitoringPoller;
      if (poller === undefined) {
        return { ok: false, error: { code: 'io' } };
      }
      const snapshot = poller.getLatest() ?? (await poller.collectNow());
      if (snapshot === null) {
        return { ok: false, error: { code: 'io' } };
      }
      return { ok: true, snapshot };
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.activityList,
    async (event): Promise<{ ok: true; events: ActivityEvent[] } | { ok: false; error: { code: 'forbidden' | 'io' } }> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      try {
        return { ok: true, events: await activityLog.list() };
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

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

  const resolveNetworkingProvider = (args: unknown[]): NetworkingProviderId | null =>
    args.length === 1 && isNetworkingProviderId(args[0]) ? args[0] : null;

  deps.ipcMain.handle(IPC_CHANNELS.networkingStatus, async (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    const providerId = resolveNetworkingProvider(args);
    if (providerId === null) {
      return { ok: false, error: { code: 'validation' } };
    }
    try {
      return await networking.getStatus(providerId);
    } catch {
      return { ok: false, error: { code: 'io' } };
    }
  });

  deps.ipcMain.handle(IPC_CHANNELS.networkingStart, async (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    const providerId = resolveNetworkingProvider(args);
    if (providerId === null) {
      return { ok: false, error: { code: 'validation' } };
    }
    try {
      return await networking.start(providerId);
    } catch {
      return { ok: false, error: { code: 'daemon_error' } };
    }
  });

  deps.ipcMain.handle(IPC_CHANNELS.networkingStop, async (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    const providerId = resolveNetworkingProvider(args);
    if (providerId === null) {
      return { ok: false, error: { code: 'validation' } };
    }
    try {
      return await networking.stop(providerId);
    } catch {
      return { ok: false, error: { code: 'daemon_error' } };
    }
  });

  deps.ipcMain.handle(
    IPC_CHANNELS.networkingConnectionInfo,
    async (event, ...args: unknown[]) => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      const providerId = resolveNetworkingProvider(args);
      if (providerId === null) {
        return { ok: false, error: { code: 'validation' } };
      }
      try {
        return await networking.getConnectionInfo(providerId);
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  deps.ipcMain.handle(
    IPC_CHANNELS.networkingConfigureBinary,
    async (event, ...args: unknown[]) => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (args.length !== 1 || !isRecord(args[0])) {
        return { ok: false, error: { code: 'validation' } };
      }
      const request = args[0];
      for (const key of Object.keys(request)) {
        if (!(NETWORKING_CONFIGURE_BINARY_KEYS as readonly string[]).includes(key)) {
          return { ok: false, error: { code: 'validation' } };
        }
      }
      if (
        !Object.prototype.hasOwnProperty.call(request, 'providerId') ||
        !Object.prototype.hasOwnProperty.call(request, 'binaryPath')
      ) {
        return { ok: false, error: { code: 'validation' } };
      }
      if (
        !isNetworkingProviderId(request.providerId) ||
        typeof request.binaryPath !== 'string' ||
        !isAbsolutePathForPlatform(request.binaryPath, deps.platform)
      ) {
        return { ok: false, error: { code: 'validation' } };
      }
      let expectedSha256: string | null = null;
      if (request.expectedSha256 !== undefined && request.expectedSha256 !== null) {
        expectedSha256 = normalizeSha256Hex(request.expectedSha256);
        if (expectedSha256 === null) {
          return { ok: false, error: { code: 'validation' } };
        }
      }
      try {
        return await networking.configureBinary(
          request.providerId,
          request.binaryPath,
          expectedSha256,
        );
      } catch {
        return { ok: false, error: { code: 'io' } };
      }
    },
  );

  deps.ipcMain.handle(IPC_CHANNELS.networkingOpenLogin, async (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    const providerId = resolveNetworkingProvider(args);
    if (providerId === null) {
      return { ok: false, error: { code: 'validation' } };
    }
    try {
      const result = await networking.getStatus(providerId);
      if (!result.ok) {
        return { ok: false, error: { code: 'not_available' } };
      }
      const url = validatePlayitLoginUrl(result.status.loginLink);
      if (url === null) {
        return { ok: false, error: { code: 'not_available' } };
      }
      await deps.shell.openExternal(url);
      return { ok: true };
    } catch {
      return { ok: false, error: { code: 'failed' } };
    }
  });

  deps.ipcMain.handle(IPC_CHANNELS.updateCheck, async (event, ...args: unknown[]) => {
    if (!isTrustedSender(event)) {
      return { ok: false, error: { code: 'forbidden' } };
    }
    if (windowsStore) {
      return { ok: false, error: { code: 'store_managed' } };
    }
    if (args.length !== 0) {
      return { ok: false, error: { code: 'validation' } };
    }
    try {
      return await updateService.check();
    } catch {
      return { ok: false, error: { code: 'internal' } };
    }
  });

  deps.ipcMain.handle(
    IPC_CHANNELS.updateOpenRelease,
    async (event, ...args: unknown[]): Promise<OpenLinkResult> => {
      if (!isTrustedSender(event)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      if (windowsStore) {
        return { ok: false, error: { code: 'store_managed' } };
      }
      if (args.length !== 1 || typeof args[0] !== 'string') {
        return { ok: false, error: { code: 'validation' } };
      }
      const resolved = updateService.openRelease(args[0]);
      if (!resolved.ok) {
        return { ok: false, error: { code: resolved.error.code } };
      }
      if (!isAllowedReleasePageUrl(resolved.url)) {
        return { ok: false, error: { code: 'forbidden' } };
      }
      try {
        await deps.shell.openExternal(resolved.url);
        return { ok: true };
      } catch {
        return { ok: false, error: { code: 'failed' } };
      }
    },
  );
}
