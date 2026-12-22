import { describe, expect, it } from 'vitest';
import { createMonitoringCollector } from '../../src/modules/system-monitoring/monitoring-collector';
import type { ServerStore } from '../../src/modules/server-management/server-store';
import type { BedrockServerRecord } from '../../src/shared/server-registry';
import type { ServerRuntimeSnapshot } from '../../src/shared/server-runtime';

const RECORD: BedrockServerRecord = {
  id: '623e4567-e89b-12d3-a456-426614174000',
  name: 'Bedrock Monitor',
  edition: 'bedrock',
  versionId: '1.26.71.1',
  versionType: 'release',
  directory: 'C:\\Servers\\bedrock-monitor',
  port: 19132,
  udpPorts: '',
  maxPlayers: 10,
  gameMode: 'survival',
  difficulty: 'easy',
  worldName: 'Bedrock level',
  serverName: 'Dedicated Server',
  onlineMode: true,
  allowList: true,
  viewDistance: 32,
  licenseAcceptedAt: '2026-12-21T09:00:00.000Z',
  createdAt: '2026-12-21T09:00:00.000Z',
};

describe('Bedrock monitoring', () => {
  it('keeps players, memory and CPU unavailable while running and computes uptime', async () => {
    const now = new Date('2026-12-21T12:00:10.000Z');
    let pingCalled = false;
    const serverStore = {
      list: async () => [RECORD],
    } as unknown as ServerStore;
    const snapshots: ServerRuntimeSnapshot[] = [
      {
        serverId: RECORD.id,
        status: 'running',
        pid: 12345,
        exitCode: null,
        signal: null,
        lastError: null,
        startedAt: '2026-12-21T12:00:00.000Z',
      },
    ];
    const collector = createMonitoringCollector({
      serverStore,
      runtime: { list: async () => snapshots },
      diskPaths: [],
      now: () => now,
      pingPlayers: async () => {
        pingCalled = true;
        return { online: 0, max: 10 };
      },
      readProcessSample: async () => null,
    });
    const snapshot = await collector();
    const metrics = snapshot.servers.find((item) => item.serverId === RECORD.id);
    expect(metrics).toEqual({
      serverId: RECORD.id,
      status: 'running',
      processMemoryBytes: null,
      processCpuPercent: null,
      uptimeSeconds: 10,
      playersOnline: null,
      playersMax: null,
    });
    expect(pingCalled).toBe(false);
  });

  it('reports no uptime when stopped or crashed', async () => {
    const serverStore = {
      list: async () => [RECORD],
    } as unknown as ServerStore;
    const collector = createMonitoringCollector({
      serverStore,
      runtime: {
        list: async () => [
          {
            serverId: RECORD.id,
            status: 'crashed',
            pid: null,
            exitCode: 1,
            signal: null,
            lastError: 'crashed',
            startedAt: '2026-12-21T12:00:00.000Z',
          },
        ],
      },
      diskPaths: [],
      pingPlayers: async () => {
        throw new Error('must not ping Bedrock');
      },
    });
    const snapshot = await collector();
    expect(snapshot.servers[0]).toMatchObject({
      status: 'crashed',
      uptimeSeconds: null,
      playersOnline: null,
      playersMax: null,
    });
  });
});
