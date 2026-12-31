export const NETWORKING_PROVIDER_IDS = ['playit'] as const;
export type NetworkingProviderId = (typeof NETWORKING_PROVIDER_IDS)[number];

export const PLAYIT_PROVIDER_ID: NetworkingProviderId = 'playit';
export const PLAYIT_IPC_VERSION = 3;
export const PLAYIT_SECRET_FILE_NAME = 'playit.toml';
export const PLAYIT_LOG_FILE_NAME = 'playitd.log';
export const PLAYIT_BINARY_RECORD_FILE_NAME = 'binary.json';
export const PLAYIT_BINARY_SCHEMA_VERSION = 1 as const;
export const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;
export const PLAYIT_CLAIM_CODE_PATTERN = /^[0-9a-f]{10}$/;
export const PLAYIT_CLAIM_URL_PATTERN = /^\/claim\/[0-9a-f]{10}$/;
export const PLAYIT_CLAIM_URL_PREFIX = 'https://playit.gg/claim/';
export const NETWORKING_CONFIGURE_BINARY_KEYS = [
  'providerId',
  'binaryPath',
  'expectedSha256',
] as const;

export type NetworkingPhase =
  | 'guided_only'
  | 'unconfigured'
  | 'stopped'
  | 'starting'
  | 'waiting_for_login'
  | 'invalid_secret'
  | 'over_limit'
  | 'running'
  | 'stopping'
  | 'error';

export type NetworkingErrorCode =
  | 'forbidden'
  | 'validation'
  | 'not_supported'
  | 'platform_unsupported'
  | 'not_configured'
  | 'binary_missing'
  | 'binary_not_regular'
  | 'binary_hash_mismatch'
  | 'wrong_binary'
  | 'io'
  | 'already_running'
  | 'not_running'
  | 'spawn_failed'
  | 'ipc_version_mismatch'
  | 'protocol_error'
  | 'daemon_error'
  | 'timeout'
  | 'claim_offline'
  | 'claim_timeout'
  | 'claim_rejected'
  | 'claim_invalid_data'
  | 'claim_failed';

export interface NetworkingTunnelInfo {
  id: string;
  displayAddress: string;
  destination: string;
  isDisabled: boolean;
  disabledReason: string | null;
}

export interface NetworkingPendingTunnelInfo {
  id: string;
  statusMessage: string;
}

export interface NetworkingStats {
  bytesIn: number;
  bytesOut: number;
  activeTcp: number;
  activeUdp: number;
}

export interface NetworkingStatusSnapshot {
  providerId: NetworkingProviderId;
  managedSupported: boolean;
  configured: boolean;
  binaryPath: string | null;
  binarySha256: string | null;
  expectedSha256: string | null;
  phase: NetworkingPhase;
  daemonVersion: string | null;
  loginLink: string | null;
  tunnels: NetworkingTunnelInfo[];
  pendingTunnels: NetworkingPendingTunnelInfo[];
  stats: NetworkingStats | null;
  errorCode: NetworkingErrorCode | null;
}

export interface NetworkingConnectionInfo {
  tunnels: NetworkingTunnelInfo[];
  pendingTunnels: NetworkingPendingTunnelInfo[];
  stats: NetworkingStats | null;
}

export type NetworkingResult =
  | { ok: true; status: NetworkingStatusSnapshot }
  | { ok: false; error: { code: NetworkingErrorCode } };

export type NetworkingStatusResult = NetworkingResult;

export type NetworkingConnectionInfoResult =
  | { ok: true; info: NetworkingConnectionInfo }
  | { ok: false; error: { code: NetworkingErrorCode } };

export type NetworkingOpenLoginResult =
  | { ok: true }
  | { ok: false; error: { code: 'forbidden' | 'validation' | 'not_available' | 'failed' } };

export interface NetworkingConfigureBinaryRequest {
  providerId: NetworkingProviderId;
  binaryPath: string;
  expectedSha256?: string | null;
}

export interface PlayitBinaryRecordV1 {
  schemaVersion: 1;
  binaryPath: string;
  binarySha256: string;
  expectedSha256: string | null;
}

export function isNetworkingProviderId(value: unknown): value is NetworkingProviderId {
  return value === 'playit';
}

/**
 * Rejects well-known Playit CLI/GUI executable names. The managed agent needs
 * the official `playitd-*` daemon; renamed or other files are still allowed.
 */
export function isKnownWrongPlayitBinaryName(binaryPath: string): boolean {
  const fileName = binaryPath.replace(/\\/g, '/').split('/').pop() ?? '';
  return /^(?:playit-windows-|playit-gui-windows-|playitd-tray-windows-)/i.test(fileName);
}

export function normalizeSha256Hex(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value.trim().toLowerCase();
  return SHA256_HEX_PATTERN.test(normalized) ? normalized : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function validatePlayitBinaryRecord(value: unknown): PlayitBinaryRecordV1 | null {
  if (!isRecord(value)) {
    return null;
  }
  const keys = Object.keys(value);
  if (
    keys.length !== 4 ||
    !['schemaVersion', 'binaryPath', 'binarySha256', 'expectedSha256'].every((key) =>
      keys.includes(key),
    )
  ) {
    return null;
  }
  if (value.schemaVersion !== PLAYIT_BINARY_SCHEMA_VERSION) {
    return null;
  }
  if (
    typeof value.binaryPath !== 'string' ||
    value.binaryPath.length === 0 ||
    value.binaryPath.length > 1024
  ) {
    return null;
  }
  const binarySha256 = normalizeSha256Hex(value.binarySha256);
  if (binarySha256 === null) {
    return null;
  }
  let expectedSha256: string | null = null;
  if (value.expectedSha256 !== null) {
    expectedSha256 = normalizeSha256Hex(value.expectedSha256);
    if (expectedSha256 === null) {
      return null;
    }
  }
  return {
    schemaVersion: PLAYIT_BINARY_SCHEMA_VERSION,
    binaryPath: value.binaryPath,
    binarySha256,
    expectedSha256,
  };
}

/**
 * Accepts only HTTPS login links on the official playit.gg hosts with no
 * embedded credentials or custom port.
 */
export function validatePlayitLoginUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2048) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') {
    return null;
  }
  if (parsed.hostname !== 'playit.gg' && parsed.hostname !== 'www.playit.gg') {
    return null;
  }
  return parsed.href;
}

/** Accepts only a 10-character lowercase hex Playit claim code (5 bytes). */
export function validatePlayitClaimCode(value: unknown): string | null {
  if (typeof value !== 'string' || value.length !== 10) {
    return null;
  }
  return PLAYIT_CLAIM_CODE_PATTERN.test(value) ? value : null;
}

/**
 * Accepts only the exact official claim URL
 * https://playit.gg/claim/<10 lowercase hex>, with no credentials, port,
 * query or fragment and a short length cap.
 */
export function validatePlayitClaimUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') {
    return null;
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') {
    return null;
  }
  if (parsed.hostname !== 'playit.gg') {
    return null;
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    return null;
  }
  if (!PLAYIT_CLAIM_URL_PATTERN.test(parsed.pathname)) {
    return null;
  }
  return parsed.href;
}

export function buildPlayitClaimUrl(code: unknown): string | null {
  const validCode = validatePlayitClaimCode(code);
  if (validCode === null) {
    return null;
  }
  return validatePlayitClaimUrl(`${PLAYIT_CLAIM_URL_PREFIX}${validCode}`);
}
