import path from 'node:path';
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { createSettingsStore, type SettingsStore } from '../modules/configuration/settings-store';
import { createConsoleHub, type ConsoleHub } from '../modules/logging/console-hub';
import { createServerRuntime, type ServerRuntime } from '../modules/server-management/lifecycle';
import { createServerStore, type ServerStore } from '../modules/server-management/server-store';
import { APP_NAME } from '../shared/app-info';
import { IPC_CHANNELS } from '../shared/ipc';
import type { ServerRuntimeSnapshot } from '../shared/server-runtime';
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
let consoleHub: ConsoleHub | null = null;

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
  const hub = createConsoleHub({
    onLine: (line) => {
      const contents = mainWindow?.webContents;
      if (contents !== undefined && !contents.isDestroyed()) {
        contents.send(IPC_CHANNELS.serversConsoleLine, line);
      }
    },
  });
  consoleHub = hub;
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
    },
  });

  registerIpcHandlers({
    ipcMain,
    dialog,
    shell,
    settingsStore,
    serverStore,
    runtime: serverRuntime,
    consoleHub: hub,
    userDataDirectory: app.getPath('userData'),
    getTrustedWebContents: () => mainWindow?.webContents ?? null,
    getWindow: () => mainWindow,
    isAllowedFrameUrl: isAllowedNavigation,
    platform,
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
    } catch {
      // Keep quitting even if a stop fails.
    } finally {
      shutdownComplete = true;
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
