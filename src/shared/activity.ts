export const ACTIVITY_LIMIT = 50;
export const ACTIVITY_SCHEMA_VERSION = 1 as const;

export const ACTIVITY_EVENT_TYPES = [
  'server_created',
  'server_started',
  'server_stopped',
  'server_crashed',
  'server_deleted',
  'backup_created',
  'backup_restored',
  'backup_deleted',
  'config_saved',
] as const;

export type ActivityEventType = (typeof ACTIVITY_EVENT_TYPES)[number];

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  timestamp: string;
  serverId: string | null;
  serverName: string;
  detail: string | null;
}

export interface ActivityLogV1 {
  schemaVersion: 1;
  events: ActivityEvent[];
}

export type ActivityListResult =
  | { ok: true; events: ActivityEvent[] }
  | { ok: false; error: { code: 'forbidden' | 'io' } };
