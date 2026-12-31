import { describe, expect, it } from 'vitest';
import {
  PLAYIT_MAX_LINE_LENGTH,
  PlayitLineFramer,
  encodePlayitRequest,
  parsePlayitLine,
} from '../../src/modules/networking/playit-ipc';

const PROTOCOL = { ipc_version: 3, capabilities: ['stream_events'] };

function helloLine(version = 3): string {
  return JSON.stringify({ message_kind: 'hello', data: { protocol: { ipc_version: version, capabilities: [] } } });
}

function responseLine(requestId: number, type: string, data: unknown): string {
  return JSON.stringify({
    message_kind: 'response',
    data: { ipc_version: 3, request_id: requestId, response: { type, data } },
  });
}

function eventLine(type: string, data: unknown, version = 3): string {
  return JSON.stringify({
    message_kind: 'event',
    data: { ipc_version: version, event: { type, data } },
  });
}

function agentState(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    version: '2.1.1',
    tunnels: [
      {
        id: 'tunnel-1',
        display_address: 'mc.example.playit.gg:25565',
        destination: '127.0.0.1:25565',
        is_disabled: false,
        disabled_reason: null,
        certificate: null,
      },
    ],
    pending_tunnels: [{ id: 'pending-1', status_msg: 'connecting' }],
    notices: [],
    account_status: 'verified',
    agent_id: 'agent-1',
    login_link: null,
    start_time: 1,
    ...overrides,
  };
}

function serviceStatus(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    phase: 'running',
    pid: 42,
    uptime_secs: 12,
    version: '2.1.1',
    socket_path: '\\\\.\\pipe\\playit-secret-socket',
    secret_path: 'C:\\Users\\user\\AppData\\Roaming\\CubiDock\\networking\\playit\\playit.toml',
    has_secret: true,
    protocol: PROTOCOL,
    last_error: null,
    ...overrides,
  };
}

function serviceError(): Record<string, unknown> {
  return {
    code: 'invalid_secret',
    message: 'secret file contains private-material',
    retryable: false,
    details: null,
  };
}

describe('Playit IPC v3 protocol', () => {
  it('encodes requests with the exact IPC version envelope', () => {
    expect(encodePlayitRequest(1, { type: 'subscribe' })).toBe(
      '{"ipc_version":3,"request_id":1,"request":{"type":"subscribe"}}',
    );
    expect(encodePlayitRequest(2, { type: 'stop' })).toBe(
      '{"ipc_version":3,"request_id":2,"request":{"type":"stop"}}',
    );
    expect(encodePlayitRequest(3, { type: 'get_account_login_url' })).toBe(
      '{"ipc_version":3,"request_id":3,"request":{"type":"get_account_login_url"}}',
    );
    expect(encodePlayitRequest(4, { type: 'set_secret', secret: 'playit_secret_value' })).toBe(
      '{"ipc_version":3,"request_id":4,"request":{"type":"set_secret","secret":"playit_secret_value"}}',
    );
  });

  it('parses hello frames with any version and rejects malformed frames', () => {
    expect(parsePlayitLine(helloLine(3))).toEqual({
      kind: 'hello',
      protocol: { ipcVersion: 3, capabilities: [] },
    });
    expect(parsePlayitLine(helloLine(2))).toEqual({
      kind: 'hello',
      protocol: { ipcVersion: 2, capabilities: [] },
    });
    expect(parsePlayitLine('not json')).toBeNull();
    expect(parsePlayitLine('{}')).toBeNull();
    expect(parsePlayitLine(JSON.stringify({ message_kind: 'hello', data: {} }))).toBeNull();
    expect(
      parsePlayitLine(JSON.stringify({ message_kind: 'other', data: { protocol: PROTOCOL } })),
    ).toBeNull();
  });

  it('parses subscribe responses and drops paths and secret metadata', () => {
    const line = responseLine(1, 'subscribe', {
      protocol: PROTOCOL,
      snapshot: {
        status: serviceStatus(),
        lifecycle: { state: 'running', data: agentState() },
        stats: { bytes_in: 100, bytes_out: 200, active_tcp: 1, active_udp: 2 },
      },
    });
    const parsed = parsePlayitLine(line);
    expect(parsed).toEqual({
      kind: 'response',
      requestId: 1,
      response: {
        type: 'subscribe',
        snapshot: {
          status: { phase: 'running', version: '2.1.1', hasSecret: true },
          lifecycle: {
            state: 'running',
            agent: {
              version: '2.1.1',
              tunnels: [
                {
                  id: 'tunnel-1',
                  displayAddress: 'mc.example.playit.gg:25565',
                  destination: '127.0.0.1:25565',
                  isDisabled: false,
                  disabledReason: null,
                },
              ],
              pendingTunnels: [{ id: 'pending-1', statusMessage: 'connecting' }],
              loginLink: null,
            },
          },
          stats: { bytesIn: 100, bytesOut: 200, activeTcp: 1, activeUdp: 2 },
        },
      },
    });
    const serialized = JSON.stringify(parsed);
    expect(serialized).not.toContain('secret_path');
    expect(serialized).not.toContain('socket_path');
    expect(serialized).not.toContain('private-material');
    expect(serialized).not.toContain('playit.toml');
  });

  it('parses all lifecycle states and discards service error messages', () => {
    for (const state of ['waiting_for_secret', 'starting', 'stopping']) {
      expect(parsePlayitLine(eventLine('lifecycle', { state }))).toEqual({
        kind: 'event',
        event: { type: 'lifecycle', lifecycle: { state } },
      });
    }
    for (const state of ['has_invalid_secret', 'disabled_over_limit', 'error']) {
      const parsed = parsePlayitLine(eventLine('lifecycle', { state, data: serviceError() }));
      expect(parsed).toEqual({
        kind: 'event',
        event: { type: 'lifecycle', lifecycle: { state, errorCode: 'invalid_secret' } },
      });
      expect(JSON.stringify(parsed)).not.toContain('private-material');
    }
    const running = parsePlayitLine(
      eventLine('lifecycle', {
        state: 'running',
        data: agentState({ login_link: 'https://playit.gg/account/login/code' }),
      }),
    );
    expect(running).toEqual({
      kind: 'event',
      event: {
        type: 'lifecycle',
        lifecycle: {
          state: 'running',
          agent: {
            version: '2.1.1',
            tunnels: [
              {
                id: 'tunnel-1',
                displayAddress: 'mc.example.playit.gg:25565',
                destination: '127.0.0.1:25565',
                isDisabled: false,
                disabledReason: null,
              },
            ],
            pendingTunnels: [{ id: 'pending-1', statusMessage: 'connecting' }],
            loginLink: 'https://playit.gg/account/login/code',
          },
        },
      },
    });
  });

  it('parses status, stats, stop and login URL responses/events', () => {
    expect(parsePlayitLine(eventLine('status', serviceStatus()))).toEqual({
      kind: 'event',
      event: { type: 'status', status: { phase: 'running', version: '2.1.1', hasSecret: true } },
    });
    expect(
      parsePlayitLine(eventLine('stats', { bytes_in: 1, bytes_out: 2, active_tcp: 3, active_udp: 4 })),
    ).toEqual({
      kind: 'event',
      event: { type: 'stats', stats: { bytesIn: 1, bytesOut: 2, activeTcp: 3, activeUdp: 4 } },
    });
    expect(parsePlayitLine(responseLine(2, 'stop', { accepted: true, message: null }))).toEqual({
      kind: 'response',
      requestId: 2,
      response: { type: 'stop', accepted: true },
    });
    expect(
      parsePlayitLine(
        responseLine(3, 'account_login_url', { login_url: 'https://playit.gg/account/login/x' }),
      ),
    ).toEqual({
      kind: 'response',
      requestId: 3,
      response: { type: 'account_login_url', loginUrl: 'https://playit.gg/account/login/x' },
    });
    expect(
      parsePlayitLine(responseLine(4, 'set_secret', { accepted: true, message: null })),
    ).toEqual({
      kind: 'response',
      requestId: 4,
      response: { type: 'set_secret', accepted: true },
    });
    expect(
      parsePlayitLine(responseLine(5, 'set_secret', { accepted: false, message: 'secret_write_failed' })),
    ).toEqual({
      kind: 'response',
      requestId: 5,
      response: { type: 'set_secret', accepted: false },
    });
    expect(parsePlayitLine(responseLine(6, 'error', serviceError()))).toEqual({
      kind: 'response',
      requestId: 6,
      response: { type: 'error', errorCode: 'invalid_secret' },
    });
  });

  it('ignores log events and unknown event types', () => {
    expect(
      parsePlayitLine(
        eventLine('log', {
          level: 'info',
          target: 'agent',
          message: 'raw log line',
          timestamp: 1,
        }),
      ),
    ).toEqual({ kind: 'ignore' });
    expect(parsePlayitLine(eventLine('future_event', { anything: true }))).toEqual({
      kind: 'ignore',
    });
  });

  it('rejects malformed known events, unknown responses and version mismatches', () => {
    expect(
      parsePlayitLine(eventLine('stats', { bytes_in: 'not-a-number', bytes_out: 0, active_tcp: 0, active_udp: 0 })),
    ).toBeNull();
    expect(parsePlayitLine(eventLine('lifecycle', { state: 'unknown_state' }))).toBeNull();
    expect(
      parsePlayitLine(
        eventLine(
          'lifecycle',
          { state: 'running', data: agentState({ tunnels: [{ id: 'x' }] }) },
        ),
      ),
    ).toBeNull();
    expect(parsePlayitLine(responseLine(1, 'future_response', { ok: true }))).toBeNull();
    expect(parsePlayitLine(responseLine(2, 'set_secret', { accepted: 'yes' }))).toBeNull();
    expect(parsePlayitLine(responseLine(3, 'set_secret', {}))).toBeNull();
    expect(
      parsePlayitLine(
        JSON.stringify({
          message_kind: 'response',
          data: { ipc_version: 2, request_id: 1, response: { type: 'stop', data: { accepted: true } } },
        }),
      ),
    ).toBeNull();
    expect(parsePlayitLine(eventLine('status', serviceStatus(), 4))).toBeNull();
  });

  it('frames newline-delimited chunks and rejects oversized lines', () => {
    const framer = new PlayitLineFramer();
    expect(framer.push('{"a":')).toEqual([]);
    expect(framer.push('1}\r\n{"b":2}\n')).toEqual(['{"a":1}', '{"b":2}']);
    expect(framer.push('tail')).toEqual([]);
    expect(framer.push('\n')).toEqual(['tail']);

    const oversized = new PlayitLineFramer();
    expect(oversized.push(`${'x'.repeat(PLAYIT_MAX_LINE_LENGTH + 1)}`)).toBeNull();
    expect(oversized.push('\n')).toBeNull();

    const oversizedLine = new PlayitLineFramer();
    expect(oversizedLine.push(`${'x'.repeat(PLAYIT_MAX_LINE_LENGTH + 1)}\n`)).toBeNull();
  });
});
