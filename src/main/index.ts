import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { createSettingsStore, type SettingsStore } from '../modules/configuration/settings-store';
import { createActivityLog, type ActivityLog } from '../modules/logging/activity-log';
import { createConsoleHub } from '../modules/logging/console-hub';
import { createNetworkingManager } from '../modules/networking/manager';
import { createPlayitProvider } from '../modules/networking/playit-provider';
import type { NetworkingManager } from '../modules/networking/provider';
import { createUpdateService } from '../modules/update-checking/update-service';
import { createServerRuntime, type ServerRuntime } from '../modules/server-management/lifecycle';
import { createServerStore, type ServerStore } from '../modules/server-management/server-store';
import { createMonitoringCollector } from '../modules/system-monitoring/monitoring-collector';
import {
  attachWindowVisibility,
  createMonitoringPoller,
  type MonitoringPoller,
} from '../modules/system-monitoring/monitoring-poller';
import type { ActivityEventType } from '../shared/activity';
import { APP_NAME, APP_VERSION } from '../shared/app-info';
import { IPC_CHANNELS } from '../shared/ipc';
import type { ServerRuntimeSnapshot, ServerStatus } from '../shared/server-runtime';
import type { PathPlatform } from '../shared/settings';
import { registerIpcHandlers } from './ipc';
import { isAllowedNavigation as isAllowedUrlNavigation } from './navigation';

const devServerUrl = process.env.VITE_DEV_SERVER_URL;
const isDev = typeof devServerUrl === 'string' && devServerUrl.length > 0;
const platform: PathPlatform = process.platform === 'win32' ? 'win32' : 'posix';
const rendererIndexPath = path.join(__dirname, '../renderer/index.html');

const THEME_BACKGROUND: Record<'light' | 'dark', string> = {
  light: '#f4f6fb',
  dark: '#12151c',
};

let mainWindow: BrowserWindow | null = null;
let settingsStore: SettingsStore | null = null;
let serverStore: ServerStore | null = null;
let serverRuntime: ServerRuntime | null = null;
let activityLog: ActivityLog | null = null;
let monitoringPoller: MonitoringPoller | null = null;
let networkingManager: NetworkingManager | null = null;
const previousStatuses = new Map<string, ServerStatus>();

async function recordStatusActivity(
  serverId: string,
  type: ActivityEventType,
  detail: string | null,
): Promise<void> {
  if (serverStore === null || activityLog === null) {
    return;
  }
  try {
    const servers = await serverStore.list();
    const server = servers.find((item) => item.id === serverId);
    if (server === undefined) {
      return;
    }
    await activityLog.append({ type, serverId, serverName: server.name, detail });
  } catch {
    // Activity recording is best effort.
  }
}

function statusSystemLine(snapshot: ServerRuntimeSnapshot): string | null {
  switch (snapshot.status) {
    case 'starting':
      return 'Server starting...';
    case 'running':
      return 'Server started.';
    case 'stopping':
      return 'Server stopping...';
    case 'stopped':
      return 'Server stopped.';
    case 'crashed':
      return snapshot.lastError !== null
        ? `Server crashed: ${snapshot.lastError}`
        : 'Server crashed.';
    default:
      return null;
  }
}
let quitting = false;
let shutdownComplete = false;

function isAllowedNavigation(targetUrl: string): boolean {
  return isAllowedUrlNavigation(targetUrl, {
    isDev,
    devServerUrl,
    rendererIndexPath,
    platform,
  });
}

function createMainWindow(theme: 'light' | 'dark'): BrowserWindow {
  const window = new BrowserWindow({
    width: 1024,
    height: 680,
    minWidth: 760,
    minHeight: 520,
    title: APP_NAME,
    autoHideMenuBar: true,
    show: false,
    backgroundColor: THEME_BACKGROUND[theme],
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault();
    }
  });
  window.webContents.on('will-redirect', (event, url) => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault();
    }
  });

  window.once('ready-to-show', () => {
    window.show();
    console.log('[cubidock] main window ready');
  });

  const loadPromise =
    isDev && devServerUrl !== undefined
      ? window.loadURL(devServerUrl)
      : window.loadFile(rendererIndexPath);

  void loadPromise.catch((error: unknown) => {
    console.error('[cubidock] Failed to load main window:', error);
  });

  return window;
}

async function openMainWindow(): Promise<void> {
  if (settingsStore === null) {
    return;
  }
  const loaded = await settingsStore.load();
  const window = createMainWindow(loaded.settings.theme);
  mainWindow = window;
  const poller = monitoringPoller;
  if (poller !== null) {
    attachWindowVisibility(window, poller);
    poller.start();
  }
  window.on('closed', () => {
    if (mainWindow === window) {
      mainWindow = null;
    }
  });
}

app.setName(APP_NAME);

void app.whenReady().then(async () => {
  settingsStore = createSettingsStore({
    directory: app.getPath('userData'),
    defaults: {
      defaultServerDirectory: path.join(app.getPath('documents'), 'CubiDock', 'servers'),
      downloadDirectory: path.join(app.getPath('downloads'), 'CubiDock'),
    },
    platform,
  });
  serverStore = createServerStore({
    directory: app.getPath('userData'),
    platform,
  });
  activityLog = createActivityLog({
    directory: app.getPath('userData'),
    onChange: (events) => {
      const contents = mainWindow?.webContents;
      if (contents !== undefined && !contents.isDestroyed()) {
        contents.send(IPC_CHANNELS.activityChanged, events);
      }
    },
  });
  const hub = createConsoleHub({
    onLine: (line) => {
      const contents = mainWindow?.webContents;
      if (contents !== undefined && !contents.isDestroyed()) {
        contents.send(IPC_CHANNELS.serversConsoleLine, line);
      }
    },
  });
  serverRuntime = createServerRuntime({
    serverStore,
    platform,
    onOutput: (serverId, line, stream) => {
      hub.append(serverId, stream, line);
    },
    onStatusChange: (snapshot) => {
      const contents = mainWindow?.webContents;
      if (contents !== undefined && !contents.isDestroyed()) {
        contents.send(IPC_CHANNELS.serversStatusChanged, snapshot);
      }
      const text = statusSystemLine(snapshot);
      if (text !== null) {
        hub.append(snapshot.serverId, 'system', text);
      }
      const previous = previousStatuses.get(snapshot.serverId);
      previousStatuses.set(snapshot.serverId, snapshot.status);
      if (snapshot.status === 'running') {
        void recordStatusActivity(snapshot.serverId, 'server_started', null);
      } else if (snapshot.status === 'crashed') {
        void recordStatusActivity(snapshot.serverId, 'server_crashed', snapshot.lastError);
      } else if (
        snapshot.status === 'stopped' &&
        (previous === 'stopping' || previous === 'running')
      ) {
        void recordStatusActivity(snapshot.serverId, 'server_stopped', null);
      }
    },
  });

  const activeSettingsStore = settingsStore;
  const monitoringCollector = createMonitoringCollector({
    serverStore,
    runtime: serverRuntime,
    diskPaths: async () => {
      const paths: string[] = [];
      try {
        const loaded = await activeSettingsStore.load();
        paths.push(loaded.settings.defaultServerDirectory);
      } catch {
        // Fall back to the standard paths below.
      }
      paths.push(app.getPath('userData'), app.getPath('home'));
      return paths;
    },
  });
  monitoringPoller = createMonitoringPoller({
    collect: monitoringCollector,
    onSnapshot: (snapshot) => {
      const contents = mainWindow?.webContents;
      if (contents !== undefined && !contents.isDestroyed()) {
        contents.send(IPC_CHANNELS.monitoringSnapshot, snapshot);
      }
    },
  });

  networkingManager = createNetworkingManager([
    createPlayitProvider({
      baseDirectory: path.join(app.getPath('userData'), 'networking', 'playit'),
      platform,
      managedSupported: process.platform === 'win32',
      onStatusChange: (snapshot) => {
        const contents = mainWindow?.webContents;
        if (contents !== undefined && !contents.isDestroyed()) {
          contents.send(IPC_CHANNELS.networkingStatusChanged, snapshot);
        }
      },
    }),
  ]);
  const updateService = createUpdateService({ installedVersion: APP_VERSION });

  registerIpcHandlers({
    ipcMain,
    dialog,
    shell,
    settingsStore,
    serverStore,
    runtime: serverRuntime,
    consoleHub: hub,
    activityLog,
    monitoringPoller,
    networking: networkingManager,
    updateService,
    userDataDirectory: app.getPath('userData'),
    onServerDeleted: (serverId) => {
      previousStatuses.delete(serverId);
    },
    getTrustedWebContents: () => mainWindow?.webContents ?? null,
    getWindow: () => mainWindow,
    isAllowedFrameUrl: isAllowedNavigation,
    platform,
    windowsStore: process.windowsStore === true,
  });

  await openMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      void openMainWindow();
    }
  });
});

app.on('before-quit', (event) => {
  if (shutdownComplete) {
    return;
  }
  event.preventDefault();
  if (quitting) {
    return;
  }
  quitting = true;
  const runtime = serverRuntime;
  void (async () => {
    try {
      await runtime?.shutdownAll();
      await networkingManager?.shutdownAll();
    } catch {
      // Keep quitting even if a stop fails.
    } finally {
      shutdownComplete = true;
      monitoringPoller?.stop();
      runtime?.dispose();
      app.quit();
    }
  })();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
