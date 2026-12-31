import { PLAYIT_IPC_VERSION } from '../../shared/networking';

// Wire format derived from the official playit-agent source at tag v2.1.1
// (packages/playit-ipc/src/ipc.rs and model.rs, checked 2026-12-24).
// stdio mode: newline-delimited JSON, hello first, then requests/responses and
// events after `subscribe`.

export interface PlayitProtocolInfo {
  ipcVersion: number;
  capabilities: string[];
}

export interface PlayitServiceStatus {
  phase: string;
  version: string;
  hasSecret: boolean;
}

export interface PlayitStats {
  bytesIn: number;
  bytesOut: number;
  activeTcp: number;
  activeUdp: number;
}

export interface PlayitTunnelState {
  id: string;
  displayAddress: string;
  destination: string;
  isDisabled: boolean;
  disabledReason: string | null;
}

export interface PlayitPendingTunnelState {
  id: string;
  statusMessage: string;
}

export interface PlayitAgentState {
  version: string;
  tunnels: PlayitTunnelState[];
  pendingTunnels: PlayitPendingTunnelState[];
  loginLink: string | null;
}

export type PlayitLifecycle =
  | { state: 'waiting_for_secret' }
  | { state: 'has_invalid_secret'; errorCode: string }
  | { state: 'disabled_over_limit'; errorCode: string }
  | { state: 'starting' }
  | { state: 'running'; agent: PlayitAgentState }
  | { state: 'stopping' }
  | { state: 'error'; errorCode: string };

export interface PlayitSnapshot {
  status: PlayitServiceStatus;
  lifecycle: PlayitLifecycle;
  stats: PlayitStats;
}

export type PlayitResponse =
  | { type: 'subscribe'; snapshot: PlayitSnapshot }
  | { type: 'stop'; accepted: boolean }
  | { type: 'set_secret'; accepted: boolean }
  | { type: 'account_login_url'; loginUrl: string }
  | { type: 'error'; errorCode: string };

export type PlayitEvent =
  | { type: 'status'; status: PlayitServiceStatus }
  | { type: 'lifecycle'; lifecycle: PlayitLifecycle }
  | { type: 'stats'; stats: PlayitStats };

export type PlayitIncoming =
  | { kind: 'hello'; protocol: PlayitProtocolInfo }
  | { kind: 'response'; requestId: number; response: PlayitResponse }
  | { kind: 'event'; event: PlayitEvent }
  | { kind: 'ignore' };

export type PlayitRequest =
  | { type: 'subscribe' }
  | { type: 'stop' }
  | { type: 'get_account_login_url' }
  | { type: 'set_secret'; secret: string };

export const PLAYIT_MAX_LINE_LENGTH = 512 * 1024;
const MAX_TUNNELS = 200;
const MAX_PROTOCOL_CAPABILITIES = 32;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function parseBoundedString(value: unknown, maxLength: number): string | null {
  return typeof value === 'string' && value.length <= maxLength ? value : null;
}

function parseProtocolInfo(raw: unknown): PlayitProtocolInfo | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (!isNonNegativeInteger(raw.ipc_version)) {
    return null;
  }
  if (!Array.isArray(raw.capabilities) || raw.capabilities.length > MAX_PROTOCOL_CAPABILITIES) {
    return null;
  }
  const capabilities: string[] = [];
  for (const capability of raw.capabilities) {
    if (typeof capability !== 'string' || capability.length > 128) {
      return null;
    }
    capabilities.push(capability);
  }
  return { ipcVersion: raw.ipc_version, capabilities };
}

function parseServiceErrorCode(raw: unknown): string | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    typeof raw.code !== 'string' ||
    raw.code.length === 0 ||
    raw.code.length > 128 ||
    typeof raw.message !== 'string' ||
    raw.message.length > 4096 ||
    typeof raw.retryable !== 'boolean'
  ) {
    return null;
  }
  // The error message text is deliberately discarded: it is not shown or
  // forwarded to the renderer.
  return raw.code;
}

function parseTunnelState(raw: unknown): PlayitTunnelState | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = parseBoundedString(raw.id, 128);
  const displayAddress = parseBoundedString(raw.display_address, 512);
  const destination = parseBoundedString(raw.destination, 512);
  if (id === null || id.length === 0 || displayAddress === null || destination === null) {
    return null;
  }
  if (typeof raw.is_disabled !== 'boolean') {
    return null;
  }
  let disabledReason: string | null = null;
  if (raw.disabled_reason !== undefined && raw.disabled_reason !== null) {
    disabledReason = parseBoundedString(raw.disabled_reason, 512);
    if (disabledReason === null) {
      return null;
    }
  }
  return {
    id,
    displayAddress,
    destination,
    isDisabled: raw.is_disabled,
    disabledReason,
  };
}

function parsePendingTunnelState(raw: unknown): PlayitPendingTunnelState | null {
  if (!isRecord(raw)) {
    return null;
  }
  const id = parseBoundedString(raw.id, 128);
  const statusMessage = parseBoundedString(raw.status_msg, 512);
  if (id === null || id.length === 0 || statusMessage === null) {
    return null;
  }
  return { id, statusMessage };
}

function parseAgentState(raw: unknown): PlayitAgentState | null {
  if (!isRecord(raw)) {
    return null;
  }
  const version = parseBoundedString(raw.version, 128);
  if (version === null) {
    return null;
  }
  if (!Array.isArray(raw.tunnels) || raw.tunnels.length > MAX_TUNNELS) {
    return null;
  }
  if (!Array.isArray(raw.pending_tunnels) || raw.pending_tunnels.length > MAX_TUNNELS) {
    return null;
  }
  const tunnels: PlayitTunnelState[] = [];
  for (const entry of raw.tunnels) {
    const tunnel = parseTunnelState(entry);
    if (tunnel === null) {
      return null;
    }
    tunnels.push(tunnel);
  }
  const pendingTunnels: PlayitPendingTunnelState[] = [];
  for (const entry of raw.pending_tunnels) {
    const pending = parsePendingTunnelState(entry);
    if (pending === null) {
      return null;
    }
    pendingTunnels.push(pending);
  }
  let loginLink: string | null = null;
  if (raw.login_link !== undefined && raw.login_link !== null) {
    loginLink = parseBoundedString(raw.login_link, 2048);
    if (loginLink === null) {
      return null;
    }
  }
  return { version, tunnels, pendingTunnels, loginLink };
}

function parseLifecycle(raw: unknown): PlayitLifecycle | null {
  if (!isRecord(raw)) {
    return null;
  }
  const state = raw.state;
  if (state === 'waiting_for_secret' || state === 'starting' || state === 'stopping') {
    return { state };
  }
  if (state === 'has_invalid_secret' || state === 'disabled_over_limit' || state === 'error') {
    const errorCode = parseServiceErrorCode(raw.data);
    if (errorCode === null) {
      return null;
    }
    return { state, errorCode };
  }
  if (state === 'running') {
    const agent = parseAgentState(raw.data);
    if (agent === null) {
      return null;
    }
    return { state: 'running', agent };
  }
  return null;
}

const SERVICE_PHASES = new Set([
  'waiting_for_secret',
  'has_invalid_secret',
  'disabled_over_limit',
  'starting',
  'running',
  'stopping',
  'error',
]);

function parseServiceStatus(raw: unknown): PlayitServiceStatus | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (typeof raw.phase !== 'string' || !SERVICE_PHASES.has(raw.phase)) {
    return null;
  }
  const version = parseBoundedString(raw.version, 128);
  if (version === null || typeof raw.has_secret !== 'boolean') {
    return null;
  }
  // socket_path, secret_path, pid and last_error are deliberately not kept.
  return { phase: raw.phase, version, hasSecret: raw.has_secret };
}

function parseStats(raw: unknown): PlayitStats | null {
  if (!isRecord(raw)) {
    return null;
  }
  if (
    !isNonNegativeInteger(raw.bytes_in) ||
    !isNonNegativeInteger(raw.bytes_out) ||
    !isNonNegativeInteger(raw.active_tcp) ||
    !isNonNegativeInteger(raw.active_udp)
  ) {
    return null;
  }
  return {
    bytesIn: raw.bytes_in,
    bytesOut: raw.bytes_out,
    activeTcp: raw.active_tcp,
    activeUdp: raw.active_udp,
  };
}

function parseSnapshot(raw: unknown): PlayitSnapshot | null {
  if (!isRecord(raw)) {
    return null;
  }
  const status = parseServiceStatus(raw.status);
  const lifecycle = parseLifecycle(raw.lifecycle);
  const stats = parseStats(raw.stats);
  if (status === null || lifecycle === null || stats === null) {
    return null;
  }
  return { status, lifecycle, stats };
}

function parseResponse(raw: unknown): PlayitResponse | null {
  if (!isRecord(raw) || typeof raw.type !== 'string' || !isRecord(raw.data)) {
    return null;
  }
  switch (raw.type) {
    case 'subscribe': {
      if (parseProtocolInfo(raw.data.protocol) === null) {
        return null;
      }
      const snapshot = parseSnapshot(raw.data.snapshot);
      if (snapshot === null) {
        return null;
      }
      return { type: 'subscribe', snapshot };
    }
    case 'stop': {
      if (typeof raw.data.accepted !== 'boolean') {
        return null;
      }
      return { type: 'stop', accepted: raw.data.accepted };
    }
    case 'set_secret': {
      if (typeof raw.data.accepted !== 'boolean') {
        return null;
      }
      return { type: 'set_secret', accepted: raw.data.accepted };
    }
    case 'account_login_url': {
      const loginUrl = parseBoundedString(raw.data.login_url, 2048);
      if (loginUrl === null) {
        return null;
      }
      return { type: 'account_login_url', loginUrl };
    }
    case 'error': {
      const errorCode = parseServiceErrorCode(raw.data);
      if (errorCode === null) {
        return null;
      }
      return { type: 'error', errorCode };
    }
    default:
      return null;
  }
}

function parseEvent(raw: unknown): PlayitEvent | { type: 'ignore' } | null {
  if (!isRecord(raw) || typeof raw.type !== 'string') {
    return null;
  }
  switch (raw.type) {
    case 'status': {
      const status = parseServiceStatus(raw.data);
      return status === null ? null : { type: 'status', status };
    }
    case 'lifecycle': {
      const lifecycle = parseLifecycle(raw.data);
      return lifecycle === null ? null : { type: 'lifecycle', lifecycle };
    }
    case 'stats': {
      const stats = parseStats(raw.data);
      return stats === null ? null : { type: 'stats', stats };
    }
    case 'log':
    default:
      // Raw daemon log entries and unknown future event types are ignored.
      return { type: 'ignore' };
  }
}

export function parsePlayitLine(line: string): PlayitIncoming | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || typeof parsed.message_kind !== 'string' || !isRecord(parsed.data)) {
    return null;
  }
  const data = parsed.data;
  switch (parsed.message_kind) {
    case 'hello': {
      const protocol = parseProtocolInfo(data.protocol);
      return protocol === null ? null : { kind: 'hello', protocol };
    }
    case 'response': {
      if (data.ipc_version !== PLAYIT_IPC_VERSION) {
        return null;
      }
      if (!isNonNegativeInteger(data.request_id)) {
        return null;
      }
      const response = parseResponse(data.response);
      return response === null
        ? null
        : { kind: 'response', requestId: data.request_id, response };
    }
    case 'event': {
      if (data.ipc_version !== PLAYIT_IPC_VERSION) {
        return null;
      }
      const event = parseEvent(data.event);
      if (event === null) {
        return null;
      }
      if (event.type === 'ignore') {
        return { kind: 'ignore' };
      }
      return { kind: 'event', event };
    }
    default:
      return null;
  }
}

export function encodePlayitRequest(requestId: number, request: PlayitRequest): string {
  return JSON.stringify({
    ipc_version: PLAYIT_IPC_VERSION,
    request_id: requestId,
    request,
  });
}

export class PlayitLineFramer {
  private buffer = '';
  private overflowed = false;

  push(chunk: string): string[] | null {
    if (this.overflowed) {
      return null;
    }
    this.buffer += chunk;
    const lines: string[] = [];
    for (;;) {
      const newlineIndex = this.buffer.indexOf('\n');
      if (newlineIndex === -1) {
        break;
      }
      let line = this.buffer.slice(0, newlineIndex);
      this.buffer = this.buffer.slice(newlineIndex + 1);
      if (line.endsWith('\r')) {
        line = line.slice(0, -1);
      }
      if (line.length > PLAYIT_MAX_LINE_LENGTH) {
        this.overflowed = true;
        return null;
      }
      lines.push(line);
    }
    if (this.buffer.length > PLAYIT_MAX_LINE_LENGTH) {
      this.overflowed = true;
      return null;
    }
    return lines;
  }
}
