import { spawn, type ChildProcess } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { validateConsoleCommand } from '../../shared/server-console';
import type { ServerRecord } from '../../shared/server-registry';
import { bedrockStopCommand, prepareBedrockLaunch } from '../bedrock-runtime/lifecycle';
import type {
  LifecycleResult,
  SendCommandResult,
  ServerRuntimeSnapshot,
  ServerStatus,
} from '../../shared/server-runtime';
import type { PathPlatform } from '../../shared/settings';
import type { ServerStore } from './server-store';

export type {
  LifecycleErrorCode,
  LifecycleResult,
  ServerRuntimeSnapshot,
  ServerStatus,
} from '../../shared/server-runtime';

export const DEFAULT_STOP_TIMEOUT_MS = 30_000;
export const DEFAULT_TERMINATE_GRACE_MS = 2_000;
const MAX_OUTPUT_TAIL_LINES = 100;
const MAX_OUTPUT_LINE_CHARS = 16_384;

export type SpawnFn = typeof spawn;
export type TerminateTreeFn = (pid: number, platform: PathPlatform) => Promise<void>;

export interface ServerProcessOptions {
  stopTimeoutMs?: number;
  terminateGraceMs?: number;
  platform?: PathPlatform;
  spawnFn?: SpawnFn;
  terminateTree?: TerminateTreeFn;
  onStatusChange?: (snapshot: ServerRuntimeSnapshot) => void;
  onOutput?: (line: string, stream: 'stdout' | 'stderr') => void;
  now?: () => Date;
}

export interface ServerProcess {
  readonly serverId: string;
  getSnapshot(): ServerRuntimeSnapshot;
  getOutputTail(): string[];
  start(): Promise<LifecycleResult>;
  stop(): Promise<LifecycleResult>;
  restart(): Promise<LifecycleResult>;
  sendCommand(command: string): SendCommandResult;
  waitUntilStopped(): Promise<void>;
  dispose(): void;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isProcessGroupAlive(pid: number): boolean {
  try {
    process.kill(-pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function killWindowsProcessTree(pid: number, spawnFn: SpawnFn = spawn): Promise<void> {
  // Windows tree termination via taskkill with an argument array. NOT VERIFIED on this Linux host.
  return new Promise<void>((resolve) => {
    const killer = spawnFn('taskkill', ['/PID', String(pid), '/T', '/F'], {
      shell: false,
      windowsHide: true,
      stdio: 'ignore',
    });
    const timer = setTimeout(() => {
      killer.kill();
      resolve();
    }, 5_000);
    killer.on('error', () => {
      clearTimeout(timer);
      resolve();
    });
    killer.on('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export async function terminateProcessTree(
  pid: number,
  platform: PathPlatform,
  graceMs = DEFAULT_TERMINATE_GRACE_MS,
): Promise<void> {
  if (platform === 'win32') {
    await killWindowsProcessTree(pid);
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      return;
    }
  }
  const deadline = Date.now() + graceMs;
  while (Date.now() < deadline) {
    if (!isProcessGroupAlive(pid) && !isProcessAlive(pid)) {
      return;
    }
    await delay(25);
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone.
    }
  }
}

export function createServerProcess(
  record: ServerRecord,
  options: ServerProcessOptions = {},
): ServerProcess {
  const stopTimeoutMs = options.stopTimeoutMs ?? DEFAULT_STOP_TIMEOUT_MS;
  const terminateGraceMs = options.terminateGraceMs ?? DEFAULT_TERMINATE_GRACE_MS;
  const platform: PathPlatform =
    options.platform ?? (process.platform === 'win32' ? 'win32' : 'posix');
  const spawnFn = options.spawnFn ?? spawn;
  const terminateTree =
    options.terminateTree ??
    ((pid: number, targetPlatform: PathPlatform) =>
      terminateProcessTree(pid, targetPlatform, terminateGraceMs));
  const getNow = options.now ?? ((): Date => new Date());

  let status: ServerStatus = 'stopped';
  let child: ChildProcess | null = null;
  let pid: number | null = null;
  let exitCode: number | null = null;
  let exitSignal: string | null = null;
  let lastError: string | null = null;
  let startedAt: string | null = null;
  let stopRequested = false;
  let consoleStopRequested = false;
  let stopForced = false;
  let outputTail: string[] = [];
  let lineBuffer = '';
  let stdoutDecoder = new StringDecoder('utf8');
  let stderrDecoder = new StringDecoder('utf8');
  let stdoutFlushed = false;
  let stderrFlushed = false;
  let pendingStop: { resolve: () => void; timer: NodeJS.Timeout } | null = null;
  const stoppedWaiters: Array<() => void> = [];

  function currentStatus(): ServerStatus {
    return status;
  }

  function snapshot(): ServerRuntimeSnapshot {
    return {
      serverId: record.id,
      status,
      pid,
      exitCode,
      signal: exitSignal,
      lastError,
      startedAt,
    };
  }

  function notifyStatus(): void {
    options.onStatusChange?.(snapshot());
  }

  function setStatus(next: ServerStatus): void {
    if (status === next) {
      return;
    }
    status = next;
    notifyStatus();
  }

  function resolveStoppedWaiters(): void {
    while (stoppedWaiters.length > 0) {
      const waiter = stoppedWaiters.shift();
      waiter?.();
    }
  }

  function emitOutputLine(line: string, stream: 'stdout' | 'stderr'): void {
    if (line.length === 0) {
      return;
    }
    const bounded =
      line.length > MAX_OUTPUT_LINE_CHARS
        ? `${line.slice(0, MAX_OUTPUT_LINE_CHARS)} [truncated]`
        : line;
    outputTail.push(bounded);
    if (outputTail.length > MAX_OUTPUT_TAIL_LINES) {
      outputTail = outputTail.slice(outputTail.length - MAX_OUTPUT_TAIL_LINES);
    }
    options.onOutput?.(bounded, stream);
  }

  function handleOutputText(text: string, stream: 'stdout' | 'stderr'): void {
    if (text.length === 0) {
      return;
    }
    lineBuffer += text;
    const lines = lineBuffer.split(/\r?\n/);
    lineBuffer = lines.pop() ?? '';
    for (const line of lines) {
      emitOutputLine(line, stream);
    }
    if (lineBuffer.length > MAX_OUTPUT_LINE_CHARS) {
      // Bound memory for server output that never emits a newline. The cut uses
      // the same [truncated] marker as a terminated long line.
      const overflow = lineBuffer;
      lineBuffer = '';
      emitOutputLine(overflow.slice(0, MAX_OUTPUT_LINE_CHARS + 1), stream);
    }
  }

  function handleOutput(chunk: Buffer, stream: 'stdout' | 'stderr'): void {
    const decoder = stream === 'stdout' ? stdoutDecoder : stderrDecoder;
    handleOutputText(decoder.write(chunk), stream);
  }

  function flushOutputStream(stream: 'stdout' | 'stderr'): void {
    const alreadyFlushed = stream === 'stdout' ? stdoutFlushed : stderrFlushed;
    if (alreadyFlushed) {
      return;
    }
    if (stream === 'stdout') {
      stdoutFlushed = true;
    } else {
      stderrFlushed = true;
    }
    const decoder = stream === 'stdout' ? stdoutDecoder : stderrDecoder;
    handleOutputText(decoder.end(), stream);
    if (lineBuffer.length > 0) {
      const pending = lineBuffer;
      lineBuffer = '';
      emitOutputLine(pending, stream);
    }
  }

  function detachChild(): void {
    if (child === null) {
      return;
    }
    const current = child;
    child = null;
    current.stdout?.removeAllListeners();
    current.stderr?.removeAllListeners();
    current.removeAllListeners();
    current.stdin?.removeAllListeners();
    current.stdin?.on('error', () => undefined);
    try {
      current.stdin?.end();
    } catch {
      // Ignore stream cleanup errors.
    }
  }

  function finishStop(forced: boolean): void {
    stopForced = forced;
    if (pendingStop !== null) {
      clearTimeout(pendingStop.timer);
      const resolve = pendingStop.resolve;
      pendingStop = null;
      resolve();
    }
  }

  function handleExit(code: number | null, signal: NodeJS.Signals | null): void {
    exitCode = code;
    exitSignal = signal;
    pid = null;
    flushOutputStream('stdout');
    flushOutputStream('stderr');
    detachChild();
    const wasStopping = stopRequested || status === 'stopping';
    const intentionalConsoleStop = consoleStopRequested;
    stopRequested = false;
    consoleStopRequested = false;
    if (wasStopping) {
      setStatus('stopped');
      finishStop(stopForced);
    } else if (intentionalConsoleStop && code === 0 && signal === null) {
      // A console `stop` or `/stop` command with a clean exit is intentional.
      setStatus('stopped');
    } else if (status === 'running' || status === 'starting') {
      lastError = `Server exited unexpectedly (code ${String(code)}, signal ${String(signal)}).`;
      setStatus('crashed');
    } else {
      setStatus('stopped');
    }
    resolveStoppedWaiters();
  }

  async function startInternal(): Promise<LifecycleResult> {
    if (status === 'running' || status === 'starting') {
      return { ok: false, error: { code: 'already_running' } };
    }
    if (status === 'stopping') {
      return { ok: false, error: { code: 'busy' } };
    }
    let launchCommand: string;
    let launchArgs: string[];
    let launchCwd: string;
    if (record.edition === 'bedrock') {
      const prepared = await prepareBedrockLaunch(record);
      if (!prepared.ok) {
        lastError = prepared.message;
        setStatus('stopped');
        return { ok: false, error: { code: prepared.code } };
      }
      launchCommand = prepared.spec.command;
      launchArgs = prepared.spec.args;
      launchCwd = prepared.spec.cwd;
    } else {
      let jarInfo;
      try {
        jarInfo = await lstat(path.join(record.directory, 'server.jar'));
      } catch {
        jarInfo = null;
      }
      if (jarInfo === null || jarInfo.isSymbolicLink() || !jarInfo.isFile()) {
        lastError = 'server.jar is missing from the server directory.';
        setStatus('stopped');
        return { ok: false, error: { code: 'missing_jar' } };
      }
      launchCommand = record.javaExecutablePath;
      launchArgs = [
        `-Xms${String(record.ramMinMb)}M`,
        `-Xmx${String(record.ramMaxMb)}M`,
        '-jar',
        'server.jar',
        'nogui',
      ];
      launchCwd = record.directory;
    }

    lastError = null;
    exitCode = null;
    exitSignal = null;
    startedAt = null;
    stopRequested = false;
    consoleStopRequested = false;
    stopForced = false;
    outputTail = [];
    lineBuffer = '';
    stdoutDecoder = new StringDecoder('utf8');
    stderrDecoder = new StringDecoder('utf8');
    stdoutFlushed = false;
    stderrFlushed = false;
    setStatus('starting');

    return new Promise<LifecycleResult>((resolve) => {
      let settled = false;
      const settle = (result: LifecycleResult): void => {
        if (settled) {
          return;
        }
        settled = true;
        resolve(result);
      };

      let spawned: ChildProcess;
      try {
        spawned = spawnFn(launchCommand, launchArgs, {
          cwd: launchCwd,
          shell: false,
          detached: platform !== 'win32',
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (error) {
        lastError = error instanceof Error ? error.message : 'Could not start the server process.';
        setStatus('stopped');
        settle({ ok: false, error: { code: 'spawn_failed', message: lastError } });
        return;
      }
      child = spawned;
      pid = spawned.pid ?? null;

      spawned.stdout?.on('data', (chunk: Buffer) => handleOutput(chunk, 'stdout'));
      spawned.stdout?.on('end', () => flushOutputStream('stdout'));
      spawned.stdout?.on('close', () => flushOutputStream('stdout'));
      spawned.stderr?.on('data', (chunk: Buffer) => handleOutput(chunk, 'stderr'));
      spawned.stderr?.on('end', () => flushOutputStream('stderr'));
      spawned.stderr?.on('close', () => flushOutputStream('stderr'));
      spawned.stdin?.on('error', () => undefined);

      spawned.on('spawn', () => {
        if (status === 'starting') {
          startedAt = getNow().toISOString();
          pid = spawned.pid ?? pid;
          setStatus('running');
          settle({ ok: true, snapshot: snapshot() });
        }
      });
      spawned.on('error', (error: Error) => {
        lastError = error.message;
        if (status !== 'stopping') {
          pid = null;
          detachChild();
          setStatus('stopped');
          settle({ ok: false, error: { code: 'spawn_failed', message: error.message } });
          resolveStoppedWaiters();
        }
      });
      spawned.on('exit', (code, signal) => {
        handleExit(code, signal);
        if (status === 'stopped' && !settled) {
          settle({
            ok: false,
            error: { code: 'spawn_failed', message: lastError ?? 'The process exited during startup.' },
          });
        }
      });
    });
  }

  async function stopInternal(): Promise<LifecycleResult> {
    if (status === 'stopped' || status === 'crashed') {
      return { ok: false, error: { code: 'not_running' } };
    }
    if (status === 'stopping') {
      return { ok: false, error: { code: 'busy' } };
    }
    const current = child;
    if (current === null) {
      setStatus('stopped');
      return { ok: false, error: { code: 'not_running' } };
    }
    stopRequested = true;
    stopForced = false;
    setStatus('stopping');

    const stopPromise = new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (pendingStop !== null) {
          pendingStop = null;
        }
        resolve();
      }, stopTimeoutMs);
      pendingStop = { resolve, timer };
    });

    try {
      if (current.stdin !== null && current.stdin.writable) {
        current.stdin.write(record.edition === 'bedrock' ? bedrockStopCommand() : 'stop\n');
      }
    } catch {
      // The process may already be gone; the timeout path handles it.
    }

    await stopPromise;
    if (currentStatus() === 'stopping') {
      const targetPid = pid;
      if (targetPid !== null) {
        stopForced = true;
        await terminateTree(targetPid, platform).catch(() => undefined);
        const deadline = Date.now() + terminateGraceMs + 1_500;
        while (currentStatus() === 'stopping' && Date.now() < deadline) {
          await delay(25);
        }
        if (currentStatus() === 'stopping') {
          // Last resort: detach and report stopped so the app is not stuck.
          detachChild();
          pid = null;
          stopRequested = false;
          setStatus('stopped');
          finishStop(true);
          resolveStoppedWaiters();
        }
      }
    }
    return { ok: true, snapshot: snapshot() };
  }

  function sendCommandInternal(command: string): SendCommandResult {
    const validation = validateConsoleCommand(command);
    if (!validation.ok) {
      return { ok: false, error: { code: 'validation' } };
    }
    if (status !== 'running' || child === null) {
      return { ok: false, error: { code: 'not_running' } };
    }
    const stdin = child.stdin;
    if (stdin === null || !stdin.writable) {
      return { ok: false, error: { code: 'write_failed' } };
    }
    const normalized = validation.command.toLowerCase();
    const isStopCommand = normalized === 'stop' || normalized === '/stop';
    try {
      stdin.write(`${validation.command}\n`);
      if (isStopCommand) {
        consoleStopRequested = true;
      }
      return { ok: true };
    } catch {
      return { ok: false, error: { code: 'write_failed' } };
    }
  }

  async function restartInternal(): Promise<LifecycleResult> {
    if (status === 'running' || status === 'starting') {
      const stopped = await stopInternal();
      if (!stopped.ok) {
        return stopped;
      }
    } else if (status === 'stopping') {
      return { ok: false, error: { code: 'busy' } };
    }
    return startInternal();
  }

  return {
    serverId: record.id,
    getSnapshot: snapshot,
    getOutputTail: () => [...outputTail],
    start: startInternal,
    stop: stopInternal,
    restart: restartInternal,
    sendCommand: sendCommandInternal,
    waitUntilStopped(): Promise<void> {
      if (status === 'stopped' || status === 'crashed') {
        return Promise.resolve();
      }
      return new Promise<void>((resolve) => {
        stoppedWaiters.push(resolve);
      });
    },
    dispose(): void {
      if (pendingStop !== null) {
        clearTimeout(pendingStop.timer);
        pendingStop = null;
      }
      detachChild();
    },
  };
}

export interface ServerRuntimeOptions {
  serverStore: ServerStore;
  stopTimeoutMs?: number;
  terminateGraceMs?: number;
  platform?: PathPlatform;
  spawnFn?: SpawnFn;
  terminateTree?: TerminateTreeFn;
  onStatusChange?: (snapshot: ServerRuntimeSnapshot) => void;
  onOutput?: (serverId: string, line: string, stream: 'stdout' | 'stderr') => void;
  now?: () => Date;
}

export type BeginServerDeleteResult =
  | { ok: true }
  | { ok: false; error: { code: 'server_active' | 'busy' } };

export type BeginServerBackupResult =
  | { ok: true }
  | { ok: false; error: { code: 'server_active' | 'busy' } };

export interface ServerRuntime {
  list(): Promise<ServerRuntimeSnapshot[]>;
  getSnapshot(serverId: string): ServerRuntimeSnapshot | null;
  start(serverId: string): Promise<LifecycleResult>;
  stop(serverId: string): Promise<LifecycleResult>;
  restart(serverId: string): Promise<LifecycleResult>;
  sendCommand(serverId: string, command: string): Promise<SendCommandResult>;
  beginServerDelete(serverId: string): Promise<BeginServerDeleteResult>;
  endServerDelete(serverId: string): void;
  beginServerBackup(serverId: string): BeginServerBackupResult;
  endServerBackup(serverId: string): void;
  isServerBusy(serverId: string): boolean;
  shutdownAll(): Promise<void>;
  dispose(): void;
}

function stoppedSnapshot(serverId: string): ServerRuntimeSnapshot {
  return {
    serverId,
    status: 'stopped',
    pid: null,
    exitCode: null,
    signal: null,
    lastError: null,
    startedAt: null,
  };
}

export function createServerRuntime(options: ServerRuntimeOptions): ServerRuntime {
  const processes = new Map<string, ServerProcess>();
  const deleting = new Set<string>();
  const backingUp = new Set<string>();

  function getOrCreate(record: ServerRecord): ServerProcess {
    const existing = processes.get(record.id);
    if (existing !== undefined) {
      return existing;
    }
    const processHandle = createServerProcess(record, {
      stopTimeoutMs: options.stopTimeoutMs,
      terminateGraceMs: options.terminateGraceMs,
      platform: options.platform,
      spawnFn: options.spawnFn,
      terminateTree: options.terminateTree,
      now: options.now,
      onStatusChange: (snapshot) => options.onStatusChange?.(snapshot),
      onOutput: (line, stream) => options.onOutput?.(record.id, line, stream),
    });
    processes.set(record.id, processHandle);
    return processHandle;
  }

  async function findRecord(serverId: string): Promise<ServerRecord | null> {
    const servers = await options.serverStore.list();
    return servers.find((server) => server.id === serverId) ?? null;
  }

  async function withProcess(
    serverId: string,
    action: (processHandle: ServerProcess) => Promise<LifecycleResult>,
  ): Promise<LifecycleResult> {
    const record = await findRecord(serverId);
    if (record === null) {
      return { ok: false, error: { code: 'not_found' } };
    }
    if (deleting.has(serverId) || backingUp.has(serverId)) {
      return { ok: false, error: { code: 'busy' } };
    }
    return action(getOrCreate(record));
  }

  return {
    async list(): Promise<ServerRuntimeSnapshot[]> {
      const servers = await options.serverStore.list();
      return servers.map((server) => {
        const existing = processes.get(server.id);
        return existing !== undefined ? existing.getSnapshot() : stoppedSnapshot(server.id);
      });
    },
    getSnapshot(serverId: string): ServerRuntimeSnapshot | null {
      const existing = processes.get(serverId);
      return existing !== undefined ? existing.getSnapshot() : null;
    },
    start(serverId: string): Promise<LifecycleResult> {
      return withProcess(serverId, (processHandle) => processHandle.start());
    },
    stop(serverId: string): Promise<LifecycleResult> {
      return withProcess(serverId, (processHandle) => processHandle.stop());
    },
    restart(serverId: string): Promise<LifecycleResult> {
      return withProcess(serverId, (processHandle) => processHandle.restart());
    },
    async sendCommand(serverId: string, command: string): Promise<SendCommandResult> {
      const validation = validateConsoleCommand(command);
      if (!validation.ok) {
        return { ok: false, error: { code: 'validation' } };
      }
      if (deleting.has(serverId) || backingUp.has(serverId)) {
        return { ok: false, error: { code: 'busy' } };
      }
      const record = await findRecord(serverId);
      if (record === null) {
        return { ok: false, error: { code: 'not_found' } };
      }
      const existing = processes.get(serverId);
      if (existing === undefined) {
        return { ok: false, error: { code: 'not_running' } };
      }
      return existing.sendCommand(validation.command);
    },
    async beginServerDelete(serverId: string): Promise<BeginServerDeleteResult> {
      if (deleting.has(serverId) || backingUp.has(serverId)) {
        return { ok: false, error: { code: 'busy' } };
      }
      const existing = processes.get(serverId);
      if (existing !== undefined) {
        const status = existing.getSnapshot().status;
        if (status === 'starting' || status === 'running' || status === 'stopping') {
          return { ok: false, error: { code: 'server_active' } };
        }
        existing.dispose();
        processes.delete(serverId);
      }
      deleting.add(serverId);
      return { ok: true };
    },
    endServerDelete(serverId: string): void {
      deleting.delete(serverId);
    },
    beginServerBackup(serverId: string): BeginServerBackupResult {
      if (deleting.has(serverId) || backingUp.has(serverId)) {
        return { ok: false, error: { code: 'busy' } };
      }
      const existing = processes.get(serverId);
      if (existing !== undefined) {
        const status = existing.getSnapshot().status;
        if (status === 'starting' || status === 'running' || status === 'stopping') {
          return { ok: false, error: { code: 'server_active' } };
        }
      }
      backingUp.add(serverId);
      return { ok: true };
    },
    endServerBackup(serverId: string): void {
      backingUp.delete(serverId);
    },
    isServerBusy(serverId: string): boolean {
      return deleting.has(serverId) || backingUp.has(serverId);
    },
    async shutdownAll(): Promise<void> {
      const tasks: Array<Promise<unknown>> = [];
      for (const processHandle of processes.values()) {
        const status = processHandle.getSnapshot().status;
        if (status === 'running' || status === 'starting') {
          tasks.push(processHandle.stop().catch(() => undefined));
        } else if (status === 'stopping') {
          tasks.push(processHandle.waitUntilStopped());
        }
      }
      await Promise.all(tasks);
    },
    dispose(): void {
      for (const processHandle of processes.values()) {
        processHandle.dispose();
      }
      processes.clear();
    },
  };
}
