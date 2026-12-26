import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  PLAYIT_IPC_VERSION,
  PLAYIT_LOG_FILE_NAME,
  PLAYIT_PROVIDER_ID,
  PLAYIT_SECRET_FILE_NAME,
  isKnownWrongPlayitBinaryName,
  normalizeSha256Hex,
  validatePlayitLoginUrl,
  type NetworkingConnectionInfoResult,
  type NetworkingErrorCode,
  type NetworkingPhase,
  type NetworkingResult,
  type NetworkingStats,
  type NetworkingStatusSnapshot,
  type NetworkingTunnelInfo,
} from '../../shared/networking';
import { isAbsolutePathForPlatform, type PathPlatform } from '../../shared/settings';
import { killWindowsProcessTree } from '../server-management/lifecycle';
import { PlayitLineFramer, encodePlayitRequest, parsePlayitLine } from './playit-ipc';
import type {
  PlayitEvent,
  PlayitLifecycle,
  PlayitRequest,
  PlayitResponse,
  PlayitSnapshot,
  PlayitTunnelState,
} from './playit-ipc';
import {
  configurePlayitBinary,
  loadPlayitBinaryRecord,
  verifyPlayitBinary,
} from './playit-binary';
import type { PlayitBinaryRecordV1 } from '../../shared/networking';
import type { NetworkingProvider } from './provider';

export interface PlayitProviderOptions {
  /** Absolute directory <userData>/networking/playit for record, secret and log. */
  baseDirectory: string;
  platform: PathPlatform;
  /** True only on Windows x64 where the official signed daemon is supported. */
  managedSupported: boolean;
  ipcTimeoutMs?: number;
  stopTimeoutMs?: number;
  onStatusChange?: (snapshot: NetworkingStatusSnapshot) => void;
}

interface PendingRequest {
  resolve: (response: PlayitResponse) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

type HelloOutcome = { ok: true } | { ok: false; code: NetworkingErrorCode };

interface DaemonRuntime {
  child: ChildProcessWithoutNullStreams;
  framer: PlayitLineFramer;
  nextRequestId: number;
  pending: Map<number, PendingRequest>;
  helloWaiter: ((outcome: HelloOutcome) => void) | null;
  pendingHello: HelloOutcome | null;
  helloSeen: boolean;
  failureCode: NetworkingErrorCode | null;
  stopRequested: boolean;
  exited: boolean;
  spawnSettled: boolean;
  spawnedOk: boolean;
  resolveSpawn: (ok: boolean) => void;
  spawnPromise: Promise<boolean>;
  exitPromise: Promise<void>;
  resolveExit: () => void;
  loginInFlight: boolean;
}

interface ProviderState {
  configured: boolean;
  binaryPath: string | null;
  binarySha256: string | null;
  expectedSha256: string | null;
  phase: NetworkingPhase;
  daemonVersion: string | null;
  loginLink: string | null;
  tunnels: NetworkingTunnelInfo[];
  pendingTunnels: { id: string; statusMessage: string }[];
  stats: NetworkingStats | null;
  errorCode: NetworkingErrorCode | null;
}

function mapTunnel(tunnel: PlayitTunnelState): NetworkingTunnelInfo {
  return {
    id: tunnel.id,
    displayAddress: tunnel.displayAddress,
    destination: tunnel.destination,
    isDisabled: tunnel.isDisabled,
    disabledReason: tunnel.disabledReason,
  };
}

export async function forceKillDaemonProcess(
  child: { pid?: number | null; kill(signal?: NodeJS.Signals): boolean },
  platform: PathPlatform,
  windowsTreeKill: (pid: number) => Promise<void> = killWindowsProcessTree,
): Promise<void> {
  if (platform === 'win32' && typeof child.pid === 'number') {
    // On Windows child.kill() does not terminate the whole process tree.
    await windowsTreeKill(child.pid).catch(() => undefined);
    return;
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Ignore kill errors.
  }
}

function errorCodeFrom(error: unknown, fallback: NetworkingErrorCode): NetworkingErrorCode {
  if (error instanceof Error) {
    if (
      error.message === 'timeout' ||
      error.message === 'daemon_error' ||
      error.message === 'protocol_error' ||
      error.message === 'spawn_failed'
    ) {
      return error.message;
    }
  }
  return fallback;
}

export function createPlayitProvider(options: PlayitProviderOptions): NetworkingProvider {
  const baseDirectory = options.baseDirectory;
  const platform = options.platform;
  const managedSupported = options.managedSupported;
  const ipcTimeoutMs = options.ipcTimeoutMs ?? 10_000;
  const stopTimeoutMs = options.stopTimeoutMs ?? 10_000;
  const secretFilePath = path.join(baseDirectory, PLAYIT_SECRET_FILE_NAME);
  const logFilePath = path.join(baseDirectory, PLAYIT_LOG_FILE_NAME);

  let runtime: DaemonRuntime | null = null;
  let startingInProgress = false;

  const state: ProviderState = {
    configured: false,
    binaryPath: null,
    binarySha256: null,
    expectedSha256: null,
    phase: managedSupported ? 'unconfigured' : 'guided_only',
    daemonVersion: null,
    loginLink: null,
    tunnels: [],
    pendingTunnels: [],
    stats: null,
    errorCode: null,
  };

  function snapshot(): NetworkingStatusSnapshot {
    const stats = state.stats;
    return {
      providerId: PLAYIT_PROVIDER_ID,
      managedSupported,
      configured: state.configured,
      binaryPath: state.binaryPath,
      binarySha256: state.binarySha256,
      expectedSha256: state.expectedSha256,
      phase: state.phase,
      daemonVersion: state.daemonVersion,
      loginLink: validatePlayitLoginUrl(state.loginLink),
      tunnels: state.tunnels.map((tunnel) => ({ ...tunnel })),
      pendingTunnels: state.pendingTunnels.map((pending) => ({ ...pending })),
      stats: stats === null ? null : { ...stats },
      errorCode: state.errorCode,
    };
  }

  function emitStatus(): void {
    if (options.onStatusChange === undefined) {
      return;
    }
    try {
      options.onStatusChange(snapshot());
    } catch {
      // Status listeners must never break provider state handling.
    }
  }

  function applyRecord(record: PlayitBinaryRecordV1 | null): void {
    if (record === null) {
      state.configured = false;
      state.binaryPath = null;
      state.binarySha256 = null;
      state.expectedSha256 = null;
      return;
    }
    state.configured = true;
    state.binaryPath = record.binaryPath;
    state.binarySha256 = record.binarySha256;
    state.expectedSha256 = record.expectedSha256;
  }

  async function refreshBinaryRecord(): Promise<void> {
    const record = await loadPlayitBinaryRecord(baseDirectory);
    applyRecord(record);
  }

  function clearDaemonFields(): void {
    state.daemonVersion = null;
    state.loginLink = null;
    state.tunnels = [];
    state.pendingTunnels = [];
    state.stats = null;
  }

  function applyLifecycle(lifecycle: PlayitLifecycle): void {
    switch (lifecycle.state) {
      case 'waiting_for_secret':
        if (state.phase !== 'waiting_for_login') {
          state.loginLink = null;
        }
        state.phase = 'waiting_for_login';
        state.errorCode = null;
        state.tunnels = [];
        state.pendingTunnels = [];
        return;
      case 'has_invalid_secret':
        state.phase = 'invalid_secret';
        state.errorCode = null;
        state.loginLink = null;
        state.tunnels = [];
        state.pendingTunnels = [];
        return;
      case 'disabled_over_limit':
        state.phase = 'over_limit';
        state.errorCode = null;
        state.loginLink = null;
        state.tunnels = [];
        state.pendingTunnels = [];
        return;
      case 'starting':
        state.phase = 'starting';
        state.errorCode = null;
        state.loginLink = null;
        state.tunnels = [];
        state.pendingTunnels = [];
        return;
      case 'stopping':
        state.phase = 'stopping';
        state.errorCode = null;
        state.loginLink = null;
        return;
      case 'error':
        state.phase = 'error';
        state.errorCode = 'daemon_error';
        state.loginLink = null;
        state.tunnels = [];
        state.pendingTunnels = [];
        return;
      case 'running': {
        const agent = lifecycle.agent;
        state.phase = 'running';
        state.errorCode = null;
        state.daemonVersion = agent.version.length > 0 ? agent.version : state.daemonVersion;
        state.tunnels = agent.tunnels.map(mapTunnel);
        state.pendingTunnels = agent.pendingTunnels.map((pending) => ({ ...pending }));
        state.loginLink = validatePlayitLoginUrl(agent.loginLink);
        return;
      }
    }
  }

  function applySnapshot(snapshotValue: PlayitSnapshot): void {
    if (snapshotValue.status.version.length > 0) {
      state.daemonVersion = snapshotValue.status.version;
    }
    state.stats = snapshotValue.stats;
    applyLifecycle(snapshotValue.lifecycle);
  }

  function rejectAllPending(rt: DaemonRuntime, code: NetworkingErrorCode): void {
    for (const pending of rt.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(code));
    }
    rt.pending.clear();
  }

  function finalizeExit(rt: DaemonRuntime, forcedFailure: NetworkingErrorCode | null): void {
    if (rt.exited) {
      return;
    }
    rt.exited = true;
    if (rt.failureCode === null && forcedFailure !== null) {
      rt.failureCode = forcedFailure;
    }
    if (!rt.spawnSettled) {
      rt.spawnSettled = true;
      rt.resolveSpawn(false);
    }
    rt.pendingHello = null;
    if (rt.helloWaiter !== null) {
      const waiter = rt.helloWaiter;
      rt.helloWaiter = null;
      waiter({ ok: false, code: rt.failureCode ?? 'daemon_error' });
    }
    rejectAllPending(rt, rt.failureCode ?? 'daemon_error');
    if (runtime === rt) {
      runtime = null;
      clearDaemonFields();
      if (rt.failureCode !== null) {
        state.phase = 'error';
        state.errorCode = rt.failureCode;
      } else if (rt.stopRequested) {
        state.phase = 'stopped';
        state.errorCode = null;
      } else {
        state.phase = 'error';
        state.errorCode = 'daemon_error';
      }
      emitStatus();
    }
    rt.resolveExit();
  }

  function waitForExit(rt: DaemonRuntime, timeoutMs: number): Promise<boolean> {
    if (rt.exited) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
      }, timeoutMs);
      void rt.exitPromise.then(() => {
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          resolve(true);
        }
      });
    });
  }

  function createRuntime(child: ChildProcessWithoutNullStreams): DaemonRuntime {
    let resolveSpawn: (ok: boolean) => void = () => undefined;
    const spawnPromise = new Promise<boolean>((resolve) => {
      resolveSpawn = resolve;
    });
    let resolveExit: () => void = () => undefined;
    const exitPromise = new Promise<void>((resolve) => {
      resolveExit = resolve;
    });
    const rt: DaemonRuntime = {
      child,
      framer: new PlayitLineFramer(),
      nextRequestId: 1,
      pending: new Map(),
      helloWaiter: null,
      pendingHello: null,
      helloSeen: false,
      failureCode: null,
      stopRequested: false,
      exited: false,
      spawnSettled: false,
      spawnedOk: false,
      resolveSpawn,
      spawnPromise,
      exitPromise,
      resolveExit,
      loginInFlight: false,
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => handleStdout(rt, chunk));
    child.stderr.on('data', () => {
      // Raw daemon stderr is discarded: never logged and never sent to the renderer.
    });
    child.stdin.on('error', () => undefined);
    child.on('spawn', () => {
      rt.spawnedOk = true;
      if (!rt.spawnSettled) {
        rt.spawnSettled = true;
        rt.resolveSpawn(true);
      }
    });
    child.on('error', () => {
      if (!rt.spawnedOk) {
        if (!rt.spawnSettled) {
          rt.spawnSettled = true;
          rt.resolveSpawn(false);
        }
        finalizeExit(rt, 'spawn_failed');
      }
    });
    child.on('exit', () => finalizeExit(rt, null));
    child.on('close', () => finalizeExit(rt, null));
    return rt;
  }

  function abortRuntime(rt: DaemonRuntime, code: NetworkingErrorCode): Promise<void> {
    rt.failureCode = code;
    if (rt.exited) {
      if (runtime === rt) {
        runtime = null;
        clearDaemonFields();
        state.phase = 'error';
        state.errorCode = code;
        emitStatus();
      }
      return Promise.resolve();
    }
    rt.pendingHello = null;
    if (rt.helloWaiter !== null) {
      const waiter = rt.helloWaiter;
      rt.helloWaiter = null;
      waiter({ ok: false, code });
    }
    rejectAllPending(rt, code);
    try {
      rt.child.stdin.end();
    } catch {
      // Ignore stdin close errors.
    }
    try {
      rt.child.kill();
    } catch {
      // Ignore kill errors; fallback below.
    }
    return (async () => {
      const exited = await waitForExit(rt, Math.min(stopTimeoutMs, 3000));
      if (!exited) {
        await forceKillDaemonProcess(rt.child, platform);
        await waitForExit(rt, 1000);
      }
      if (runtime === rt) {
        runtime = null;
        clearDaemonFields();
        state.phase = 'error';
        state.errorCode = code;
        emitStatus();
      }
    })();
  }

  function protocolFailure(rt: DaemonRuntime, code: NetworkingErrorCode): void {
    if (rt.exited || rt.failureCode !== null) {
      return;
    }
    void abortRuntime(rt, code);
  }

  function sendRequest(
    rt: DaemonRuntime,
    request: PlayitRequest,
    timeoutMs: number,
  ): Promise<PlayitResponse> {
    return new Promise((resolve, reject) => {
      if (rt.exited || rt.failureCode !== null) {
        reject(new Error(rt.failureCode ?? 'daemon_error'));
        return;
      }
      const requestId = rt.nextRequestId;
      rt.nextRequestId += 1;
      const timer = setTimeout(() => {
        if (rt.pending.delete(requestId)) {
          reject(new Error('timeout'));
        }
      }, timeoutMs);
      rt.pending.set(requestId, { resolve, reject, timer });
      try {
        rt.child.stdin.write(`${encodePlayitRequest(requestId, request)}\n`);
      } catch {
        clearTimeout(timer);
        rt.pending.delete(requestId);
        reject(new Error('daemon_error'));
      }
    });
  }

  function handleResponse(rt: DaemonRuntime, requestId: number, response: PlayitResponse): void {
    const pending = rt.pending.get(requestId);
    if (pending === undefined) {
      // Late or unsolicited responses are ignored.
      return;
    }
    rt.pending.delete(requestId);
    clearTimeout(pending.timer);
    pending.resolve(response);
  }

  function handleEvent(rt: DaemonRuntime, event: PlayitEvent): void {
    if (runtime !== rt || rt.exited) {
      return;
    }
    if (event.type === 'status') {
      if (event.status.version.length > 0) {
        state.daemonVersion = event.status.version;
      }
      emitStatus();
      return;
    }
    if (event.type === 'stats') {
      state.stats = event.stats;
      emitStatus();
      return;
    }
    applyLifecycle(event.lifecycle);
    emitStatus();
    if (event.lifecycle.state === 'waiting_for_secret') {
      void ensureLoginLink(rt);
    }
  }

  function handleStdout(rt: DaemonRuntime, chunk: string): void {
    if (rt.exited || rt.failureCode !== null) {
      return;
    }
    const lines = rt.framer.push(chunk);
    if (lines === null) {
      protocolFailure(rt, 'protocol_error');
      return;
    }
    for (const line of lines) {
      if (rt.exited || rt.failureCode !== null) {
        return;
      }
      if (line.trim().length === 0) {
        continue;
      }
      const parsed = parsePlayitLine(line);
      if (parsed === null) {
        protocolFailure(rt, 'protocol_error');
        return;
      }
      if (parsed.kind === 'ignore') {
        continue;
      }
      if (parsed.kind === 'hello') {
        if (rt.helloSeen) {
          protocolFailure(rt, 'protocol_error');
          return;
        }
        rt.helloSeen = true;
        const outcome: HelloOutcome =
          parsed.protocol.ipcVersion !== PLAYIT_IPC_VERSION
            ? { ok: false, code: 'ipc_version_mismatch' }
            : { ok: true };
        const waiter = rt.helloWaiter;
        if (waiter === null) {
          // The daemon can emit hello before start() reaches waitForHello().
          rt.pendingHello = outcome;
        } else {
          rt.helloWaiter = null;
          waiter(outcome);
        }
        continue;
      }
      if (parsed.kind === 'response') {
        handleResponse(rt, parsed.requestId, parsed.response);
        continue;
      }
      handleEvent(rt, parsed.event);
    }
  }

  function waitForHello(rt: DaemonRuntime): Promise<HelloOutcome> {
    if (rt.pendingHello !== null) {
      const outcome = rt.pendingHello;
      rt.pendingHello = null;
      return Promise.resolve(outcome);
    }
    if (rt.exited) {
      return Promise.resolve({ ok: false, code: rt.failureCode ?? 'daemon_error' });
    }
    return new Promise((resolve) => {
      let settled = false;
      const finish = (outcome: HelloOutcome): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (rt.helloWaiter === finish) {
          rt.helloWaiter = null;
        }
        resolve(outcome);
      };
      const timer = setTimeout(() => finish({ ok: false, code: 'timeout' }), ipcTimeoutMs);
      rt.helloWaiter = finish;
    });
  }

  async function ensureLoginLink(rt: DaemonRuntime): Promise<void> {
    if (runtime !== rt || rt.exited || rt.loginInFlight || state.loginLink !== null) {
      return;
    }
    if (state.phase !== 'waiting_for_login') {
      return;
    }
    rt.loginInFlight = true;
    try {
      const response = await sendRequest(rt, { type: 'get_account_login_url' }, ipcTimeoutMs);
      if (runtime !== rt || response.type !== 'account_login_url') {
        return;
      }
      const valid = validatePlayitLoginUrl(response.loginUrl);
      if (valid !== null) {
        state.loginLink = valid;
        emitStatus();
      }
    } catch {
      // The login link is optional; the UI explains the state without it.
    } finally {
      rt.loginInFlight = false;
    }
  }

  async function getStatus(): Promise<NetworkingResult> {
    if (runtime === null) {
      if (!managedSupported) {
        state.phase = 'guided_only';
        state.errorCode = null;
      } else {
        await refreshBinaryRecord();
        if (!state.configured) {
          // A missing binary record resets stale phases (for example error) to
          // unconfigured, except while a start or shutdown is still in progress.
          if (
            state.phase !== 'running' &&
            state.phase !== 'starting' &&
            !startingInProgress
          ) {
            state.phase = 'unconfigured';
            state.errorCode = null;
            clearDaemonFields();
          }
        } else if (state.phase === 'unconfigured') {
          state.phase = 'stopped';
          state.errorCode = null;
        }
      }
    }
    return { ok: true, status: snapshot() };
  }

  async function configureBinary(
    binaryPath: string,
    expectedSha256: string | null,
  ): Promise<NetworkingResult> {
    if (!managedSupported) {
      return { ok: false, error: { code: 'platform_unsupported' } };
    }
    if (runtime !== null || startingInProgress) {
      return { ok: false, error: { code: 'already_running' } };
    }
    if (!isAbsolutePathForPlatform(binaryPath, platform)) {
      return { ok: false, error: { code: 'validation' } };
    }
    if (isKnownWrongPlayitBinaryName(binaryPath)) {
      return { ok: false, error: { code: 'wrong_binary' } };
    }
    let expected: string | null = null;
    if (expectedSha256 !== null) {
      expected = normalizeSha256Hex(expectedSha256);
      if (expected === null) {
        return { ok: false, error: { code: 'validation' } };
      }
    }
    const configured = await configurePlayitBinary({
      baseDirectory,
      binaryPath,
      expectedSha256: expected,
    });
    if (!configured.ok) {
      return { ok: false, error: { code: configured.code } };
    }
    applyRecord(configured.record);
    state.phase = 'stopped';
    state.errorCode = null;
    emitStatus();
    return { ok: true, status: snapshot() };
  }

  async function start(): Promise<NetworkingResult> {
    if (!managedSupported) {
      return { ok: false, error: { code: 'platform_unsupported' } };
    }
    if (runtime !== null || startingInProgress) {
      return { ok: false, error: { code: 'already_running' } };
    }
    startingInProgress = true;
    try {
      const verified = await verifyPlayitBinary(baseDirectory);
      await refreshBinaryRecord();
      if (!verified.ok) {
        if (verified.code === 'not_configured') {
          state.phase = 'unconfigured';
          state.errorCode = null;
        } else {
          state.phase = 'error';
          state.errorCode = verified.code;
        }
        emitStatus();
        return { ok: false, error: { code: verified.code } };
      }
      applyRecord(verified.record);
      try {
        await mkdir(baseDirectory, { recursive: true, mode: 0o700 });
      } catch {
        state.phase = 'error';
        state.errorCode = 'io';
        emitStatus();
        return { ok: false, error: { code: 'io' } };
      }
      state.phase = 'starting';
      state.errorCode = null;
      clearDaemonFields();
      emitStatus();

      let child: ChildProcessWithoutNullStreams;
      try {
        child = spawn(
          verified.record.binaryPath,
          ['--ipc', 'stdio', '--secret-path', secretFilePath, '--log-path', logFilePath],
          { cwd: baseDirectory, shell: false, windowsHide: true },
        );
      } catch {
        state.phase = 'error';
        state.errorCode = 'spawn_failed';
        emitStatus();
        return { ok: false, error: { code: 'spawn_failed' } };
      }
      const rt = createRuntime(child);
      runtime = rt;
      const spawned = await rt.spawnPromise;
      if (!spawned) {
        const code = rt.failureCode ?? 'spawn_failed';
        return { ok: false, error: { code } };
      }
      const hello = await waitForHello(rt);
      if (!hello.ok) {
        await abortRuntime(rt, hello.code);
        return { ok: false, error: { code: hello.code } };
      }
      let response: PlayitResponse;
      try {
        response = await sendRequest(rt, { type: 'subscribe' }, ipcTimeoutMs);
      } catch (error) {
        const code = errorCodeFrom(error, 'daemon_error');
        await abortRuntime(rt, code);
        return { ok: false, error: { code } };
      }
      if (response.type === 'error') {
        await abortRuntime(rt, 'daemon_error');
        return { ok: false, error: { code: 'daemon_error' } };
      }
      if (response.type !== 'subscribe') {
        await abortRuntime(rt, 'protocol_error');
        return { ok: false, error: { code: 'protocol_error' } };
      }
      applySnapshot(response.snapshot);
      emitStatus();
      const afterSubscribe = snapshot();
      if (afterSubscribe.phase === 'waiting_for_login' && afterSubscribe.loginLink === null) {
        await ensureLoginLink(rt);
      }
      return { ok: true, status: snapshot() };
    } finally {
      startingInProgress = false;
    }
  }

  async function stop(): Promise<NetworkingResult> {
    const rt = runtime;
    if (rt === null) {
      return { ok: false, error: { code: 'not_running' } };
    }
    rt.stopRequested = true;
    if (rt.failureCode === null) {
      state.phase = 'stopping';
      emitStatus();
    }
    try {
      await sendRequest(rt, { type: 'stop' }, ipcTimeoutMs);
    } catch {
      // Fall through to closing stdin and the kill fallback.
    }
    try {
      rt.child.stdin.end();
    } catch {
      // Ignore stdin close errors.
    }
    let exited = await waitForExit(rt, stopTimeoutMs);
    if (!exited) {
      try {
        rt.child.kill();
      } catch {
        // Ignore kill errors.
      }
      exited = await waitForExit(rt, 2000);
    }
    if (!exited) {
      await forceKillDaemonProcess(rt.child, platform);
      exited = await waitForExit(rt, 1000);
    }
    if (!exited) {
      if (runtime === rt) {
        state.phase = 'error';
        state.errorCode = 'daemon_error';
        emitStatus();
      }
      return { ok: false, error: { code: 'daemon_error' } };
    }
    return { ok: true, status: snapshot() };
  }

  async function getConnectionInfo(): Promise<NetworkingConnectionInfoResult> {
    const stats = state.stats;
    return {
      ok: true,
      info: {
        tunnels: state.tunnels.map((tunnel) => ({ ...tunnel })),
        pendingTunnels: state.pendingTunnels.map((pending) => ({ ...pending })),
        stats: stats === null ? null : { ...stats },
      },
    };
  }

  async function shutdown(): Promise<void> {
    const rt = runtime;
    if (rt === null) {
      return;
    }
    rt.stopRequested = true;
    try {
      rt.child.stdin.end();
    } catch {
      // Ignore stdin close errors.
    }
    let exited = await waitForExit(rt, Math.min(stopTimeoutMs, 3000));
    if (!exited) {
      try {
        rt.child.kill();
      } catch {
        // Ignore kill errors.
      }
      exited = await waitForExit(rt, 1500);
    }
    if (!exited) {
      await forceKillDaemonProcess(rt.child, platform);
      await waitForExit(rt, 1000);
    }
    if (runtime === rt) {
      runtime = null;
      clearDaemonFields();
      state.phase = 'stopped';
      state.errorCode = null;
      emitStatus();
    }
  }

  return {
    id: PLAYIT_PROVIDER_ID,
    getStatus,
    start,
    stop,
    getConnectionInfo,
    configureBinary,
    shutdown,
  };
}
