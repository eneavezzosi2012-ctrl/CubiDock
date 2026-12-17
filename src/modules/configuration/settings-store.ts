import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { copyFile, mkdir, open, readFile, rename, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import {
  createDefaultSettings,
  validateSettings,
  validateSettingsPatch,
  type DirectoryDefaults,
  type PathPlatform,
  type RecoveryNotice,
  type SettingsPatch,
  type SettingsV1,
  type ValidationIssue,
} from '../../shared/settings';

export interface SettingsStoreOptions {
  directory: string;
  defaults: DirectoryDefaults;
  platform: PathPlatform;
  now?: () => Date;
}

export interface SettingsLoadResult {
  settings: SettingsV1;
  recovery: RecoveryNotice | null;
  settingsFilePath: string;
}

export type SettingsUpdateResult =
  | { ok: true; settings: SettingsV1 }
  | {
      ok: false;
      error: { code: 'validation'; issues: ValidationIssue[] } | { code: 'io' };
    };

export interface SettingsStore {
  load(): Promise<SettingsLoadResult>;
  update(patch: unknown): Promise<SettingsUpdateResult>;
}

const SETTINGS_FILE_NAME = 'settings.json';

function cloneSettings(settings: SettingsV1): SettingsV1 {
  return { ...settings, ram: { ...settings.ram } };
}

function errorCode(error: unknown): string | undefined {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code?: unknown }).code)
    : undefined;
}

function formatTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

async function preserveCorruptFile(settingsFilePath: string, timestamp: string): Promise<string | null> {
  const directory = path.dirname(settingsFilePath);
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const suffix = attempt === 0 ? '' : `-${String(attempt)}`;
    const candidate = path.join(directory, `settings.corrupt-${timestamp}${suffix}.json`);
    try {
      await copyFile(settingsFilePath, candidate, constants.COPYFILE_EXCL);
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
    await unlink(settingsFilePath).catch(() => undefined);
    return candidate;
  }
  return null;
}

export function createSettingsStore(options: SettingsStoreOptions): SettingsStore {
  const settingsFilePath = path.join(options.directory, SETTINGS_FILE_NAME);
  const getNow = options.now ?? ((): Date => new Date());
  let current = createDefaultSettings(options.defaults);
  let recovery: RecoveryNotice | null = null;
  let loadPromise: Promise<void> | null = null;
  let writeQueue: Promise<void> = Promise.resolve();
  let tempCounter = 0;

  async function handleCorruptFile(): Promise<void> {
    const timestamp = formatTimestamp(getNow());
    const backupPath = await preserveCorruptFile(settingsFilePath, timestamp);
    current = createDefaultSettings(options.defaults);
    recovery = {
      kind: 'corrupted',
      backupPath,
      settingsFilePath,
    };
  }

  async function loadInternal(): Promise<void> {
    let raw: string;
    try {
      raw = await readFile(settingsFilePath, 'utf8');
    } catch (error) {
      if (errorCode(error) === 'ENOENT') {
        current = createDefaultSettings(options.defaults);
        recovery = null;
        return;
      }
      current = createDefaultSettings(options.defaults);
      recovery = {
        kind: 'unreadable',
        backupPath: null,
        settingsFilePath,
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

    const checked = validateSettings(parsed, options.platform);
    if (!checked.ok) {
      await handleCorruptFile();
      return;
    }

    current = checked.value;
    recovery = null;
  }

  async function ensureLoaded(): Promise<void> {
    if (loadPromise === null) {
      loadPromise = loadInternal();
    }
    await loadPromise;
  }

  function mergePatch(base: SettingsV1, patch: SettingsPatch): SettingsV1 {
    return {
      schemaVersion: 1,
      theme: patch.theme ?? base.theme,
      defaultServerDirectory: patch.defaultServerDirectory ?? base.defaultServerDirectory,
      downloadDirectory: patch.downloadDirectory ?? base.downloadDirectory,
      ram: patch.ram ?? { ...base.ram },
      notifications: patch.notifications ?? base.notifications,
      logRetentionDays: patch.logRetentionDays ?? base.logRetentionDays,
      language: patch.language ?? base.language,
    };
  }

  async function writeAtomic(settings: SettingsV1): Promise<boolean> {
    try {
      await mkdir(options.directory, { recursive: true });
    } catch {
      return false;
    }
    tempCounter += 1;
    const tempPath = path.join(
      options.directory,
      `${SETTINGS_FILE_NAME}.tmp-${String(process.pid)}-${String(tempCounter)}-${randomBytes(4).toString('hex')}`,
    );
    let handle: FileHandle | null = null;
    try {
      handle = await open(tempPath, 'wx', 0o600);
      await handle.writeFile(`${JSON.stringify(settings, null, 2)}\n`, 'utf8');
      await handle.sync();
      await handle.close();
      handle = null;
      await rename(tempPath, settingsFilePath);
      return true;
    } catch {
      if (handle !== null) {
        await handle.close().catch(() => undefined);
      }
      await unlink(tempPath).catch(() => undefined);
      return false;
    }
  }

  async function updateInternal(patch: unknown): Promise<SettingsUpdateResult> {
    await ensureLoaded();
    const patchResult = validateSettingsPatch(patch, options.platform);
    if (!patchResult.ok) {
      return { ok: false, error: { code: 'validation', issues: patchResult.issues } };
    }
    const merged = mergePatch(current, patchResult.value);
    const fullResult = validateSettings(merged, options.platform);
    if (!fullResult.ok) {
      return { ok: false, error: { code: 'validation', issues: fullResult.issues } };
    }
    const written = await writeAtomic(fullResult.value);
    if (!written) {
      return { ok: false, error: { code: 'io' } };
    }
    current = fullResult.value;
    return { ok: true, settings: cloneSettings(current) };
  }

  return {
    async load(): Promise<SettingsLoadResult> {
      await ensureLoaded();
      return {
        settings: cloneSettings(current),
        recovery,
        settingsFilePath,
      };
    },
    update(patch: unknown): Promise<SettingsUpdateResult> {
      const resultPromise = writeQueue.then(
        () => updateInternal(patch),
        () => updateInternal(patch),
      );
      writeQueue = resultPromise.then(
        () => undefined,
        () => undefined,
      );
      return resultPromise;
    },
  };
}
