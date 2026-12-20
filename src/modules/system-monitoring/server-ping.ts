import net from 'node:net';
import { PLAYER_PING_MAX_RESPONSE_BYTES, PLAYER_PING_TIMEOUT_MS } from '../../shared/monitoring';

export interface PlayerPingResult {
  online: number;
  max: number;
}

const PROTOCOL_VERSION = 47;

export function encodeVarInt(value: number): Buffer {
  let remaining = value >>> 0;
  const bytes: number[] = [];
  do {
    let byte = remaining & 0x7f;
    remaining >>>= 7;
    if (remaining !== 0) {
      byte |= 0x80;
    }
    bytes.push(byte);
  } while (remaining !== 0);
  return Buffer.from(bytes);
}

export function buildHandshakePacket(host: string, port: number): Buffer {
  const hostBytes = Buffer.from(host, 'utf8');
  const payload = Buffer.concat([
    encodeVarInt(0x00),
    encodeVarInt(PROTOCOL_VERSION),
    encodeVarInt(hostBytes.length),
    hostBytes,
    Buffer.from([(port >> 8) & 0xff, port & 0xff]),
    encodeVarInt(1),
  ]);
  return Buffer.concat([encodeVarInt(payload.length), payload]);
}

export function buildStatusRequestPacket(): Buffer {
  return Buffer.from([0x01, 0x00]);
}

export function decodeVarInt(
  buffer: Buffer,
  offset: number,
): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let position = offset;
  while (position < buffer.length && shift <= 28) {
    const byte = buffer[position] as number;
    position += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, next: position };
    }
    shift += 7;
  }
  return null;
}

export function parseStatusJson(jsonText: string): PlayerPingResult | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const players = (parsed as { players?: unknown }).players;
  if (typeof players !== 'object' || players === null || Array.isArray(players)) {
    return null;
  }
  const online = (players as { online?: unknown }).online;
  const max = (players as { max?: unknown }).max;
  if (
    typeof online !== 'number' ||
    !Number.isSafeInteger(online) ||
    online < 0 ||
    online > 1_000_000
  ) {
    return null;
  }
  if (typeof max !== 'number' || !Number.isSafeInteger(max) || max < 0 || max > 1_000_000) {
    return null;
  }
  return { online, max };
}

export type StatusParseResult =
  | { state: 'incomplete' }
  | { state: 'invalid' }
  | { state: 'ok'; result: PlayerPingResult };

export function parseStatusResponse(buffer: Buffer): StatusParseResult {
  const lengthField = decodeVarInt(buffer, 0);
  if (lengthField === null) {
    return buffer.length > 5 ? { state: 'invalid' } : { state: 'incomplete' };
  }
  if (lengthField.value <= 0 || lengthField.value > PLAYER_PING_MAX_RESPONSE_BYTES) {
    return { state: 'invalid' };
  }
  const totalLength = lengthField.next + lengthField.value;
  if (buffer.length < totalLength) {
    return { state: 'incomplete' };
  }
  if (buffer.length > totalLength) {
    return { state: 'invalid' };
  }
  const body = buffer.subarray(lengthField.next, totalLength);
  const packetId = decodeVarInt(body, 0);
  if (packetId === null || packetId.value !== 0) {
    return { state: 'invalid' };
  }
  const jsonLength = decodeVarInt(body, packetId.next);
  if (jsonLength === null) {
    return { state: 'invalid' };
  }
  if (jsonLength.value > PLAYER_PING_MAX_RESPONSE_BYTES) {
    return { state: 'invalid' };
  }
  const jsonStart = jsonLength.next;
  const jsonEnd = jsonStart + jsonLength.value;
  if (jsonEnd !== body.length) {
    return { state: 'invalid' };
  }
  let jsonText: string;
  try {
    jsonText = new TextDecoder('utf-8', { fatal: true }).decode(body.subarray(jsonStart, jsonEnd));
  } catch {
    return { state: 'invalid' };
  }
  const result = parseStatusJson(jsonText);
  if (result === null) {
    return { state: 'invalid' };
  }
  return { state: 'ok', result };
}

export async function pingServerPlayers(options: {
  port: number;
  host?: string;
  timeoutMs?: number;
}): Promise<PlayerPingResult | null> {
  const port = options.port;
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    return null;
  }
  const host = options.host ?? '127.0.0.1';
  const timeoutMs = options.timeoutMs ?? PLAYER_PING_TIMEOUT_MS;

  return new Promise<PlayerPingResult | null>((resolve) => {
    let settled = false;
    let received = Buffer.alloc(0);
    const socket = net.createConnection({ host, port });
    const timer = setTimeout(() => finish(null), timeoutMs);

    function finish(result: PlayerPingResult | null): void {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      socket.removeAllListeners();
      socket.destroy();
      resolve(result);
    }

    socket.on('connect', () => {
      try {
        socket.write(Buffer.concat([buildHandshakePacket(host, port), buildStatusRequestPacket()]));
      } catch {
        finish(null);
      }
    });
    socket.on('data', (chunk: Buffer) => {
      received = Buffer.concat([received, chunk]);
      if (received.length > PLAYER_PING_MAX_RESPONSE_BYTES + 10) {
        finish(null);
        return;
      }
      const parsed = parseStatusResponse(received);
      if (parsed.state === 'ok') {
        finish(parsed.result);
      } else if (parsed.state === 'invalid') {
        finish(null);
      }
    });
    socket.on('error', () => finish(null));
    socket.on('close', () => finish(null));
  });
}
