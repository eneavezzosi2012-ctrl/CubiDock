import type {
  MonitoringSnapshot,
  ServerMonitoringMetrics,
} from '../../shared/monitoring';
import type { ServerRecord } from '../../shared/server-registry';
import type { ServerRuntimeSnapshot } from '../../shared/server-runtime';
import type { ServerRuntime } from '../server-management/lifecycle';
import type { ServerStore } from '../server-management/server-store';
import {
  computeProcessCpuPercent,
  readLinuxProcessSample,
  type ProcessSample,
} from './process-metrics';
import { pingServerPlayers, type PlayerPingResult } from './server-ping';
import { collectSystemMetrics, type CpuSample } from './system-metrics';

export interface MonitoringCollectorOptions {
  serverStore: ServerStore;
  runtime: Pick<ServerRuntime, 'list'>;
  diskPaths: string[] | (() => string[] | Promise<string[]>);
  now?: () => Date;
  readProcessSample?: (pid: number) => Promise<ProcessSample | null>;
  pingPlayers?: (port: number) => Promise<PlayerPingResult | null>;
}

export function createMonitoringCollector(
  options: MonitoringCollectorOptions,
): () => Promise<MonitoringSnapshot> {
  const getNow = options.now ?? (() => new Date());
  const readSample =
    options.readProcessSample ?? ((pid: number) => readLinuxProcessSample(pid));
  const ping = options.pingPlayers ?? ((port: number) => pingServerPlayers({ port }));
  let previousCpu: CpuSample | null = null;
  const previousProcess = new Map<number, { sample: ProcessSample; timestampMs: number }>();

  return async () => {
    const now = getNow();
    const nowMs = now.getTime();
    let diskPaths: string[];
    try {
      diskPaths =
        typeof options.diskPaths === 'function'
          ? await options.diskPaths()
          : options.diskPaths;
    } catch {
      diskPaths = [];
    }
    const systemResult = await collectSystemMetrics({
      diskPaths,
      previousCpu,
    });
    if (systemResult.cpuSample !== null) {
      previousCpu = systemResult.cpuSample;
    }

    const servers = await options.serverStore
      .list()
      .catch((): ServerRecord[] => []);
    const runtimeSnapshots = await options.runtime
      .list()
      .catch((): ServerRuntimeSnapshot[] => []);
    const statusById = new Map(runtimeSnapshots.map((snapshot) => [snapshot.serverId, snapshot]));
    const activePids = new Set<number>();

    const serverMetrics = await Promise.all(
      servers.map(async (server): Promise<ServerMonitoringMetrics> => {
        const runtimeSnapshot = statusById.get(server.id);
        const status = runtimeSnapshot?.status ?? 'stopped';
        const pid = runtimeSnapshot?.pid ?? null;
        const metrics: ServerMonitoringMetrics = {
          serverId: server.id,
          status,
          processMemoryBytes: null,
          processCpuPercent: null,
          uptimeSeconds: null,
          playersOnline: null,
          playersMax: null,
        };
        if (status === 'running' && runtimeSnapshot?.startedAt) {
          const startedMs = Date.parse(runtimeSnapshot.startedAt);
          if (Number.isFinite(startedMs)) {
            metrics.uptimeSeconds = Math.max(0, Math.floor((nowMs - startedMs) / 1000));
          }
        }
        if (status === 'running' && pid !== null && pid > 0) {
          activePids.add(pid);
          const sample = await readSample(pid);
          if (sample !== null) {
            metrics.processMemoryBytes = sample.rssBytes;
            metrics.processCpuPercent = computeProcessCpuPercent(
              previousProcess.get(pid) ?? null,
              { sample, timestampMs: nowMs },
            );
            previousProcess.set(pid, { sample, timestampMs: nowMs });
          } else {
            previousProcess.delete(pid);
          }
        }
        if (status === 'running' && server.edition === 'java') {
          const players = await ping(server.port);
          if (players !== null) {
            metrics.playersOnline = players.online;
            metrics.playersMax = players.max;
          }
        }
        return metrics;
      }),
    );

    for (const pid of [...previousProcess.keys()]) {
      if (!activePids.has(pid)) {
        previousProcess.delete(pid);
      }
    }

    return {
      timestamp: now.toISOString(),
      system: systemResult.metrics,
      servers: serverMetrics,
    };
  };
}
