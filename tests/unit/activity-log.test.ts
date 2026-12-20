import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createActivityLog,
  validateActivityLogFile,
} from '../../src/modules/logging/activity-log';
import { ACTIVITY_LIMIT } from '../../src/shared/activity';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-activity-'));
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

describe('activity log store', () => {
  it('persists events newest first and survives reloads', async () => {
    const dir = await makeTempDir();
    let tick = 0;
    const log = createActivityLog({
      directory: dir,
      now: () => new Date(Date.UTC(2026, 11, 20, 10, 0, tick++)),
    });
    expect(await log.list()).toEqual([]);
    await log.append({ type: 'server_created', serverId: 's1', serverName: 'Server One' });
    await log.append({
      type: 'backup_created',
      serverId: 's1',
      serverName: 'Server One',
      detail: 'backup-20261220-100000.tar.gz',
    });
    const listed = await log.list();
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatchObject({
      type: 'backup_created',
      serverId: 's1',
      serverName: 'Server One',
      detail: 'backup-20261220-100000.tar.gz',
    });
    expect(listed[1]).toMatchObject({ type: 'server_created', detail: null });
    expect(listed[0]?.timestamp).toBe('2026-12-20T10:00:01.000Z');
    expect(listed[0]?.id).not.toBe(listed[1]?.id);

    const reloaded = createActivityLog({ directory: dir });
    expect(await reloaded.list()).toEqual(listed);
    const raw = JSON.parse(await readFile(path.join(dir, 'activity.json'), 'utf8')) as {
      schemaVersion: number;
      events: unknown[];
    };
    expect(raw.schemaVersion).toBe(1);
    expect(raw.events).toHaveLength(2);
  });

  it('keeps at most 50 events and notifies listeners', async () => {
    const dir = await makeTempDir();
    const observed: number[] = [];
    const log = createActivityLog({
      directory: dir,
      onChange: (events) => observed.push(events.length),
    });
    for (let index = 0; index < 55; index += 1) {
      await log.append({
        type: 'server_started',
        serverId: 's1',
        serverName: 'Server One',
        detail: `event-${String(index)}`,
      });
    }
    const listed = await log.list();
    expect(listed).toHaveLength(ACTIVITY_LIMIT);
    expect(listed[0]?.detail).toBe('event-54');
    expect(listed[ACTIVITY_LIMIT - 1]?.detail).toBe('event-5');
    expect(observed[observed.length - 1]).toBe(50);
    expect(observed[0]).toBe(1);
  });

  it('preserves corrupted or invalid files and recovers with an empty log', async () => {
    const dir = await makeTempDir();
    const filePath = path.join(dir, 'activity.json');
    await writeFile(filePath, '{ not json', 'utf8');
    const log = createActivityLog({ directory: dir, now: () => new Date('2026-12-20T10:00:00.000Z') });
    expect(await log.list()).toEqual([]);
    const entries = await readdir(dir);
    expect(entries.some((name) => name.startsWith('activity.corrupt-'))).toBe(true);
    expect(await readFile(filePath, 'utf8').catch(() => null)).toBeNull();

    // Appending after corruption writes a fresh valid file.
    await log.append({ type: 'server_stopped', serverId: 's1', serverName: 'Server One' });
    expect(await log.list()).toHaveLength(1);

    // Schema-invalid JSON is also treated as corrupt.
    await writeFile(
      filePath,
      JSON.stringify({ schemaVersion: 1, events: [{ type: 'bogus' }] }),
      'utf8',
    );
    expect(await log.list()).toEqual([]);
    const entriesAfter = await readdir(dir);
    expect(entriesAfter.filter((name) => name.startsWith('activity.corrupt-')).length).toBe(2);
  });

  it('serializes concurrent appends and rejects invalid events', async () => {
    const dir = await makeTempDir();
    const log = createActivityLog({ directory: dir });
    await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        log.append({
          type: 'config_saved',
          serverId: 's1',
          serverName: 'Server One',
          detail: `save-${String(index)}`,
        }),
      ),
    );
    const listed = await log.list();
    expect(listed).toHaveLength(10);
    expect(new Set(listed.map((event) => event.detail)).size).toBe(10);
    await expect(
      log.append({
        type: 'bogus' as unknown as 'server_started',
        serverId: 's1',
        serverName: 'Server One',
      }),
    ).rejects.toThrow();
    await expect(
      log.append({ type: 'server_started', serverId: 's1', serverName: '' }),
    ).rejects.toThrow();
    expect(validateActivityLogFile({ schemaVersion: 1, events: [] })).toEqual({
      schemaVersion: 1,
      events: [],
    });
    expect(validateActivityLogFile({ schemaVersion: 2, events: [] })).toBeNull();
  });
});
