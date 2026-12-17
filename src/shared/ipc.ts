import type {
  RecoveryNotice,
  SettingsPatch,
  SettingsV1,
  ValidationIssue,
} from './settings';

export const IPC_CHANNELS = {
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  dialogSelectDirectory: 'dialog:select-directory',
} as const;

export type DirectoryPurpose = 'server' | 'download';

export type SettingsGetResult =
  | {
      ok: true;
      settings: SettingsV1;
      recovery: RecoveryNotice | null;
      settingsFilePath: string;
    }
  | { ok: false; error: { code: 'forbidden' | 'io' } };

export type SettingsUpdateError =
  | { code: 'validation'; issues: ValidationIssue[] }
  | { code: 'io' }
  | { code: 'forbidden' };

export type SettingsUpdateResult =
  | { ok: true; settings: SettingsV1 }
  | { ok: false; error: SettingsUpdateError };

export type SelectDirectoryResult =
  | { ok: true; canceled: boolean; path: string | null }
  | { ok: false; error: { code: 'validation' | 'forbidden' | 'io' } };

export interface CubiDockApi {
  settings: {
    get(): Promise<SettingsGetResult>;
    update(patch: SettingsPatch): Promise<SettingsUpdateResult>;
  };
  dialog: {
    selectDirectory(purpose: DirectoryPurpose): Promise<SelectDirectoryResult>;
  };
}
