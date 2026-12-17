// CubiDock preload bridge.
// Keep this file standalone for sandboxed preload: the only runtime import is
// electron. Shared imports must stay type-only so tsc emits no local require().
import { contextBridge, ipcRenderer } from 'electron';
import type { CubiDockApi, DirectoryPurpose } from '../shared/ipc';
import type { SettingsPatch } from '../shared/settings';

const api: CubiDockApi = {
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    update: (patch: SettingsPatch) => ipcRenderer.invoke('settings:update', patch),
  },
  dialog: {
    selectDirectory: (purpose: DirectoryPurpose) =>
      ipcRenderer.invoke('dialog:select-directory', purpose),
  },
};

contextBridge.exposeInMainWorld('cubidock', api);
