import { describe, expect, it } from 'vitest';
import {
  createConsoleHub,
  exportDefaultFileName,
} from '../../src/modules/logging/console-hub';
import type { ConsoleLine } from '../../src/shared/server-console';

const SERVER_A = '123e4567-e89b-12d3-a456-426614174000';
const SERVER_B = '223e4567-e89b-12d3-a456-426614174000';

describe('console hub', () => {
  it('keeps per-server buffers with sequence numbers, timestamps and streams', () => {
    let tick = 0;
    const hub = createConsoleHub({
      now: () => new Date(2026, 11, 18, 9, 5, 7 + tick++),
    });
    const first = hub.append(SERVER_A, 'stdout', 'A line one');
    const second = hub.append(SERVER_A, 'stderr', 'A error');
    const other = hub.append(SERVER_B, 'system', 'B system line');

    expect(first).toEqual({
      serverId: SERVER_A,
      seq: 1,
      timestamp: new Date(2026, 11, 18, 9, 5, 7).toISOString(),
      stream: 'stdout',
      text: 'A line one',
    });
    expect(second.seq).toBe(2);
    expect(second.stream).toBe('stderr');
    expect(other).toMatchObject({ serverId: SERVER_B, seq: 1, stream: 'system' });
    expect(hub.history(SERVER_A).map((line) => line.text)).toEqual(['A line one', 'A error']);
    expect(hub.history(SERVER_B).map((line) => line.text)).toEqual(['B system line']);
    expect(hub.history('missing')).toEqual([]);
  });

  it('bounds the ring buffer and keeps increasing sequence numbers', () => {
    const hub = createConsoleHub({ maxLines: 3 });
    for (let index = 1; index <= 5; index += 1) {
      hub.append(SERVER_A, 'stdout', `line ${String(index)}`);
    }
    const history = hub.history(SERVER_A);
    expect(history.map((line) => line.text)).toEqual(['line 3', 'line 4', 'line 5']);
    expect(history.map((line) => line.seq)).toEqual([3, 4, 5]);
  });

  it('returns copies of history and notifies subscribers', () => {
    const received: ConsoleLine[] = [];
    const hub = createConsoleHub({ onLine: (line) => received.push(line) });
    hub.append(SERVER_A, 'stdout', 'hello');
    const history = hub.history(SERVER_A);
    history.length = 0;
    expect(hub.history(SERVER_A)).toHaveLength(1);
    expect(received).toHaveLength(1);
    expect(received[0]?.text).toBe('hello');
  });

  it('forgets a server buffer and resets everything', () => {
    const hub = createConsoleHub();
    hub.append(SERVER_A, 'stdout', 'a');
    hub.append(SERVER_B, 'stdout', 'b');
    hub.forget(SERVER_A);
    expect(hub.history(SERVER_A)).toEqual([]);
    expect(hub.history(SERVER_B)).toHaveLength(1);
    hub.reset();
    expect(hub.history(SERVER_B)).toEqual([]);
  });

  it('builds timestamped export content', () => {
    const timestamp = new Date(2026, 11, 18, 9, 5, 7).toISOString();
    const hub = createConsoleHub({ now: () => new Date(timestamp) });
    expect(hub.buildExport(SERVER_A)).toBe('');
    hub.append(SERVER_A, 'stdout', 'Done (1.2s)!');
    hub.append(SERVER_A, 'stderr', 'ERROR something failed');
    hub.append(SERVER_A, 'system', 'Server stopped.');
    expect(hub.buildExport(SERVER_A)).toBe(
      '[09:05:07] Done (1.2s)!\n[09:05:07] ERROR something failed\n[09:05:07] Server stopped.\n',
    );
  });

  it('creates safe default export file names', () => {
    const date = new Date(2026, 11, 18, 9, 5, 7);
    expect(exportDefaultFileName('My Server!', date)).toBe('my-server-console-20261218-090507.log');
    expect(exportDefaultFileName('///', date)).toBe('server-console-20261218-090507.log');
    expect(exportDefaultFileName('Con', date)).toBe('con-console-20261218-090507.log');
  });
});
