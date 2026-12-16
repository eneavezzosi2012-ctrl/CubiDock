import type {
  BrowserWindow,
  Dialog,
  IpcMain,
  IpcMainInvokeEvent,
  OpenDialogOptions,
  WebContents,
} from 'electron';
import type { SettingsStore } from '../modules/configuration/settings-store';
import { isAbsolutePathForPlatform, type PathPlatform } from '../shared/settings';
import {
  IPC_CHANNELS,
  type DirectoryPurpose,
  type SelectDirectoryResult,
  type SettingsGetResult,
  type SettingsUpdateResult,
} from '../shared/ipc';

export interface IpcHandlerDeps {
  ipcMain: Pick<IpcMain, 'handle'>;
  dialog: Pick<Dialog, 'showOpenDialog'>;
  settingsStore: SettingsStore;
  getTrustedWebContents: () => WebContents | null;
  getWindow: () => BrowserWindow | null;
  isAllowedFrameUrl: (url: string) => boolean;
  platform: PathPlatform;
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

const DIALOG_TITLES: Record<DirectoryPurpose, string> = {
  server: 'Select default server directory',
  download: 'Select download directory',
};

export function registerIpcHandlers(deps: IpcHandlerDeps): void {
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
}
