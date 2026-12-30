import type { ActivityEvent } from './activity';
import type {
  BackupCreateResult,
  BackupDeleteRequest,
  BackupDeleteResult,
  BackupListResult,
  BackupRestoreRequest,
  BackupRestoreResult,
} from './backups';
import type {
  FileDeleteResult,
  FileListResult,
  FileReadResult,
  FileSaveResult,
} from './file-manager';
import type { MonitoringGetResult, MonitoringSnapshot } from './monitoring';
import type {
  BedrockAvailabilityResponse,
  BedrockImportRequest,
  BedrockImportResponse,
} from './bedrock';
import type { BedrockPropertiesReadResult, BedrockPropertiesSaveResult } from './bedrock-properties';
import type { ExternalLinkId, JavaRuntimeCandidate } from './java';
import type { MinecraftVersionDetails, MinecraftVersionSummary } from './minecraft';
import type {
  ServerPropertiesReadResult,
  ServerPropertiesSaveResult,
} from './server-properties';
import type { ServerDeleteRequest, ServerDeleteResult } from './server-delete';
import type { ServerRecord, ServerRecoveryNotice } from './server-registry';
import type {
  ConsoleExportResult,
  ConsoleHistoryResult,
  ConsoleLine,
  ConsoleSendResult,
} from './server-console';
import type {
  InstallError,
  InstallProgress,
  InstallServerRequest,
  LifecycleErrorCode,
  ServerRuntimeSnapshot,
} from './server-runtime';
import type {
  NetworkingConfigureBinaryRequest,
  NetworkingConnectionInfoResult,
  NetworkingOpenLoginResult,
  NetworkingProviderId,
  NetworkingResult,
  NetworkingStatusSnapshot,
  NetworkingStatusResult,
} from './networking';
import type {
  RecoveryNotice,
  SettingsPatch,
  SettingsV1,
  ValidationIssue,
} from './settings';
import type { UpdateCheckResult } from './update';

export const IPC_CHANNELS = {
  appEnvironment: 'app:environment',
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
  serversConsoleHistory: 'servers:console-history',
  serversConsoleSend: 'servers:console-send',
  serversConsoleExport: 'servers:console-export',
  serversConsoleLine: 'servers:console-line',
  serversOpenDirectory: 'servers:open-directory',
  serversDelete: 'servers:delete',
  filesList: 'files:list',
  filesRead: 'files:read',
  filesSave: 'files:save',
  filesDelete: 'files:delete',
  configGet: 'config:get',
  configSave: 'config:save',
  linksOpen: 'links:open',
  backupsList: 'backups:list',
  backupsCreate: 'backups:create',
  backupsRestore: 'backups:restore',
  backupsDelete: 'backups:delete',
  monitoringGet: 'monitoring:get',
  monitoringSnapshot: 'monitoring:snapshot',
  activityList: 'activity:list',
  activityChanged: 'activity:changed',
  bedrockAvailability: 'bedrock:availability',
  bedrockImport: 'bedrock:import',
  networkingStatus: 'networking:status',
  networkingStart: 'networking:start',
  networkingStop: 'networking:stop',
  networkingConnectionInfo: 'networking:connection-info',
  networkingConfigureBinary: 'networking:configure-binary',
  networkingOpenLogin: 'networking:open-login',
  networkingStatusChanged: 'networking:status-changed',
  updateCheck: 'update:check',
  updateOpenRelease: 'update:open-release',
} as const;

export type AppEnvironmentResult =
  | { ok: true; windowsStore: boolean }
  | { ok: false; error: { code: 'forbidden' | 'validation' } };

export type DirectoryPurpose = 'server' | 'download';
export type FilePurpose = 'java' | 'bedrockZip' | 'playitBinary';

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
      servers: ServerRecord[];
      statuses: ServerRuntimeSnapshot[];
      recovery: ServerRecoveryNotice | null;
    }
  | { ok: false; error: { code: 'forbidden' | 'io' } };

export type ServersInstallResult =
  | { ok: true; server: ServerRecord }
  | { ok: false; error: InstallError | { code: 'forbidden' } };

export type ConfigGetResult =
  | ServerPropertiesReadResult
  | BedrockPropertiesReadResult;

export type ConfigSaveResult =
  | ServerPropertiesSaveResult
  | BedrockPropertiesSaveResult;

export type ServersLifecycleResult =
  | { ok: true; snapshot: ServerRuntimeSnapshot }
  | {
      ok: false;
      error: { code: LifecycleErrorCode | 'forbidden' | 'validation'; message?: string };
    };

export type OpenDirectoryResult =
  | { ok: true }
  | {
      ok: false;
      error: { code: 'forbidden' | 'validation' | 'not_found' | 'open_failed' };
    };

export type OpenLinkResult =
  | { ok: true }
  | { ok: false; error: { code: 'forbidden' | 'store_managed' | 'validation' | 'failed' } };

export interface CubiDockApi {
  environment: {
    get(): Promise<AppEnvironmentResult>;
  };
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
    consoleHistory(serverId: string): Promise<ConsoleHistoryResult>;
    sendCommand(serverId: string, command: string): Promise<ConsoleSendResult>;
    exportConsole(serverId: string): Promise<ConsoleExportResult>;
    onConsoleLine(listener: (line: ConsoleLine) => void): () => void;
    openDirectory(serverId: string): Promise<OpenDirectoryResult>;
    delete(request: ServerDeleteRequest): Promise<ServerDeleteResult>;
  };
  files: {
    list(serverId: string, path: string): Promise<FileListResult>;
    read(serverId: string, path: string): Promise<FileReadResult>;
    save(serverId: string, path: string, content: string): Promise<FileSaveResult>;
    delete(serverId: string, path: string, confirmed: boolean): Promise<FileDeleteResult>;
  };
  config: {
    get(serverId: string): Promise<ConfigGetResult>;
    save(serverId: string, fields: unknown): Promise<ConfigSaveResult>;
  };
  bedrock: {
    availability(): Promise<BedrockAvailabilityResponse>;
    import(request: BedrockImportRequest): Promise<BedrockImportResponse>;
  };
  networking: {
    status(providerId: NetworkingProviderId): Promise<NetworkingStatusResult>;
    start(providerId: NetworkingProviderId): Promise<NetworkingResult>;
    stop(providerId: NetworkingProviderId): Promise<NetworkingResult>;
    connectionInfo(providerId: NetworkingProviderId): Promise<NetworkingConnectionInfoResult>;
    configureBinary(request: NetworkingConfigureBinaryRequest): Promise<NetworkingResult>;
    openLogin(providerId: NetworkingProviderId): Promise<NetworkingOpenLoginResult>;
    onStatusChanged(listener: (snapshot: NetworkingStatusSnapshot) => void): () => void;
  };
  update: {
    check(): Promise<UpdateCheckResult>;
    openRelease(tag: string): Promise<OpenLinkResult>;
  };
  links: {
    open(linkId: ExternalLinkId): Promise<OpenLinkResult>;
  };
  backups: {
    list(serverId: string): Promise<BackupListResult>;
    create(serverId: string): Promise<BackupCreateResult>;
    restore(request: BackupRestoreRequest): Promise<BackupRestoreResult>;
    delete(request: BackupDeleteRequest): Promise<BackupDeleteResult>;
  };
  monitoring: {
    get(): Promise<MonitoringGetResult>;
    onSnapshot(listener: (snapshot: MonitoringSnapshot) => void): () => void;
  };
  activity: {
    list(): Promise<{ ok: true; events: ActivityEvent[] } | { ok: false; error: { code: 'forbidden' | 'io' } }>;
    onChanged(listener: (events: ActivityEvent[]) => void): () => void;
  };
}
