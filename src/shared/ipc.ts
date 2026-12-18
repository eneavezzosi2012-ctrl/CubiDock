import type { ExternalLinkId, JavaRuntimeCandidate } from './java';
import type { MinecraftVersionDetails, MinecraftVersionSummary } from './minecraft';
import type { ServerRecordV1, ServerRecoveryNotice } from './server-registry';
import type {
  InstallError,
  InstallProgress,
  InstallServerRequest,
  LifecycleErrorCode,
  ServerRuntimeSnapshot,
} from './server-runtime';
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
  dialogSelectFile: 'dialog:select-file',
  versionsList: 'versions:list',
  versionsDetails: 'versions:details',
  javaDetect: 'java:detect',
  javaValidate: 'java:validate',
  serversList: 'servers:list',
  serversInstall: 'servers:install',
  serversInstallProgress: 'servers:install-progress',
  serversStart: 'servers:start',
  serversStop: 'servers:stop',
  serversRestart: 'servers:restart',
  serversStatusChanged: 'servers:status-changed',
  linksOpen: 'links:open',
} as const;

export type DirectoryPurpose = 'server' | 'download';
export type FilePurpose = 'java';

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

export type SelectFileResult =
  | { ok: true; canceled: boolean; path: string | null }
  | { ok: false; error: { code: 'validation' | 'forbidden' | 'io' } };

export type VersionsListResult =
  | { ok: true; latestRelease: string; versions: MinecraftVersionSummary[] }
  | {
      ok: false;
      error: {
        code: 'forbidden' | 'network' | 'http' | 'invalid_data' | 'timeout' | 'unsupported_host';
      };
    };

export type VersionDetailsResult =
  | { ok: true; details: MinecraftVersionDetails }
  | {
      ok: false;
      error: {
        code:
          | 'forbidden'
          | 'validation'
          | 'network'
          | 'http'
          | 'invalid_data'
          | 'hash_mismatch'
          | 'timeout'
          | 'unsupported_host'
          | 'no_server_download';
      };
    };

export type JavaDetectResult =
  | { ok: true; runtimes: JavaRuntimeCandidate[] }
  | { ok: false; error: { code: 'forbidden' } };

export type JavaValidateResult =
  | { ok: true; runtime: JavaRuntimeCandidate }
  | {
      ok: false;
      error: { code: 'forbidden' | 'validation' | 'invalid_path' | 'not_java' | 'failed' };
    };

export type ServersListResult =
  | {
      ok: true;
      servers: ServerRecordV1[];
      statuses: ServerRuntimeSnapshot[];
      recovery: ServerRecoveryNotice | null;
    }
  | { ok: false; error: { code: 'forbidden' | 'io' } };

export type ServersInstallResult =
  | { ok: true; server: ServerRecordV1 }
  | { ok: false; error: InstallError | { code: 'forbidden' } };

export type ServersLifecycleResult =
  | { ok: true; snapshot: ServerRuntimeSnapshot }
  | {
      ok: false;
      error: { code: LifecycleErrorCode | 'forbidden' | 'validation'; message?: string };
    };

export type OpenLinkResult =
  | { ok: true }
  | { ok: false; error: { code: 'forbidden' | 'validation' | 'failed' } };

export interface CubiDockApi {
  settings: {
    get(): Promise<SettingsGetResult>;
    update(patch: SettingsPatch): Promise<SettingsUpdateResult>;
  };
  dialog: {
    selectDirectory(purpose: DirectoryPurpose): Promise<SelectDirectoryResult>;
    selectFile(purpose: FilePurpose): Promise<SelectFileResult>;
  };
  versions: {
    list(): Promise<VersionsListResult>;
    details(versionId: string): Promise<VersionDetailsResult>;
  };
  java: {
    detect(): Promise<JavaDetectResult>;
    validate(executablePath: string): Promise<JavaValidateResult>;
  };
  servers: {
    list(): Promise<ServersListResult>;
    install(request: InstallServerRequest): Promise<ServersInstallResult>;
    start(serverId: string): Promise<ServersLifecycleResult>;
    stop(serverId: string): Promise<ServersLifecycleResult>;
    restart(serverId: string): Promise<ServersLifecycleResult>;
    onInstallProgress(listener: (progress: InstallProgress) => void): () => void;
    onStatusChanged(listener: (snapshot: ServerRuntimeSnapshot) => void): () => void;
  };
  links: {
    open(linkId: ExternalLinkId): Promise<OpenLinkResult>;
  };
}
