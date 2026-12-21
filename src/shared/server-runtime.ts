import type { MetadataErrorCode } from './minecraft';
import type { ServerRecord } from './server-registry';
import type { ValidationIssue } from './settings';

export type ServerStatus = 'stopped' | 'starting' | 'running' | 'stopping' | 'crashed';

export interface ServerRuntimeSnapshot {
  serverId: string;
  status: ServerStatus;
  pid: number | null;
  exitCode: number | null;
  signal: string | null;
  lastError: string | null;
  startedAt: string | null;
}

export type LifecycleErrorCode =
  | 'not_found'
  | 'already_running'
  | 'not_running'
  | 'busy'
  | 'missing_jar'
  | 'missing_bedrock_executable'
  | 'spawn_failed'
  | 'stop_failed';

export type LifecycleResult =
  | { ok: true; snapshot: ServerRuntimeSnapshot }
  | { ok: false; error: { code: LifecycleErrorCode; message?: string } };

export type SendCommandResult =
  | { ok: true }
  | {
      ok: false;
      error: { code: 'validation' | 'not_found' | 'not_running' | 'write_failed' | 'busy' };
    };

export type DownloadErrorCode =
  | 'unsupported_host'
  | 'http'
  | 'network'
  | 'timeout'
  | 'cancelled'
  | 'size_mismatch'
  | 'hash_mismatch'
  | 'exists'
  | 'io';

export type InstallProgress =
  | { phase: 'metadata' }
  | { phase: 'download'; receivedBytes: number; totalBytes: number }
  | { phase: 'writing' }
  | { phase: 'done' };

export type InstallErrorCode =
  | 'eula_required'
  | 'validation'
  | 'java_invalid'
  | 'java_incompatible'
  | 'metadata'
  | 'directory_not_empty'
  | 'directory_io'
  | 'download'
  | 'duplicate_name'
  | 'duplicate_directory'
  | 'store_io'
  | 'io';

export interface InstallError {
  code: InstallErrorCode;
  issues?: ValidationIssue[];
  downloadCode?: DownloadErrorCode;
  metadataCode?: MetadataErrorCode;
}

export type InstallServerResult =
  | { ok: true; server: ServerRecord }
  | { ok: false; error: InstallError };

export interface InstallServerRequest {
  config: unknown;
  versionId: unknown;
  javaExecutablePath: unknown;
  eulaAccepted: unknown;
}
