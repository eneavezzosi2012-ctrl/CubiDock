// CubiDock preload bridge.
// Keep this file standalone for sandboxed preload: the only runtime import is
// electron. Shared imports must stay type-only so tsc emits no local require().
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ActivityEvent } from '../shared/activity';
import type { BackupDeleteRequest, BackupRestoreRequest } from '../shared/backups';
import type { ExternalLinkId } from '../shared/java';
import type { CubiDockApi, DirectoryPurpose, FilePurpose } from '../shared/ipc';
import type { MonitoringSnapshot } from '../shared/monitoring';
import type { ServerDeleteRequest } from '../shared/server-delete';
import type { ConsoleLine } from '../shared/server-console';
import type { BedrockImportRequest } from '../shared/bedrock';
import type {
  NetworkingConfigureBinaryRequest,
  NetworkingProviderId,
  NetworkingStatusSnapshot,
} from '../shared/networking';
import type {
  InstallProgress,
  InstallServerRequest,
  ServerRuntimeSnapshot,
} from '../shared/server-runtime';
import type { SettingsPatch } from '../shared/settings';

function subscribe<T>(channel: string, listener: (payload: T) => void): () => void {
  const wrapped = (_event: IpcRendererEvent, payload: T): void => {
    listener(payload);
  };
  ipcRenderer.on(channel, wrapped);
  return () => {
    ipcRenderer.removeListener(channel, wrapped);
  };
}

const api: CubiDockApi = {
  environment: {
    get: () => ipcRenderer.invoke('app:environment'),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch: SettingsPatch) => ipcRenderer.invoke('settings:update', patch),
  },
  dialog: {
    selectDirectory: (purpose: DirectoryPurpose) =>
      ipcRenderer.invoke('dialog:select-directory', purpose),
    selectFile: (purpose: FilePurpose) => ipcRenderer.invoke('dialog:select-file', purpose),
  },
  versions: {
    list: () => ipcRenderer.invoke('versions:list'),
    details: (versionId: string) => ipcRenderer.invoke('versions:details', versionId),
  },
  java: {
    detect: () => ipcRenderer.invoke('java:detect'),
    validate: (executablePath: string) => ipcRenderer.invoke('java:validate', executablePath),
  },
  servers: {
    list: () => ipcRenderer.invoke('servers:list'),
    install: (request: InstallServerRequest) => ipcRenderer.invoke('servers:install', request),
    start: (serverId: string) => ipcRenderer.invoke('servers:start', serverId),
    stop: (serverId: string) => ipcRenderer.invoke('servers:stop', serverId),
    restart: (serverId: string) => ipcRenderer.invoke('servers:restart', serverId),
    onInstallProgress: (listener: (progress: InstallProgress) => void) =>
      subscribe('servers:install-progress', listener),
    onStatusChanged: (listener: (snapshot: ServerRuntimeSnapshot) => void) =>
      subscribe('servers:status-changed', listener),
    consoleHistory: (serverId: string) =>
      ipcRenderer.invoke('servers:console-history', serverId),
    sendCommand: (serverId: string, command: string) =>
      ipcRenderer.invoke('servers:console-send', serverId, command),
    exportConsole: (serverId: string) =>
      ipcRenderer.invoke('servers:console-export', serverId),
    onConsoleLine: (listener: (line: ConsoleLine) => void) =>
      subscribe('servers:console-line', listener),
    openDirectory: (serverId: string) =>
      ipcRenderer.invoke('servers:open-directory', serverId),
    delete: (request: ServerDeleteRequest) => ipcRenderer.invoke('servers:delete', request),
  },
  files: {
    list: (serverId: string, targetPath: string) =>
      ipcRenderer.invoke('files:list', serverId, targetPath),
    read: (serverId: string, targetPath: string) =>
      ipcRenderer.invoke('files:read', serverId, targetPath),
    save: (serverId: string, targetPath: string, content: string) =>
      ipcRenderer.invoke('files:save', serverId, targetPath, content),
    delete: (serverId: string, targetPath: string, confirmed: boolean) =>
      ipcRenderer.invoke('files:delete', serverId, targetPath, confirmed),
  },
  config: {
    get: (serverId: string) => ipcRenderer.invoke('config:get', serverId),
    save: (serverId: string, fields: unknown) => ipcRenderer.invoke('config:save', serverId, fields),
  },
  links: {
    open: (linkId: ExternalLinkId) => ipcRenderer.invoke('links:open', linkId),
  },
  backups: {
    list: (serverId: string) => ipcRenderer.invoke('backups:list', serverId),
    create: (serverId: string) => ipcRenderer.invoke('backups:create', serverId),
    restore: (request: BackupRestoreRequest) => ipcRenderer.invoke('backups:restore', request),
    delete: (request: BackupDeleteRequest) => ipcRenderer.invoke('backups:delete', request),
  },
  monitoring: {
    get: () => ipcRenderer.invoke('monitoring:get'),
    onSnapshot: (listener: (snapshot: MonitoringSnapshot) => void) =>
      subscribe('monitoring:snapshot', listener),
  },
  activity: {
    list: () => ipcRenderer.invoke('activity:list'),
    onChanged: (listener: (events: ActivityEvent[]) => void) =>
      subscribe('activity:changed', listener),
  },
  bedrock: {
    availability: () => ipcRenderer.invoke('bedrock:availability'),
    import: (request: BedrockImportRequest) => ipcRenderer.invoke('bedrock:import', request),
  },
  networking: {
    status: (providerId: NetworkingProviderId) =>
      ipcRenderer.invoke('networking:status', providerId),
    start: (providerId: NetworkingProviderId) =>
      ipcRenderer.invoke('networking:start', providerId),
    stop: (providerId: NetworkingProviderId) =>
      ipcRenderer.invoke('networking:stop', providerId),
    connectionInfo: (providerId: NetworkingProviderId) =>
      ipcRenderer.invoke('networking:connection-info', providerId),
    configureBinary: (request: NetworkingConfigureBinaryRequest) =>
      ipcRenderer.invoke('networking:configure-binary', request),
    openLogin: (providerId: NetworkingProviderId) =>
      ipcRenderer.invoke('networking:open-login', providerId),
    onStatusChanged: (listener: (snapshot: NetworkingStatusSnapshot) => void) =>
      subscribe('networking:status-changed', listener),
  },
  update: {
    check: () => ipcRenderer.invoke('update:check'),
    openRelease: (tag: string) => ipcRenderer.invoke('update:open-release', tag),
  },
};

contextBridge.exposeInMainWorld('cubidock', api);
