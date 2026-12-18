export type ServerDeleteMode = 'remove_only' | 'delete_files';

export interface ServerDeleteRequest {
  serverId: string;
  mode: ServerDeleteMode;
  confirmed: boolean;
  confirmName?: string;
}

export type ServerDeleteErrorCode =
  | 'forbidden'
  | 'validation'
  | 'not_found'
  | 'server_active'
  | 'unsafe_path'
  | 'confirm_name_mismatch'
  | 'busy'
  | 'io';

export type ServerDeleteResult =
  | { ok: true; mode: ServerDeleteMode; directoryDeleted: boolean; directoryMissing: boolean }
  | { ok: false; error: { code: ServerDeleteErrorCode } };

export interface DeletePathCheckOptions {
  platform: 'win32' | 'posix';
  homeDir: string;
  protectedDirectories?: string[];
  systemDirectories?: string[];
}

export type DeletePathCheckResult =
  | { ok: true; normalized: string }
  | { ok: false; error: { code: 'unsafe_path' } };
