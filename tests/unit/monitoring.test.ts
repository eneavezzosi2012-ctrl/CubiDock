import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createMonitoringCollector } from '../../src/modules/system-monitoring/monitoring-collector';
import {
  attachWindowVisibility,
  createMonitoringPoller,
  type MonitoringWindowLike,
} from '../../src/modules/system-monitoring/monitoring-poller';
import {
  computeProcessCpuPercent,
  readLinuxProcessSample,
} from '../../src/modules/system-monitoring/process-metrics';
import {
  buildHandshakePacket,
  buildStatusRequestPacket,
  decodeVarInt,
  encodeVarInt,
  parseStatusJson,
  parseStatusResponse,
} from '../../src/modules/system-monitoring/server-ping';
import {
  computeCpuPercent,
  sampleCpuTimes,
} from '../../src/modules/system-monitoring/system-metrics';
import type { ServerRecordV1 } from '../../src/shared/server-registry';
import type { ServerRuntimeSnapshot } from '../../src/shared/server-runtime';
import type { MonitoringSnapshot } from '../../src/shared/monitoring';
import type { ServerStore } from '../../src/modules/server-management/server-store';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-monitor-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

function statusPacket(jsonText: string): Buffer {
  const json = Buffer.from(jsonText, 'utf8');
  const body = Buffer.concat([encodeVarInt(0), encodeVarInt(json.length), json]);
  return Buffer.concat([encodeVarInt(body.length), body]);
}

function makeRecord(id: string): ServerRecordV1 {
  return {
    id,
    name: `Server ${id}`,
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory: '/tmp/server',
    javaExecutablePath: '/usr/bin/java',
    ramMinMb: 512,
    ramMaxMb: 2048,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'world',
    port: 25565,
    motd: 'Test',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
  };
}

describe('server list ping parser', () => {
  it('encodes and decodes varints and builds protocol packets', () => {
    for (const value of [0, 1, 127, 128, 255, 300, 16_384, 2_147_483_647]) {
      const encoded = encodeVarInt(value);
      expect(decodeVarInt(encoded, 0)).toEqual({ value, next: encoded.length });
    }
    expect(decodeVarInt(Buffer.from([0x80, 0x80]), 0)).toBeNull();
    const handshake = buildHandshakePacket('127.0.0.1', 25565);
    expect(handshake.length).toBeGreaterThan(10);
    expect(buildStatusRequestPacket()).toEqual(Buffer.from([0x01, 0x00]));
  });

  it('parses valid status JSON and rejects malformed data', () => {
    expect(parseStatusJson('{"players":{"online":3,"max":20}}')).toEqual({ online: 3, max: 20 });
    expect(parseStatusJson('{"players":{"online":0,"max":20}}')).toEqual({ online: 0, max: 20 });
    for (const bad of [
      '{"players":{"online":"3","max":20}}',
      '{"players":{"online":-1,"max":20}}',
      '{"players":{"online":3.5,"max":20}}',
      '{"players":{"online":3}}',
      '{"players":{"online":3,"max":null}}',
      '{"players":[]}',
      '[]',
      'not json',
      'null',
    ]) {
      expect(parseStatusJson(bad), bad).toBeNull();
    }
  });

  it('parses status response packets strictly', () => {
    const valid = statusPacket('{"players":{"online":2,"max":20}}');
    expect(parseStatusResponse(valid)).toEqual({ state: 'ok', result: { online: 2, max: 20 } });
    expect(parseStatusResponse(valid.subarray(0, valid.length - 2))).toEqual({
      state: 'incomplete',
    });
    expect(parseStatusResponse(Buffer.concat([valid, Buffer.from([1])]))).toEqual({
      state: 'invalid',
    });
    const json = Buffer.from('{"players":{"online":2,"max":20}}', 'utf8');
    const wrongId = Buffer.concat([
      encodeVarInt(2 + json.length),
      encodeVarInt(1),
      encodeVarInt(json.length),
      json,
    ]);
    expect(parseStatusResponse(wrongId)).toEqual({ state: 'invalid' });
    const badJson = statusPacket('{"players":');
    expect(parseStatusResponse(badJson)).toEqual({ state: 'invalid' });
    const truncatedJsonLength = Buffer.concat([
      encodeVarInt(3),
      encodeVarInt(0),
      encodeVarInt(10),
      Buffer.from('{}', 'utf8'),
    ]);
    expect(parseStatusResponse(truncatedJsonLength)).toEqual({ state: 'invalid' });
    expect(parseStatusResponse(Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff, 0xff]))).toEqual({
      state: 'invalid',
    });
  });
});

describe('CPU and process metric helpers', () => {
  it('computes CPU percent only with two valid samples', () => {
    expect(computeCpuPercent(null, { idle: 50, total: 100 })).toBeNull();
    expect(computeCpuPercent({ idle: 50, total: 100 }, null)).toBeNull();
    expect(computeCpuPercent({ idle: 100, total: 200 }, { idle: 150, total: 300 })).toBe(50);
    expect(computeCpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 200 })).toBeNull();
    expect(computeCpuPercent({ idle: 100, total: 200 }, { idle: 50, total: 300 })).toBeNull();
    expect(computeCpuPercent({ idle: 100, total: 200 }, { idle: 100, total: 300 })).toBe(100);
  });

  it('computes process CPU percent from tick deltas', () => {
    const sample = (cpuTicks: number) => ({ rssBytes: 1024, cpuTicks });
    expect(
      computeProcessCpuPercent(null, { sample: sample(10), timestampMs: 1000 }),
    ).toBeNull();
    expect(
      computeProcessCpuPercent(
        { sample: sample(100), timestampMs: 1000 },
        { sample: sample(120), timestampMs: 2000 },
      ),
    ).toBe(20);
    expect(
      computeProcessCpuPercent(
        { sample: sample(100), timestampMs: 1000 },
        { sample: sample(90), timestampMs: 2000 },
      ),
    ).toBeNull();
    expect(
      computeProcessCpuPercent(
        { sample: sample(100), timestampMs: 1000 },
        { sample: sample(110), timestampMs: 1000 },
      ),
    ).toBeNull();
  });

  it('reads Linux /proc samples with a fake proc root', async () => {
    const root = await makeTempDir();
    const pidDir = path.join(root, '1234');
    await mkdir(pidDir);
    await writeFile(path.join(pidDir, 'status'), 'Name:\tjava\nVmRSS:\t  2048 kB\n', 'utf8');
    const statFields = Array.from({ length: 24 }, () => '0');
    statFields[11] = '150';
    statFields[12] = '50';
    await writeFile(
      path.join(pidDir, 'stat'),
      `1234 (java (test) server) S ${statFields.slice(1).join(' ')}\n`,
      'utf8',
    );
    expect(await readLinuxProcessSample(1234, root)).toEqual({
      rssBytes: 2048 * 1024,
      cpuTicks: 200,
    });
    expect(await readLinuxProcessSample(9999, root)).toBeNull();
    await writeFile(path.join(pidDir, 'status'), 'Name:\tjava\n', 'utf8');
    expect(await readLinuxProcessSample(1234, root)).toBeNull();
    expect(await readLinuxProcessSample(0, root)).toBeNull();
    expect(await readLinuxProcessSample(-5, root)).toBeNull();
  });

  it('reports unavailable system metrics instead of zero when data is missing', async () => {
    const dir = await makeTempDir();
    const { collectSystemMetrics } = await import('../../src/modules/system-monitoring/system-metrics');
    const first = await collectSystemMetrics({ diskPaths: ['/nonexistent/definitely/missing'], previousCpu: null });
    expect(first.metrics.cpuPercent).toBeNull();
    expect(first.metrics.diskTotalBytes).toBeNull();
    expect(first.metrics.diskUsedBytes).toBeNull();
    const second = await collectSystemMetrics({ diskPaths: [dir], previousCpu: first.cpuSample });
    expect(second.metrics.diskTotalBytes).not.toBeNull();
    expect(second.metrics.diskTotalBytes ?? 0).toBeGreaterThan(0);
    expect(second.metrics.memoryTotalBytes ?? 0).toBeGreaterThan(0);
    expect(second.metrics.memoryUsedBytes ?? -1).toBeGreaterThanOrEqual(0);
    expect(sampleCpuTimes()).not.toBeNull();
  });
});

describe('monitoring poller', () => {
  function snapshot(timestamp: string): MonitoringSnapshot {
    return {
      timestamp,
      system: {
        cpuPercent: null,
        memoryTotalBytes: null,
        memoryUsedBytes: null,
        diskTotalBytes: null,
        diskUsedBytes: null,
        systemUptimeSeconds: null,
      },
      servers: [],
    };
  }

  it('polls every 3 seconds, pauses and resumes immediately', async () => {
    const state: {
      scheduled: { callback: () => void; ms: number } | null;
      cleared: number;
      collectCalls: number;
    } = { scheduled: null, cleared: 0, collectCalls: 0 };
    const snapshots: MonitoringSnapshot[] = [];
    const poller = createMonitoringPoller({
      collect: async () => {
        state.collectCalls += 1;
        return snapshot(`t${String(state.collectCalls)}`);
      },
      onSnapshot: (value) => snapshots.push(value),
      setIntervalFn: (callback, ms) => {
        state.scheduled = { callback, ms };
        return { handle: 1 };
      },
      clearIntervalFn: () => {
        state.cleared += 1;
        state.scheduled = null;
      },
    });

    poller.start();
    await Promise.resolve();
    await Promise.resolve();
    expect(state.scheduled?.ms).toBe(3000);
    expect(state.collectCalls).toBe(1);
    expect(poller.isActive()).toBe(true);
    expect(poller.getLatest()?.timestamp).toBe('t1');

    state.scheduled?.callback();
    await Promise.resolve();
    await Promise.resolve();
    expect(state.collectCalls).toBe(2);

    poller.pause();
    expect(poller.isActive()).toBe(false);
    expect(state.scheduled).toBeNull();
    expect(state.cleared).toBe(1);
    expect(poller.getLatest()?.timestamp).toBe('t2');

    poller.resume();
    await Promise.resolve();
    await Promise.resolve();
    expect(poller.isActive()).toBe(true);
    expect(state.collectCalls).toBe(3);
    expect(state.scheduled?.ms).toBe(3000);

    poller.stop();
    expect(poller.isActive()).toBe(false);
    expect(state.scheduled).toBeNull();
  });

  it('pauses on hide, minimize and closed; resumes on show and restore; ignores blur', async () => {
    const events = new Map<string, () => void>();
    const window: MonitoringWindowLike = {
      on(event, listener) {
        events.set(event, listener);
        return window;
      },
    };
    const calls: string[] = [];
    attachWindowVisibility(window, {
      pause: () => calls.push('pause'),
      resume: () => calls.push('resume'),
    });
    expect([...events.keys()].sort()).toEqual(['closed', 'hide', 'minimize', 'restore', 'show']);
    expect(events.has('blur')).toBe(false);
    events.get('hide')?.();
    events.get('minimize')?.();
    events.get('closed')?.();
    events.get('show')?.();
    events.get('restore')?.();
    expect(calls).toEqual(['pause', 'pause', 'pause', 'resume', 'resume']);
  });

  it('deduplicates overlapping collections', async () => {
    const state: {
      resolve: ((value: MonitoringSnapshot) => void) | null;
      calls: number;
    } = { resolve: null, calls: 0 };
    const poller = createMonitoringPoller({
      collect: () => {
        state.calls += 1;
        return new Promise<MonitoringSnapshot>((resolve) => {
          state.resolve = resolve;
        });
      },
      onSnapshot: () => undefined,
      setIntervalFn: () => 1,
      clearIntervalFn: () => undefined,
    });
    const first = poller.collectNow();
    const second = poller.collectNow();
    expect(state.calls).toBe(1);
    state.resolve?.(snapshot('t1'));
    expect(await first).toEqual(snapshot('t1'));
    expect(await second).toEqual(snapshot('t1'));
    poller.stop();
  });
});

describe('monitoring collector', () => {
  it('reports unavailable for stopped servers and real values for running servers', async () => {
    const dir = await makeTempDir();
    const stopped = makeRecord('11111111-1111-4111-8111-111111111111');
    const running = makeRecord('22222222-2222-4222-8222-222222222222');
    const starting = makeRecord('33333333-3333-4333-8333-333333333333');
    const serverStore = {
      list: async () => [stopped, running, starting],
    } as unknown as ServerStore;
    const nowMs = Date.parse('2026-12-20T12:00:00.000Z');
    const runtimeSnapshots: ServerRuntimeSnapshot[] = [
      {
        serverId: stopped.id,
        status: 'stopped',
        pid: null,
        exitCode: null,
        signal: null,
        lastError: null,
        startedAt: null,
      },
      {
        serverId: running.id,
        status: 'running',
        pid: 4321,
        exitCode: null,
        signal: null,
        lastError: null,
        startedAt: '2026-12-20T11:59:50.000Z',
      },
      {
        serverId: starting.id,
        status: 'starting',
        pid: 9999,
        exitCode: null,
        signal: null,
        lastError: null,
        startedAt: null,
      },
    ];
    let ticks = 100;
    const pingCalls: number[] = [];
    const collector = createMonitoringCollector({
      serverStore,
      runtime: { list: async () => runtimeSnapshots },
      diskPaths: [dir],
      now: () => new Date(nowMs),
      readProcessSample: async (pid) => (pid === 4321 ? { rssBytes: 4096, cpuTicks: ticks } : null),
      pingPlayers: async (port) => {
        pingCalls.push(port);
        return { online: 3, max: 20 };
      },
    });

    const first = await collector();
    expect(pingCalls).toEqual([25565]);
    const byId = new Map(first.servers.map((item) => [item.serverId, item]));
    expect(byId.get(stopped.id)).toEqual({
      serverId: stopped.id,
      status: 'stopped',
      processMemoryBytes: null,
      processCpuPercent: null,
      uptimeSeconds: null,
      playersOnline: null,
      playersMax: null,
    });
    expect(byId.get(starting.id)).toMatchObject({
      status: 'starting',
      processMemoryBytes: null,
      uptimeSeconds: null,
      playersOnline: null,
      playersMax: null,
    });
    expect(byId.get(running.id)).toEqual({
      serverId: running.id,
      status: 'running',
      processMemoryBytes: 4096,
      processCpuPercent: null,
      uptimeSeconds: 10,
      playersOnline: 3,
      playersMax: 20,
    });
    expect(first.system.memoryTotalBytes).not.toBeNull();

    ticks = 130;
    const secondCollector = createMonitoringCollector({
      serverStore,
      runtime: { list: async () => runtimeSnapshots },
      diskPaths: [dir],
      now: () => new Date(nowMs + 3000),
      readProcessSample: async (pid) => (pid === 4321 ? { rssBytes: 4096, cpuTicks: ticks } : null),
      pingPlayers: async () => null,
    });
    const second = await secondCollector();
    expect(second.servers.find((item) => item.serverId === running.id)).toMatchObject({
      playersOnline: null,
      playersMax: null,
      processCpuPercent: null,
    });
    expect(second.servers.find((item) => item.serverId === running.id)?.uptimeSeconds).toBe(13);

    // A second sample for the same pid yields a real CPU percentage.
    let dynamicTicks = 100;
    let currentMs = nowMs;
    const dynamicCollector = createMonitoringCollector({
      serverStore: { list: async () => [running] } as unknown as ServerStore,
      runtime: { list: async () => runtimeSnapshots },
      diskPaths: [dir],
      now: () => new Date(currentMs),
      readProcessSample: async () => ({ rssBytes: 1024, cpuTicks: dynamicTicks }),
      pingPlayers: async () => null,
    });
    const sampleOne = await dynamicCollector();
    expect(sampleOne.servers[0]?.processCpuPercent).toBeNull();
    dynamicTicks = 130;
    currentMs = nowMs + 1000;
    const sampleTwo = await dynamicCollector();
    expect(sampleTwo.servers[0]?.processCpuPercent).toBe(30);
  });

  it('resolves disk paths on every poll', async () => {
    const dir = await makeTempDir();
    let currentPaths = ['/nonexistent/cubidock-disk-path'];
    const collector = createMonitoringCollector({
      serverStore: { list: async () => [] } as unknown as ServerStore,
      runtime: { list: async () => [] },
      diskPaths: async () => currentPaths,
      pingPlayers: async () => null,
    });
    const first = await collector();
    expect(first.system.diskTotalBytes).toBeNull();
    expect(first.system.diskUsedBytes).toBeNull();
    currentPaths = [dir];
    const second = await collector();
    expect(second.system.diskTotalBytes ?? 0).toBeGreaterThan(0);
    expect(second.system.diskUsedBytes ?? -1).toBeGreaterThanOrEqual(0);
  });
});
