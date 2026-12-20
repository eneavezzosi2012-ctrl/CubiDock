import { randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  ACTIVITY_EVENT_TYPES,
  ACTIVITY_LIMIT,
  ACTIVITY_SCHEMA_VERSION,
  type ActivityEvent,
  type ActivityEventType,
  type ActivityLogV1,
} from '../../shared/activity';

export interface ActivityLogOptions {
  directory: string;
  now?: () => Date;
  limit?: number;
  onChange?: (events: ActivityEvent[]) => void;
}

export interface ActivityInput {
  type: ActivityEventType;
  serverId: string | null;
  serverName: string;
  detail?: string | null;
}

export interface ActivityLog {
  list(): Promise<ActivityEvent[]>;
  append(input: ActivityInput): Promise<ActivityEvent[]>;
}

const ACTIVITY_FILE_NAME = 'activity.json';
const EVENT_KEYS = ['id', 'type', 'timestamp', 'serverId', 'serverName', 'detail'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStrictIsoTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && new Date(parsed).toISOString() === value;
}

function validateEvent(value: unknown): ActivityEvent | null {
  if (!isRecord(value)) {
    return null;
  }
  const keys = Object.keys(value);
  if (keys.length !== EVENT_KEYS.length || !EVENT_KEYS.every((key) => keys.includes(key))) {
    return null;
  }
  if (typeof value.id !== 'string' || value.id.length === 0 || value.id.length > 128) {
    return null;
  }
  if (
    typeof value.type !== 'string' ||
    !(ACTIVITY_EVENT_TYPES as readonly string[]).includes(value.type)
  ) {
    return null;
  }
  if (!isStrictIsoTimestamp(value.timestamp)) {
    return null;
  }
  if (
    value.serverId !== null &&
    (typeof value.serverId !== 'string' || value.serverId.length === 0 || value.serverId.length > 128)
  ) {
    return null;
  }
  if (
    typeof value.serverName !== 'string' ||
    value.serverName.length === 0 ||
    value.serverName.length > 256
  ) {
    return null;
  }
  if (
    value.detail !== null &&
    (typeof value.detail !== 'string' || value.detail.length > 512)
  ) {
    return null;
  }
  return {
    id: value.id,
    type: value.type as ActivityEventType,
    timestamp: value.timestamp,
    serverId: value.serverId,
    serverName: value.serverName,
    detail: value.detail,
  };
}

export function validateActivityLogFile(value: unknown): ActivityLogV1 | null {
  if (!isRecord(value)) {
    return null;
  }
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes('schemaVersion') || !keys.includes('events')) {
    return null;
  }
  if (value.schemaVersion !== ACTIVITY_SCHEMA_VERSION) {
    return null;
  }
  if (!Array.isArray(value.events) || value.events.length > ACTIVITY_LIMIT) {
    return null;
  }
  const events: ActivityEvent[] = [];
  for (const item of value.events) {
    const event = validateEvent(item);
    if (event === null) {
      return null;
    }
    events.push(event);
  }
  return { schemaVersion: ACTIVITY_SCHEMA_VERSION, events };
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

function stampOf(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

export function createActivityLog(options: ActivityLogOptions): ActivityLog {
  const filePath = path.join(options.directory, ACTIVITY_FILE_NAME);
  const getNow = options.now ?? (() => new Date());
  const limit = options.limit ?? ACTIVITY_LIMIT;
  let queue: Promise<unknown> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = queue.then(task, task);
    queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function preserveCorruptFile(): Promise<void> {
    const timestamp = stampOf(getNow());
    for (let attempt = 0; attempt < 100; attempt += 1) {
      const suffix = attempt === 0 ? '' : `-${String(attempt)}`;
      const backupPath = path.join(options.directory, `activity.corrupt-${timestamp}${suffix}.json`);
      try {
        // Only move if the backup name is free.
        const handle = await open(backupPath, 'wx', 0o600);
        await handle.close();
        await unlink(backupPath).catch(() => undefined);
      } catch (error) {
        if (errorCode(error) === 'EEXIST') {
          continue;
        }
        return;
      }
      try {
        await rename(filePath, backupPath);
      } catch {
        // Keep the original file untouched if it cannot be moved.
      }
      return;
    }
  }

  async function loadEvents(): Promise<ActivityEvent[]> {
    let text: string;
    try {
      text = await readFile(filePath, 'utf8');
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        return [];
      }
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      await preserveCorruptFile();
      return [];
    }
    const validated = validateActivityLogFile(parsed);
    if (validated === null) {
      await preserveCorruptFile();
      return [];
    }
    return validated.events;
  }

  async function writeEvents(events: ActivityEvent[]): Promise<void> {
    await mkdir(options.directory, { recursive: true });
    const content = `${JSON.stringify({ schemaVersion: ACTIVITY_SCHEMA_VERSION, events }, null, 2)}\n`;
    const tempPath = path.join(
      options.directory,
      `.activity.tmp-${String(process.pid)}-${randomBytes(4).toString('hex')}`,
    );
    let handle: Awaited<ReturnType<typeof open>> | null = null;
    try {
      handle = await open(tempPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
      await handle.writeFile(content, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(tempPath, filePath);
    } catch (error) {
      if (handle !== null) {
        await handle.close().catch(() => undefined);
      }
      await unlink(tempPath).catch(() => undefined);
      throw error;
    }
  }

  function validateInput(input: ActivityInput): ActivityEvent {
    const event = validateEvent({
      id: randomUUID(),
      type: input.type,
      timestamp: getNow().toISOString(),
      serverId: input.serverId,
      serverName: input.serverName,
      detail: input.detail ?? null,
    });
    if (event === null) {
      throw new Error('Invalid activity event');
    }
    return event;
  }

  return {
    list(): Promise<ActivityEvent[]> {
      return enqueue(() => loadEvents());
    },
    append(input: ActivityInput): Promise<ActivityEvent[]> {
      return enqueue(async () => {
        const event = validateInput(input);
        const existing = await loadEvents();
        const events = [event, ...existing].slice(0, limit);
        await writeEvents(events);
        if (options.onChange !== undefined) {
          try {
            options.onChange(events);
          } catch {
            // Listener failures must not break event recording.
          }
        }
        return events;
      });
    },
  };
}
