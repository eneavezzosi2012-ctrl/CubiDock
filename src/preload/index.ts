// CubiDock preload bridge.
// Keep this file standalone for sandboxed preload: the only runtime import is
// electron. Shared imports must stay type-only so tsc emits no local require().
import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { ExternalLinkId } from '../shared/java';
import type { CubiDockApi, DirectoryPurpose, FilePurpose } from '../shared/ipc';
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
  },
  links: {
    open: (linkId: ExternalLinkId) => ipcRenderer.invoke('links:open', linkId),
  },
};

contextBridge.exposeInMainWorld('cubidock', api);
