import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import {
  SERVER_REGISTRY_SCHEMA_VERSION,
  migrateServerRegistry,
  validateServerRecord,
  type ServerRecord,
  type ServerRecoveryNotice,
  type ServerRegistry,
} from '../../shared/server-registry';

export type { ServerRecoveryNotice } from '../../shared/server-registry';
import type { PathPlatform, ValidationIssue } from '../../shared/settings';

const REGISTRY_FILE_NAME = 'servers.json';

export interface ServerStoreOptions {
  directory: string;
  platform: PathPlatform;
  now?: () => Date;
}

export interface ServerStoreLoadResult {
  registry: ServerRegistry;
  recovery: ServerRecoveryNotice | null;
  registryFilePath: string;
}

export type ServerStoreAddResult =
  | { ok: true; server: ServerRecord; registry: ServerRegistry }
  | {
      ok: false;
      error:
        | { code: 'validation'; issues: ValidationIssue[] }
        | { code: 'duplicate_name' | 'duplicate_directory' | 'duplicate_id' | 'io' };
    };

export type ServerStoreRemoveResult =
  | { ok: true; server: ServerRecord }
  | { ok: false; error: { code: 'not_found' | 'io' } };

export interface ServerStore {
  load(): Promise<ServerStoreLoadResult>;
  list(): Promise<ServerRecord[]>;
  add(record: unknown): Promise<ServerStoreAddResult>;
  remove(serverId: string): Promise<ServerStoreRemoveResult>;
}

function cloneRecord(record: ServerRecord): ServerRecord {
  return { ...record };
}

function cloneRegistry(registry: ServerRegistry): ServerRegistry {
  return {
    schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION,
    servers: registry.servers.map(cloneRecord),
  };
}

function emptyRegistry(): ServerRegistry {
  return { schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION, servers: [] };
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

function formatTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

async function preserveCorruptFile(registryFilePath: string, timestamp: string): Promise<string | null> {
  const directory = path.dirname(registryFilePath);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${String(attempt)}`;
    const candidate = path.join(directory, `servers.corrupt-${timestamp}${suffix}.json`);
    try {
      await copyFile(registryFilePath, candidate, constants.COPYFILE_EXCL);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'ENOENT') {
        return null;
      }
      if (code === 'EEXIST') {
        continue;
      }
      return null;
    }
    await unlink(registryFilePath).catch(() => undefined);
    return candidate;
  }
  return null;
}

export function normalizeDirectory(value: string, platform: PathPlatform): string {
  if (platform === 'win32') {
    return path.win32.resolve(value).toLowerCase();
  }
  // POSIX: strip trailing separators and collapse '.' / '..' segments.
  return path.posix.resolve(value);
}

export function createServerStore(options: ServerStoreOptions): ServerStore {
  const registryFilePath = path.join(options.directory, REGISTRY_FILE_NAME);
  const getNow = options.now ?? ((): Date => new Date());
  let current: ServerRegistry = emptyRegistry();
  let recovery: ServerRecoveryNotice | null = null;
  let loadPromise: Promise<void> | null = null;
  let writeQueue: Promise<void> = Promise.resolve();
  let tempCounter = 0;

  async function handleCorruptFile(): Promise<void> {
    const timestamp = formatTimestamp(getNow());
    const backupPath = await preserveCorruptFile(registryFilePath, timestamp);
    current = emptyRegistry();
    recovery = {
      kind: 'corrupted',
      backupPath,
      registryFilePath,
    };
  }

  async function writeAtomic(registry: ServerRegistry): Promise<boolean> {
    try {
      await mkdir(options.directory, { recursive: true });
    } catch {
      return false;
    }
    tempCounter += 1;
    const tempPath = path.join(
      options.directory,
      `${REGISTRY_FILE_NAME}.tmp-${String(process.pid)}-${String(tempCounter)}-${randomBytes(4).toString('hex')}`,
    );
    let handle: FileHandle | null = null;
    try {
      handle = await open(tempPath, 'wx', 0o600);
      await handle.writeFile(`${JSON.stringify(registry, null, 2)}\n`, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(tempPath, registryFilePath);
      return true;
    } catch {
      if (handle !== null) {
        await handle.close().catch(() => undefined);
      }
      await unlink(tempPath).catch(() => undefined);
      return false;
    }
  }

  async function loadInternal(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(registryFilePath, 'utf8');
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        current = emptyRegistry();
        recovery = null;
        return;
      }
      current = emptyRegistry();
      recovery = {
        kind: 'unreadable',
        backupPath: null,
        registryFilePath,
      };
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      await handleCorruptFile();
      return;
    }

    const checked = migrateServerRegistry(parsed, options.platform);
    if (!checked.ok) {
      await handleCorruptFile();
      return;
    }
    current = checked.value.registry;
    recovery = null;
    if (checked.value.migratedFromV1) {
      // Persist the migrated v2 registry so legacy Java data is preserved on disk.
      // If the write fails, the in-memory v2 registry stays valid and the next write retries.
      await writeAtomic(current);
    }
  }

  async function ensureLoaded(): Promise<void> {
    if (loadPromise === null) {
      loadPromise = loadInternal();
    }
    await loadPromise;
  }

  async function addInternal(record: unknown): Promise<ServerStoreAddResult> {
    await ensureLoaded();
    const checked = validateServerRecord(record, options.platform);
    if (!checked.ok) {
      return { ok: false, error: { code: 'validation', issues: checked.issues } };
    }
    const candidate = checked.value;
    if (current.servers.some((server) => server.id === candidate.id)) {
      return { ok: false, error: { code: 'duplicate_id' } };
    }
    if (
      current.servers.some(
        (server) => server.name.toLowerCase() === candidate.name.toLowerCase(),
      )
    ) {
      return { ok: false, error: { code: 'duplicate_name' } };
    }
    const candidateDir = normalizeDirectory(candidate.directory, options.platform);
    if (
      current.servers.some(
        (server) => normalizeDirectory(server.directory, options.platform) === candidateDir,
      )
    ) {
      return { ok: false, error: { code: 'duplicate_directory' } };
    }
    const next: ServerRegistry = {
      schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION,
      servers: [...current.servers, candidate],
    };
    const written = await writeAtomic(next);
    if (!written) {
      return { ok: false, error: { code: 'io' } };
    }
    current = next;
    return {
      ok: true,
      server: cloneRecord(candidate),
      registry: cloneRegistry(current),
    };
  }

  async function removeInternal(serverId: string): Promise<ServerStoreRemoveResult> {
    await ensureLoaded();
    const removed = current.servers.find((server) => server.id === serverId);
    if (removed === undefined) {
      return { ok: false, error: { code: 'not_found' } };
    }
    const next: ServerRegistry = {
      schemaVersion: SERVER_REGISTRY_SCHEMA_VERSION,
      servers: current.servers.filter((server) => server.id !== serverId),
    };
    const written = await writeAtomic(next);
    if (!written) {
      return { ok: false, error: { code: 'io' } };
    }
    current = next;
    return { ok: true, server: cloneRecord(removed) };
  }

  return {
    async load(): Promise<ServerStoreLoadResult> {
      await ensureLoaded();
      return {
        registry: cloneRegistry(current),
        recovery,
        registryFilePath,
      };
    },
    async list(): Promise<ServerRecord[]> {
      await ensureLoaded();
      return current.servers.map(cloneRecord);
    },
    add(record: unknown): Promise<ServerStoreAddResult> {
      const resultPromise = writeQueue.then(
        () => addInternal(record),
        () => addInternal(record),
      );
      writeQueue = resultPromise.then(
        () => undefined,
        () => undefined,
      );
      return resultPromise;
    },
    remove(serverId: string): Promise<ServerStoreRemoveResult> {
      const resultPromise = writeQueue.then(
        () => removeInternal(serverId),
        () => removeInternal(serverId),
      );
      writeQueue = resultPromise.then(
        () => undefined,
        () => undefined,
      );
      return resultPromise;
    },
  };
}
