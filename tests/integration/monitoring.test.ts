import { createServer, type Server, type Socket } from 'node:net';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createServerStore } from '../../src/modules/server-management/server-store';
import { createMonitoringCollector } from '../../src/modules/system-monitoring/monitoring-collector';
import { computeProcessCpuPercent, readLinuxProcessSample } from '../../src/modules/system-monitoring/process-metrics';
import {
  encodeVarInt,
  parseStatusResponse,
  pingServerPlayers,
} from '../../src/modules/system-monitoring/server-ping';
import { collectSystemMetrics, sampleCpuTimes } from '../../src/modules/system-monitoring/system-metrics';
import type { ServerRuntimeSnapshot } from '../../src/shared/server-runtime';
import type { ServerRecordV1 } from '../../src/shared/server-registry';

const tempDirs: string[] = [];
const openServers: Server[] = [];
const openSockets: Socket[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-monitor-int-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  for (const socket of openSockets.splice(0)) {
    socket.destroy();
  }
  for (const server of openServers.splice(0)) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

function statusResponsePacket(jsonText: string): Buffer {
  const json = Buffer.from(jsonText, 'utf8');
  const body = Buffer.concat([encodeVarInt(0), encodeVarInt(json.length), json]);
  return Buffer.concat([encodeVarInt(body.length), body]);
}

async function startFakeServer(
  handler: (socket: Socket) => void,
): Promise<number> {
  const server = createServer((socket) => {
    openSockets.push(socket);
    handler(socket);
  });
  openServers.push(server);
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('No port'));
        return;
      }
      resolve(address.port);
    });
  });
}

async function getClosedPort(): Promise<number> {
  const server = createServer();
  openServers.push(server);
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address === null || typeof address === 'string') {
        reject(new Error('No port'));
        return;
      }
      const port = address.port;
      server.close(() => {
        openServers.splice(openServers.indexOf(server), 1);
        resolve(port);
      });
    });
  });
}

describe('server list ping integration', () => {
  it('returns online and max for a valid response, including a real zero', async () => {
    const port = await startFakeServer((socket) => {
      socket.once('data', () => {
        socket.write(statusResponsePacket('{"version":{"name":"test"},"players":{"online":3,"max":20}}'));
      });
    });
    expect(await pingServerPlayers({ port, timeoutMs: 1000 })).toEqual({ online: 3, max: 20 });

    const zeroPort = await startFakeServer((socket) => {
      socket.once('data', () => {
        socket.write(statusResponsePacket('{"players":{"online":0,"max":20}}'));
      });
    });
    expect(await pingServerPlayers({ port: zeroPort, timeoutMs: 1000 })).toEqual({
      online: 0,
      max: 20,
    });
  });

  it('returns null for malformed, silent, and unreachable servers', async () => {
    const malformedPort = await startFakeServer((socket) => {
      socket.once('data', () => {
        socket.write(statusResponsePacket('{"players":{"online":"3","max":20}}'));
      });
    });
    expect(await pingServerPlayers({ port: malformedPort, timeoutMs: 1000 })).toBeNull();

    const garbagePort = await startFakeServer((socket) => {
      socket.once('data', () => {
        socket.write(Buffer.from('HTTP/1.1 200 OK\r\n\r\n'));
      });
    });
    expect(await pingServerPlayers({ port: garbagePort, timeoutMs: 1000 })).toBeNull();

    const silentPort = await startFakeServer(() => undefined);
    const started = Date.now();
    expect(await pingServerPlayers({ port: silentPort, timeoutMs: 150 })).toBeNull();
    expect(Date.now() - started).toBeLessThan(2000);

    const closedPort = await getClosedPort();
    expect(await pingServerPlayers({ port: closedPort, timeoutMs: 500 })).toBeNull();
    expect(await pingServerPlayers({ port: 0, timeoutMs: 100 })).toBeNull();
    expect(parseStatusResponse(Buffer.from([0x02, 0x00, 0x00]))).toEqual({ state: 'invalid' });
  });
});

describe('system and process metrics integration', () => {
  it('collects real system metrics on this host', async () => {
    const dir = await makeTempDir();
    const first = await collectSystemMetrics({
      diskPaths: ['/definitely/missing/cubidock', dir],
      previousCpu: null,
    });
    expect(first.cpuSample).not.toBeNull();
    expect(first.metrics.cpuPercent).toBeNull();
    expect(first.metrics.memoryTotalBytes ?? 0).toBeGreaterThan(0);
    expect(first.metrics.memoryUsedBytes ?? 0).toBeGreaterThan(0);
    expect(first.metrics.diskTotalBytes ?? 0).toBeGreaterThan(0);
    expect(first.metrics.diskUsedBytes ?? -1).toBeGreaterThanOrEqual(0);
    expect(first.metrics.systemUptimeSeconds ?? -1).toBeGreaterThanOrEqual(0);

    await new Promise((resolve) => setTimeout(resolve, 60));
    const second = await collectSystemMetrics({
      diskPaths: [dir],
      previousCpu: first.cpuSample,
    });
    if (second.metrics.cpuPercent !== null) {
      expect(second.metrics.cpuPercent).toBeGreaterThanOrEqual(0);
      expect(second.metrics.cpuPercent).toBeLessThanOrEqual(100);
    }
  });

  it('reads real Linux /proc metrics for this test process', async () => {
    if (process.platform !== 'linux') {
      return;
    }
    const sample = await readLinuxProcessSample(process.pid);
    expect(sample).not.toBeNull();
    expect(sample?.rssBytes ?? 0).toBeGreaterThan(0);
    expect(sample?.cpuTicks ?? -1).toBeGreaterThanOrEqual(0);
    const cpu = computeProcessCpuPercent(
      { sample: sample as NonNullable<typeof sample>, timestampMs: 0 },
      { sample: sample as NonNullable<typeof sample>, timestampMs: 1000 },
    );
    expect(cpu).toBe(0);
  });

  it('collects monitoring snapshot for a running server with real process metrics and ping', async () => {
    if (process.platform !== 'linux') {
      return;
    }
    const dir = await makeTempDir();
    const pingPort = await startFakeServer((socket) => {
      socket.once('data', () => {
        socket.write(statusResponsePacket('{"players":{"online":2,"max":20}}'));
      });
    });
    const serverStore = createServerStore({ directory: dir, platform: 'posix' });
    const record: ServerRecordV1 = {
      id: '123e4567-e89b-12d3-a456-426614174000',
      name: 'Monitored Server',
      edition: 'java',
      versionId: '26.4.1',
      versionType: 'release',
      directory: await makeTempDir(),
      javaExecutablePath: '/usr/bin/java',
      ramMinMb: 512,
      ramMaxMb: 2048,
      maxPlayers: 20,
      gameMode: 'survival',
      difficulty: 'easy',
      worldName: 'world',
      port: pingPort,
      motd: 'Test',
      onlineMode: true,
      pvp: true,
      viewDistance: 10,
      whiteList: false,
      createdAt: '2026-12-18T10:00:00.000Z',
    };
    await mkdir(record.directory, { recursive: true });
    expect((await serverStore.add(record)).ok).toBe(true);
    const startedAt = new Date(Date.now() - 5000).toISOString();
    const runtimeSnapshots: ServerRuntimeSnapshot[] = [
      {
        serverId: record.id,
        status: 'running',
        pid: process.pid,
        exitCode: null,
        signal: null,
        lastError: null,
        startedAt,
      },
    ];
    const collector = createMonitoringCollector({
      serverStore,
      runtime: { list: async () => runtimeSnapshots },
      diskPaths: [dir],
    });
    const snapshot = await collector();
    const serverMetrics = snapshot.servers.find((item) => item.serverId === record.id);
    expect(serverMetrics?.status).toBe('running');
    expect(serverMetrics?.processMemoryBytes ?? 0).toBeGreaterThan(0);
    expect(serverMetrics?.uptimeSeconds ?? -1).toBeGreaterThanOrEqual(4);
    expect(serverMetrics?.playersOnline).toBe(2);
    expect(serverMetrics?.playersMax).toBe(20);
    expect(snapshot.system.memoryTotalBytes ?? 0).toBeGreaterThan(0);
    expect(snapshot.system.diskTotalBytes ?? 0).toBeGreaterThan(0);
  });
});
