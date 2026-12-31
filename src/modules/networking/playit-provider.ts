import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {
  PLAYIT_IPC_VERSION,
  PLAYIT_LOG_FILE_NAME,
  PLAYIT_PROVIDER_ID,
  PLAYIT_SECRET_FILE_NAME,
  buildPlayitClaimUrl,
  isKnownWrongPlayitBinaryName,
  normalizeSha256Hex,
  validatePlayitClaimCode,
  validatePlayitClaimUrl,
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
  /** Injectable fetch for the official Playit claim API (tests only). */
  fetchImpl?: typeof fetch;
  claimRequestTimeoutMs?: number;
  claimPollIntervalMs?: number;
  claimMaxPollIntervalMs?: number;
  claimFlowTimeoutMs?: number;
}

const PLAYIT_CLAIM_SETUP_URL = 'https://api.playit.gg/claim/setup';
const PLAYIT_CLAIM_EXCHANGE_URL = 'https://api.playit.gg/claim/exchange';
const PLAYIT_CLAIM_AGENT_TYPE = 'assignable';
const PLAYIT_CLAIM_VERSION = 'playit 2.1.1';
const MAX_CLAIM_RESPONSE_BYTES = 16 * 1024;
const MAX_SECRET_KEY_LENGTH = 4096;
const SECRET_KEY_PATTERN = /^[\x21-\x7e]+$/;
const CLAIM_SETUP_STATES = new Set([
  'WaitingForUserVisit',
  'WaitingForUser',
  'UserAccepted',
  'UserRejected',
]);
const CLAIM_SETUP_FAIL_CODES = new Set(['InvalidCode', 'CodeExpired', 'VersionTextTooLong']);
const CLAIM_EXCHANGE_FAIL_CODES = new Set([
  'CodeNotFound',
  'CodeExpired',
  'UserRejected',
  'NotAccepted',
  'NotSetup',
]);

type ClaimEnvelope =
  | { status: 'success'; data: unknown }
  | { status: 'fail'; data: string };

type ClaimPostOutcome =
  | { kind: 'ok'; envelope: ClaimEnvelope }
  | { kind: 'aborted' }
  | { kind: 'transient'; code: 'claim_offline' | 'claim_timeout' }
  | { kind: 'failed'; code: NetworkingErrorCode };

type ClaimSetupOutcome =
  | { kind: 'wait' }
  | { kind: 'accepted' }
  | { kind: 'aborted' }
  | { kind: 'transient'; code: 'claim_offline' | 'claim_timeout' }
  | { kind: 'failed'; code: NetworkingErrorCode };

type ClaimExchangeOutcome =
  | { kind: 'secret'; secret: string }
  | { kind: 'aborted' }
  | { kind: 'transient'; code: 'claim_offline' | 'claim_timeout' }
  | { kind: 'failed'; code: NetworkingErrorCode };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseClaimEnvelope(text: string): ClaimEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed)) {
    return null;
  }
  const keys = Object.keys(parsed);
  if (keys.length !== 2 || !keys.includes('status') || !keys.includes('data')) {
    return null;
  }
  if (parsed.status === 'success') {
    return { status: 'success', data: parsed.data };
  }
  if (
    parsed.status === 'fail' &&
    typeof parsed.data === 'string' &&
    parsed.data.length > 0 &&
    parsed.data.length <= 128
  ) {
    return { status: 'fail', data: parsed.data };
  }
  return null;
}

async function readLimitedClaimBody(
  response: Awaited<ReturnType<typeof fetch>>,
  maxBytes: number,
): Promise<string | null> {
  const lengthHeader = response.headers.get('content-length');
  if (lengthHeader !== null) {
    const declared = Number(lengthHeader);
    if (!Number.isFinite(declared) || declared < 0 || declared > maxBytes) {
      return null;
    }
  }
  const body = response.body;
  if (body === null) {
    return null;
  }
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (value === undefined) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    return null;
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // Ignore release errors on an aborted stream.
    }
  }
  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(combined);
  } catch {
    return null;
  }
}

function abortableDelay(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal.addEventListener('abort', onAbort, { once: true });
  });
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
  claimAbort: AbortController | null;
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
  const claimRequestTimeoutMs = options.claimRequestTimeoutMs ?? 10_000;
  const claimPollIntervalMs = options.claimPollIntervalMs ?? 2_000;
  const claimMaxPollIntervalMs = Math.max(
    options.claimMaxPollIntervalMs ?? 5_000,
    claimPollIntervalMs,
  );
  const claimFlowTimeoutMs = options.claimFlowTimeoutMs ?? 10 * 60_000;
  const fetchImpl: typeof fetch = options.fetchImpl ?? fetch;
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
    abortClaimFlow(rt);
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
      claimAbort: null,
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
    abortClaimFlow(rt);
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
      // Real playitd v2.1.1 returns an error from get_account_login_url in
      // waiting_for_secret (no API client yet); this probe is not fatal.
      void probeDaemonLoginLink(rt);
      startClaimFlow(rt);
    } else {
      abortClaimFlow(rt);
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

  function abortClaimFlow(rt: DaemonRuntime): void {
    const controller = rt.claimAbort;
    if (controller !== null) {
      rt.claimAbort = null;
      controller.abort();
    }
  }

  async function probeDaemonLoginLink(rt: DaemonRuntime): Promise<void> {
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
      if (valid !== null && state.phase === 'waiting_for_login' && state.loginLink === null) {
        state.loginLink = valid;
        emitStatus();
      }
    } catch {
      // The daemon-side login link is optional; the claim flow is primary.
    } finally {
      rt.loginInFlight = false;
    }
  }

  function startClaimFlow(rt: DaemonRuntime): void {
    if (runtime !== rt || rt.exited || rt.claimAbort !== null) {
      return;
    }
    if (state.phase !== 'waiting_for_login') {
      return;
    }
    const validCode = validatePlayitClaimCode(randomBytes(5).toString('hex'));
    if (validCode === null) {
      return;
    }
    const url = buildPlayitClaimUrl(validCode);
    if (url === null || validatePlayitClaimUrl(url) === null) {
      return;
    }
    state.loginLink = url;
    emitStatus();
    const controller = new AbortController();
    rt.claimAbort = controller;
    void runClaimFlow(rt, validCode, controller);
  }

  async function postClaimJson(
    url: string,
    payload: Record<string, unknown>,
    flowSignal: AbortSignal,
  ): Promise<ClaimPostOutcome> {
    if (flowSignal.aborted) {
      return { kind: 'aborted' };
    }
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, claimRequestTimeoutMs);
    const onFlowAbort = (): void => controller.abort();
    flowSignal.addEventListener('abort', onFlowAbort, { once: true });
    let response: Awaited<ReturnType<typeof fetch>>;
    try {
      response = await fetchImpl(url, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'error',
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timer);
      flowSignal.removeEventListener('abort', onFlowAbort);
      if (flowSignal.aborted) {
        return { kind: 'aborted' };
      }
      if (timedOut || controller.signal.aborted) {
        return { kind: 'transient', code: 'claim_timeout' };
      }
      return { kind: 'transient', code: 'claim_offline' };
    }
    try {
      if (flowSignal.aborted) {
        return { kind: 'aborted' };
      }
      if (response.status !== 200 && response.status !== 400) {
        return { kind: 'failed', code: 'claim_failed' };
      }
      const text = await readLimitedClaimBody(response, MAX_CLAIM_RESPONSE_BYTES);
      if (flowSignal.aborted) {
        return { kind: 'aborted' };
      }
      if (text === null) {
        if (timedOut) {
          return { kind: 'transient', code: 'claim_timeout' };
        }
        return { kind: 'failed', code: 'claim_invalid_data' };
      }
      const envelope = parseClaimEnvelope(text);
      if (envelope === null) {
        return { kind: 'failed', code: 'claim_invalid_data' };
      }
      if (response.status === 400 && envelope.status !== 'fail') {
        return { kind: 'failed', code: 'claim_invalid_data' };
      }
      if (response.status === 200 && envelope.status !== 'success') {
        return { kind: 'failed', code: 'claim_invalid_data' };
      }
      return { kind: 'ok', envelope };
    } finally {
      clearTimeout(timer);
      flowSignal.removeEventListener('abort', onFlowAbort);
    }
  }

  async function claimSetupOnce(
    code: string,
    signal: AbortSignal,
  ): Promise<ClaimSetupOutcome> {
    const outcome = await postClaimJson(
      PLAYIT_CLAIM_SETUP_URL,
      {
        code,
        agent_type: PLAYIT_CLAIM_AGENT_TYPE,
        version: PLAYIT_CLAIM_VERSION,
      },
      signal,
    );
    if (outcome.kind !== 'ok') {
      return outcome;
    }
    const envelope = outcome.envelope;
    if (envelope.status === 'fail') {
      return {
        kind: 'failed',
        code: CLAIM_SETUP_FAIL_CODES.has(envelope.data)
          ? 'claim_failed'
          : 'claim_invalid_data',
      };
    }
    if (typeof envelope.data !== 'string' || !CLAIM_SETUP_STATES.has(envelope.data)) {
      return { kind: 'failed', code: 'claim_invalid_data' };
    }
    if (envelope.data === 'WaitingForUserVisit' || envelope.data === 'WaitingForUser') {
      return { kind: 'wait' };
    }
    if (envelope.data === 'UserAccepted') {
      return { kind: 'accepted' };
    }
    return { kind: 'failed', code: 'claim_rejected' };
  }

  async function claimExchangeOnce(
    code: string,
    signal: AbortSignal,
  ): Promise<ClaimExchangeOutcome> {
    const outcome = await postClaimJson(PLAYIT_CLAIM_EXCHANGE_URL, { code }, signal);
    if (outcome.kind !== 'ok') {
      return outcome;
    }
    const envelope = outcome.envelope;
    if (envelope.status === 'fail') {
      if (envelope.data === 'UserRejected') {
        return { kind: 'failed', code: 'claim_rejected' };
      }
      return {
        kind: 'failed',
        code: CLAIM_EXCHANGE_FAIL_CODES.has(envelope.data)
          ? 'claim_failed'
          : 'claim_invalid_data',
      };
    }
    const data = envelope.data;
    if (!isRecord(data)) {
      return { kind: 'failed', code: 'claim_invalid_data' };
    }
    const keys = Object.keys(data);
    if (keys.length !== 1 || keys[0] !== 'secret_key') {
      return { kind: 'failed', code: 'claim_invalid_data' };
    }
    const secret = data.secret_key;
    if (
      typeof secret !== 'string' ||
      secret.length === 0 ||
      secret.length > MAX_SECRET_KEY_LENGTH ||
      !SECRET_KEY_PATTERN.test(secret)
    ) {
      return { kind: 'failed', code: 'claim_invalid_data' };
    }
    return { kind: 'secret', secret };
  }

  async function runClaimFlow(
    rt: DaemonRuntime,
    code: string,
    controller: AbortController,
  ): Promise<void> {
    const signal = controller.signal;
    const deadline = Date.now() + claimFlowTimeoutMs;
    let pollDelay = claimPollIntervalMs;
    let lastTransient: 'claim_offline' | 'claim_timeout' | null = null;

    const canApply = (): boolean => runtime === rt && !rt.exited && !signal.aborted;
    const setClaimError = (value: NetworkingErrorCode | null): void => {
      if (!canApply()) {
        return;
      }
      if (state.errorCode !== value) {
        state.errorCode = value;
        emitStatus();
      }
    };
    const finish = (value: NetworkingErrorCode | null): void => {
      if (!canApply()) {
        return;
      }
      state.errorCode = value;
      emitStatus();
    };

    try {
      let accepted = false;
      for (;;) {
        if (!canApply()) {
          return;
        }
        const result = await claimSetupOnce(code, signal);
        if (!canApply() || result.kind === 'aborted') {
          return;
        }
        if (result.kind === 'accepted') {
          accepted = true;
          break;
        }
        if (result.kind === 'wait') {
          lastTransient = null;
          setClaimError(null);
        } else if (result.kind === 'transient') {
          lastTransient = result.code;
          setClaimError(result.code);
        } else {
          finish(result.code);
          return;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
          finish(lastTransient ?? 'claim_timeout');
          return;
        }
        await abortableDelay(Math.min(pollDelay, remaining), signal);
        if (signal.aborted) {
          return;
        }
        pollDelay = Math.min(Math.round(pollDelay * 1.5), claimMaxPollIntervalMs);
      }
      if (!accepted) {
        return;
      }

      let secret: string | null = null;
      pollDelay = claimPollIntervalMs;
      for (;;) {
        if (!canApply()) {
          return;
        }
        const result = await claimExchangeOnce(code, signal);
        if (!canApply() || result.kind === 'aborted') {
          return;
        }
        if (result.kind === 'secret') {
          secret = result.secret;
          break;
        }
        if (result.kind === 'transient') {
          lastTransient = result.code;
          setClaimError(result.code);
          const remaining = deadline - Date.now();
          if (remaining <= 0) {
            finish(lastTransient);
            return;
          }
          await abortableDelay(Math.min(pollDelay, remaining), signal);
          if (signal.aborted) {
            return;
          }
          pollDelay = Math.min(Math.round(pollDelay * 1.5), claimMaxPollIntervalMs);
          continue;
        }
        finish(result.code);
        return;
      }
      if (secret === null || !canApply()) {
        return;
      }
      let response: PlayitResponse;
      try {
        response = await sendRequest(rt, { type: 'set_secret', secret }, ipcTimeoutMs);
      } catch {
        if (canApply()) {
          finish('claim_failed');
        }
        return;
      }
      if (!canApply()) {
        return;
      }
      if (response.type !== 'set_secret' || !response.accepted) {
        finish('claim_failed');
        return;
      }
      if (state.errorCode !== null) {
        setClaimError(null);
      }
    } catch {
      if (canApply()) {
        finish('claim_failed');
      }
    } finally {
      if (rt.claimAbort === controller) {
        rt.claimAbort = null;
      }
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
      if (afterSubscribe.phase === 'waiting_for_login') {
        void probeDaemonLoginLink(rt);
        startClaimFlow(rt);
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
    abortClaimFlow(rt);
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
    abortClaimFlow(rt);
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
