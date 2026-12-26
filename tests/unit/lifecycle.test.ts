import { EventEmitter } from 'node:events';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createServerProcess,
  createServerRuntime,
  killWindowsProcessTree,
  type ServerProcessOptions,
} from '../../src/modules/server-management/lifecycle';
import { createServerStore } from '../../src/modules/server-management/server-store';
import type { BedrockServerRecord, ServerRecordV1 } from '../../src/shared/server-registry';
import type { PathPlatform } from '../../src/shared/settings';

class FakeStdin extends EventEmitter {
  writable = true;
  written: string[] = [];
  write(data: string): boolean {
    this.written.push(data);
    return true;
  }
  end(): void {
    this.writable = false;
  }
}

class FakeChild extends EventEmitter {
  pid: number | undefined;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  stdin = new FakeStdin();
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  killed = false;
  constructor(pid: number) {
    super();
    this.pid = pid;
  }
  kill(): boolean {
    this.killed = true;
    return true;
  }
  emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }
}

const PLATFORM: PathPlatform = process.platform === 'win32' ? 'win32' : 'posix';
const TEST_JAVA_PATH =
  PLATFORM === 'win32'
    ? 'C:\\Program Files\\Eclipse Adoptium\\jdk-25\\bin\\java.exe'
    : '/usr/lib/jvm/java-25-openjdk-amd64/bin/java';
const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-lifecycle-'));
  tempDirs.push(dir);
  return dir;
}

function makeBedrockRecord(directory: string): BedrockServerRecord {
  return {
    id: '223e4567-e89b-12d3-a456-426614174000',
    name: 'Bedrock Server',
    edition: 'bedrock',
    versionId: '1.26.71.1',
    versionType: 'release',
    directory,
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
    licenseAcceptedAt: '2026-12-26T10:00:00.000Z',
    createdAt: '2026-12-26T10:00:00.000Z',
  };
}

function makeRecord(directory: string, overrides: Partial<ServerRecordV1> = {}): ServerRecordV1 {
  return {
    id: '123e4567-e89b-12d3-a456-426614174000',
    name: 'My Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory,
    javaExecutablePath: TEST_JAVA_PATH,
    ramMinMb: 512,
    ramMaxMb: 2048,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'world',
    port: 25565,
    motd: 'A Minecraft Server',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}

interface FakeSpawnHarness {
  spawnFn: NonNullable<ServerProcessOptions['spawnFn']>;
  children: FakeChild[];
  calls: Array<{ command: string; args: readonly string[]; options: unknown }>;
  nextPid: number;
}

function makeFakeSpawn(): FakeSpawnHarness {
  const harness: FakeSpawnHarness = {
    children: [],
    calls: [],
    nextPid: 1000,
    spawnFn: ((command: string, args: readonly string[], options: unknown) => {
      harness.calls.push({ command, args, options });
      const child = new FakeChild(harness.nextPid);
      harness.nextPid += 1;
      harness.children.push(child);
      return child as unknown as ReturnType<typeof import('node:child_process').spawn>;
    }) as unknown as NonNullable<ServerProcessOptions['spawnFn']>,
  };
  return harness;
}

function emitSpawn(child: FakeChild): void {
  queueMicrotask(() => child.emit('spawn'));
}

async function waitForChild(harness: FakeSpawnHarness, index = 0): Promise<FakeChild> {
  const deadline = Date.now() + 2_000;
  while (harness.children.length <= index && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  const child = harness.children[index];
  if (child === undefined) {
    throw new Error('no child');
  }
  return child;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('createServerProcess', () => {
  it('starts with safe argument arrays and reports running only after spawn', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const harness = makeFakeSpawn();
    const statuses: string[] = [];
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      onStatusChange: (snapshot) => statuses.push(snapshot.status),
    });

    const pending = processHandle.start();
    const child = await waitForChild(harness);
    expect(processHandle.getSnapshot().status).toBe('starting');
    emitSpawn(child);
    const result = await pending;
    expect(result.ok).toBe(true);
    expect(processHandle.getSnapshot()).toMatchObject({
      status: 'running',
      pid: 1000,
      lastError: null,
    });
    expect(statuses).toEqual(['starting', 'running']);
    expect(harness.calls[0]).toMatchObject({
      command: TEST_JAVA_PATH,
      args: ['-Xms512M', '-Xmx2048M', '-jar', 'server.jar', 'nogui'],
      options: {
        cwd: dir,
        shell: false,
        detached: PLATFORM !== 'win32',
        windowsHide: true,
      },
    });

    const again = await processHandle.start();
    expect(again).toEqual({ ok: false, error: { code: 'already_running' } });
  });

  it('reports missing server.jar and spawn errors as startup errors', async () => {
    const dir = await makeTempDir();
    const harness = makeFakeSpawn();
    const missing = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
    });
    expect(await missing.start()).toEqual({ ok: false, error: { code: 'missing_jar' } });
    expect(harness.calls).toHaveLength(0);

    // A symlinked server.jar is refused instead of executed.
    const linkDir = await makeTempDir();
    const outsideDir = await makeTempDir();
    const outsideJar = path.join(outsideDir, 'outside.jar');
    await writeFile(outsideJar, 'jar', 'utf8');
    await symlink(outsideJar, path.join(linkDir, 'server.jar'));
    const symlinked = createServerProcess(makeRecord(linkDir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
    });
    expect(await symlinked.start()).toEqual({ ok: false, error: { code: 'missing_jar' } });
    expect(harness.calls).toHaveLength(0);

    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const failing = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
    });
    const pending = failing.start();
    const child = await waitForChild(harness);
    child.emit('error', new Error('spawn ENOENT'));
    const result = await pending;
    expect(result).toMatchObject({ ok: false, error: { code: 'spawn_failed' } });
    expect(failing.getSnapshot().status).toBe('stopped');
    expect(failing.getSnapshot().lastError).toContain('spawn ENOENT');
  });

  it('stops gracefully by writing stop to stdin and waiting for exit', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const harness = makeFakeSpawn();
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      stopTimeoutMs: 500,
    });
    const pendingStart = processHandle.start();
    const child = await waitForChild(harness);
    emitSpawn(child);
    await pendingStart;

    const pendingStop = processHandle.stop();
    expect(processHandle.getSnapshot().status).toBe('stopping');
    expect(child.stdin.written).toEqual(['stop\n']);
    child.emitExit(0);
    const result = await pendingStop;
    expect(result).toMatchObject({ ok: true, snapshot: { status: 'stopped', exitCode: 0 } });
    expect(processHandle.getSnapshot().status).toBe('stopped');
    expect(await processHandle.stop()).toEqual({ ok: false, error: { code: 'not_running' } });
  });

  it('treats console stop and /stop with a clean exit as an intentional stop', async () => {
    for (const command of ['stop', ' /STOP ']) {
      const dir = await makeTempDir();
      await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
      const harness = makeFakeSpawn();
      const processHandle = createServerProcess(makeRecord(dir), {
        platform: PLATFORM,
        spawnFn: harness.spawnFn,
      });
      const pendingStart = processHandle.start();
      const child = await waitForChild(harness);
      emitSpawn(child);
      await pendingStart;

      expect(processHandle.sendCommand(command)).toEqual({ ok: true });
      expect(child.stdin.written).toEqual([`${command.trim()}\n`]);
      child.emitExit(0);
      expect(processHandle.getSnapshot()).toMatchObject({
        status: 'stopped',
        exitCode: 0,
        signal: null,
        lastError: null,
      });
    }
  });

  it('keeps crashes for non-zero exits, signals and other console commands', async () => {
    const cases: Array<{ command: string | null; code: number | null; signal: NodeJS.Signals | null }> = [
      { command: 'stop', code: 1, signal: null },
      { command: '/stop', code: null, signal: 'SIGTERM' },
      { command: 'list', code: 0, signal: null },
      { command: null, code: 0, signal: null },
    ];
    for (const testCase of cases) {
      const dir = await makeTempDir();
      await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
      const harness = makeFakeSpawn();
      const processHandle = createServerProcess(makeRecord(dir), {
        platform: PLATFORM,
        spawnFn: harness.spawnFn,
      });
      const pendingStart = processHandle.start();
      const child = await waitForChild(harness);
      emitSpawn(child);
      await pendingStart;
      if (testCase.command !== null) {
        expect(processHandle.sendCommand(testCase.command)).toEqual({ ok: true });
      }
      child.emitExit(testCase.code, testCase.signal);
      expect(processHandle.getSnapshot().status, JSON.stringify(testCase)).toBe('crashed');
      expect(processHandle.getSnapshot().lastError).toContain('exited unexpectedly');
    }
  });

  it('treats a Bedrock console stop with a clean exit as an intentional stop', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'bedrock_server.exe'), 'exe', 'utf8');
    const harness = makeFakeSpawn();
    const processHandle = createServerProcess(makeBedrockRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
    });
    const pendingStart = processHandle.start();
    const child = await waitForChild(harness);
    emitSpawn(child);
    await pendingStart;

    expect(processHandle.sendCommand('/stop')).toEqual({ ok: true });
    child.emitExit(0);
    expect(processHandle.getSnapshot()).toMatchObject({
      status: 'stopped',
      exitCode: 0,
      signal: null,
      lastError: null,
    });
  });

  it('terminates the process tree after the stop timeout', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const harness = makeFakeSpawn();
    const terminated: number[] = [];
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      stopTimeoutMs: 20,
      terminateGraceMs: 20,
      terminateTree: async (pid) => {
        terminated.push(pid);
        const child = harness.children[0];
        child?.emitExit(null, 'SIGTERM');
      },
    });
    const pendingStart = processHandle.start();
    const child = await waitForChild(harness);
    emitSpawn(child);
    await pendingStart;

    const result = await processHandle.stop();
    expect(terminated).toEqual([1000]);
    expect(result).toMatchObject({ ok: true, snapshot: { status: 'stopped' } });
  });

  it('detects crashes and unexpected exits', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const harness = makeFakeSpawn();
    const statuses: string[] = [];
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      onStatusChange: (snapshot) => statuses.push(snapshot.status),
    });
    const pendingStart = processHandle.start();
    const child = await waitForChild(harness);
    emitSpawn(child);
    await pendingStart;

    child.emitExit(3);
    expect(processHandle.getSnapshot()).toMatchObject({
      status: 'crashed',
      exitCode: 3,
      pid: null,
    });
    expect(statuses).toEqual(['starting', 'running', 'crashed']);
    expect(processHandle.getSnapshot().lastError).toContain('exited unexpectedly');
  });

  it('restarts by stopping then starting a new process', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const harness = makeFakeSpawn();
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      stopTimeoutMs: 500,
    });
    const firstStart = processHandle.start();
    const firstChild = await waitForChild(harness);
    emitSpawn(firstChild);
    await firstStart;

    const pendingRestart = processHandle.restart();
    expect(firstChild.stdin.written).toEqual(['stop\n']);
    firstChild.emitExit(0);
    const secondChild = await waitForChild(harness, 1);
    emitSpawn(secondChild);
    const result = await pendingRestart;
    expect(result).toMatchObject({ ok: true, snapshot: { status: 'running', pid: 1001 } });
  });

  it('collects output lines and keeps a bounded tail', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const harness = makeFakeSpawn();
    const lines: string[] = [];
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      onOutput: (line) => lines.push(line),
    });
    const pendingStart = processHandle.start();
    const child = await waitForChild(harness);
    emitSpawn(child);
    await pendingStart;
    child.stdout.emit('data', Buffer.from('line one\nline two\npartial'));
    child.stderr.emit('data', Buffer.from(' rest\n'));
    expect(lines).toEqual(['line one', 'line two', 'partial rest']);
    expect(processHandle.getOutputTail()).toEqual(['line one', 'line two', 'partial rest']);

    const longLine = 'x'.repeat(20_000);
    child.stdout.emit('data', Buffer.from(`${longLine}\n`));
    expect(lines.at(-1)?.endsWith(' [truncated]')).toBe(true);
    expect(lines.at(-1)?.length).toBeLessThan(longLine.length);

    // Output without a newline is bounded too and keeps the [truncated] marker.
    child.stdout.emit('data', Buffer.from('y'.repeat(20_000)));
    expect(lines.at(-1)?.endsWith(' [truncated]')).toBe(true);
    expect(lines.at(-1)?.length).toBeLessThanOrEqual(16_384 + ' [truncated]'.length);
  });

  it('keeps multi-byte UTF-8 characters split across chunks and marks newline-less overflow', async () => {
    const dir = await makeTempDir();
    await writeFile(path.join(dir, 'server.jar'), 'jar', 'utf8');
    const harness = makeFakeSpawn();
    const lines: string[] = [];
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      onOutput: (line) => lines.push(line),
    });
    const pendingStart = processHandle.start();
    const child = await waitForChild(harness);
    emitSpawn(child);
    await pendingStart;

    // 'h' + first byte of 'é' in one chunk; the rest of 'é' and the line in the next.
    const bytes = Buffer.from('héllo 🙂 world\n', 'utf8');
    child.stdout.emit('data', bytes.subarray(0, 2));
    child.stdout.emit('data', bytes.subarray(2));
    expect(lines).toEqual(['héllo 🙂 world']);
    expect(lines[0]).not.toContain('\uFFFD');

    // A second character split across chunks in stderr also stays intact.
    const stderrBytes = Buffer.from('ok ✓ done\n', 'utf8');
    const checkIndex = stderrBytes.indexOf(Buffer.from('✓', 'utf8'));
    child.stderr.emit('data', stderrBytes.subarray(0, checkIndex + 1));
    child.stderr.emit('data', stderrBytes.subarray(checkIndex + 1));
    expect(lines.at(-1)).toBe('ok ✓ done');

    child.stdout.emit('data', Buffer.from('z'.repeat(20_000)));
    expect(lines.at(-1)?.endsWith(' [truncated]')).toBe(true);
    expect(lines.at(-1)?.length).toBeLessThanOrEqual(16_384 + ' [truncated]'.length);
  });

  it('kills a Windows process tree with taskkill and an argument array', async () => {
    const harness = makeFakeSpawn();
    const pending = killWindowsProcessTree(4321, harness.spawnFn);
    const killer = await waitForChild(harness);
    expect(harness.calls[0]).toMatchObject({
      command: 'taskkill',
      args: ['/PID', '4321', '/T', '/F'],
      options: { shell: false, windowsHide: true },
    });
    queueMicrotask(() => killer.emit('exit', 0, null));
    await pending;
  });
});

describe('createServerRuntime', () => {
  it('lists stored servers as stopped, starts/stops them and shuts down all on quit', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'server');
    await mkdir(serverDir, { recursive: true });
    await writeFile(path.join(serverDir, 'server.jar'), 'jar', 'utf8');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: PLATFORM });
    const record = makeRecord(serverDir);
    await store.add(record);
    const harness = makeFakeSpawn();
    const runtime = createServerRuntime({
      serverStore: store,
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      stopTimeoutMs: 500,
    });

    const initial = await runtime.list();
    expect(initial).toEqual([
      {
        serverId: record.id,
        status: 'stopped',
        pid: null,
        exitCode: null,
        signal: null,
        lastError: null,
        startedAt: null,
      },
    ]);

    const startPending = runtime.start(record.id);
    const child = await waitForChild(harness);
    emitSpawn(child);
    const started = await startPending;
    expect(started).toMatchObject({ ok: true, snapshot: { status: 'running' } });
    expect((await runtime.list())[0]?.status).toBe('running');

    const shutdown = runtime.shutdownAll();
    expect(child.stdin.written).toEqual(['stop\n']);
    child.emitExit(0);
    await shutdown;
    expect((await runtime.list())[0]?.status).toBe('stopped');

    expect(await runtime.start('missing-id')).toEqual({ ok: false, error: { code: 'not_found' } });
    runtime.dispose();
  });

  it('holds a per-server backup lock that blocks start, commands, delete and second backups', async () => {
    const root = await makeTempDir();
    const serverDir = path.join(root, 'server');
    await mkdir(serverDir, { recursive: true });
    await writeFile(path.join(serverDir, 'server.jar'), 'jar', 'utf8');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: PLATFORM });
    const record = makeRecord(serverDir);
    await store.add(record);
    const harness = makeFakeSpawn();
    const runtime = createServerRuntime({
      serverStore: store,
      platform: PLATFORM,
      spawnFn: harness.spawnFn,
      stopTimeoutMs: 500,
    });

    expect(runtime.isServerBusy(record.id)).toBe(false);
    expect(runtime.beginServerBackup(record.id)).toEqual({ ok: true });
    expect(runtime.isServerBusy(record.id)).toBe(true);
    expect(runtime.beginServerBackup(record.id)).toEqual({ ok: false, error: { code: 'busy' } });
    expect(await runtime.start(record.id)).toEqual({ ok: false, error: { code: 'busy' } });
    expect(await runtime.stop(record.id)).toEqual({ ok: false, error: { code: 'busy' } });
    expect(await runtime.restart(record.id)).toEqual({ ok: false, error: { code: 'busy' } });
    expect(await runtime.sendCommand(record.id, 'list')).toEqual({
      ok: false,
      error: { code: 'busy' },
    });
    expect(await runtime.beginServerDelete(record.id)).toEqual({
      ok: false,
      error: { code: 'busy' },
    });
    expect(harness.children).toHaveLength(0);

    runtime.endServerBackup(record.id);
    expect(runtime.isServerBusy(record.id)).toBe(false);
    expect(runtime.beginServerBackup(record.id)).toEqual({ ok: true });
    runtime.endServerBackup(record.id);

    const startPending = runtime.start(record.id);
    const child = await waitForChild(harness);
    emitSpawn(child);
    expect(await startPending).toMatchObject({ ok: true, snapshot: { status: 'running' } });
    expect(runtime.beginServerBackup(record.id)).toEqual({
      ok: false,
      error: { code: 'server_active' },
    });
    const stopPending = runtime.stop(record.id);
    child.emitExit(0);
    await stopPending;
    expect(runtime.beginServerBackup(record.id)).toEqual({ ok: true });
    runtime.endServerBackup(record.id);
    expect(await runtime.beginServerDelete(record.id)).toEqual({ ok: true });
    runtime.endServerDelete(record.id);
    runtime.dispose();
  });
});
