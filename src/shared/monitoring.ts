import type { ServerStatus } from './server-runtime';

export const MONITORING_POLL_INTERVAL_MS = 3000;
export const PLAYER_PING_TIMEOUT_MS = 1500;
export const PLAYER_PING_MAX_RESPONSE_BYTES = 65_536;

export interface SystemMetrics {
  cpuPercent: number | null;
  memoryTotalBytes: number | null;
  memoryUsedBytes: number | null;
  diskTotalBytes: number | null;
  diskUsedBytes: number | null;
  systemUptimeSeconds: number | null;
}

export interface ServerMonitoringMetrics {
  serverId: string;
  status: ServerStatus;
  processMemoryBytes: number | null;
  processCpuPercent: number | null;
  uptimeSeconds: number | null;
  playersOnline: number | null;
  playersMax: number | null;
}

export interface MonitoringSnapshot {
  timestamp: string;
  system: SystemMetrics;
  servers: ServerMonitoringMetrics[];
}

export type MonitoringGetResult =
  | { ok: true; snapshot: MonitoringSnapshot }
  | { ok: false; error: { code: 'forbidden' | 'io' } };

export function unavailableSystemMetrics(): SystemMetrics {
  return {
    cpuPercent: null,
    memoryTotalBytes: null,
    memoryUsedBytes: null,
    diskTotalBytes: null,
    diskUsedBytes: null,
    systemUptimeSeconds: null,
  };
}

export function unavailableServerMetrics(
  serverId: string,
  status: ServerStatus,
): ServerMonitoringMetrics {
  return {
    serverId,
    status,
    processMemoryBytes: null,
    processCpuPercent: null,
    uptimeSeconds: null,
    playersOnline: null,
    playersMax: null,
  };
}
