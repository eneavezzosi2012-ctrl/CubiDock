import path from 'node:path';
import { app, BrowserWindow } from 'electron';
import { APP_NAME } from '../shared/app-info.js';

const devServerUrl = process.env.VITE_DEV_SERVER_URL;
const isDev = typeof devServerUrl === 'string' && devServerUrl.length > 0;

function isAllowedNavigation(targetUrl: string): boolean {
  if (isDev && devServerUrl !== undefined) {
    return targetUrl.startsWith(devServerUrl);
  }
  return targetUrl.startsWith('file://');
}

function createMainWindow(): BrowserWindow {
  const mainWindow = new BrowserWindow({
    width: 900,
    height: 600,
    title: APP_NAME,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedNavigation(url)) {
      event.preventDefault();
    }
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    console.log('[cubidock] main window ready');
  });

  const loadPromise =
    isDev && devServerUrl !== undefined
      ? mainWindow.loadURL(devServerUrl)
      : mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  void loadPromise.catch((error: unknown) => {
    console.error('[cubidock] Failed to load main window:', error);
  });

  return mainWindow;
}

void app.whenReady().then(() => {
  app.setName(APP_NAME);
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
