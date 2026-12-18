import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  checkJavaCompatibility,
  type JavaRuntimeCandidate,
} from '../../shared/java';
import type { ServerRecordV1 } from '../../shared/server-registry';
import type { InstallProgress, InstallServerResult } from '../../shared/server-runtime';
import {
  buildServerProperties,
  validateServerConfigInput,
  validateVersionId,
  type ServerConfigInput,
} from '../../shared/servers';
import {
  isAbsolutePathForPlatform,
  type PathPlatform,
  type SettingsV1,
  type ValidationIssue,
} from '../../shared/settings';
import { validateJavaExecutable, type JavaValidationResult } from '../java-runtime/detection';
import { downloadServerJar, type DownloadFetchLike } from './download';
import {
  fetchVersionDetails,
  fetchVersionManifest,
  type MetadataClientOptions,
  type MinecraftVersionDetails,
} from './mojang-metadata';
import { normalizeDirectory, type ServerStore } from './server-store';

export const EULA_FILE_CONTENT =
  '#By changing the setting below to TRUE you are indicating your agreement to our EULA (https://aka.ms/MinecraftEULA).\neula=true\n';

export type {
  DownloadErrorCode,
  InstallError,
  InstallErrorCode,
  InstallProgress,
  InstallServerResult,
} from '../../shared/server-runtime';

export interface InstallServerOptions {
  config: unknown;
  versionId: unknown;
  javaExecutablePath: unknown;
  eulaAccepted: unknown;
  platform: PathPlatform;
  serverStore: ServerStore;
  settings: SettingsV1;
  metadataOptions?: MetadataClientOptions;
  downloadOptions?: {
    fetchFn?: DownloadFetchLike;
    allowedUrl?: (url: string) => boolean;
    timeoutMs?: number;
  };
  validateJava?: (executablePath: string, platform: PathPlatform) => Promise<JavaValidationResult>;
  onProgress?: (progress: InstallProgress) => void;
  signal?: AbortSignal;
  now?: () => Date;
  idGenerator?: () => string;
}

interface TargetDirectoryState {
  createdDirs: string[];
  preexisting: boolean;
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

async function prepareTargetDirectory(
  directory: string,
): Promise<{ ok: true; state: TargetDirectoryState } | { ok: false; code: 'directory_not_empty' | 'directory_io' }> {
  try {
    const info = await stat(directory);
    if (!info.isDirectory()) {
      return { ok: false, code: 'directory_not_empty' };
    }
    const entries = await readdir(directory);
    if (entries.length > 0) {
      return { ok: false, code: 'directory_not_empty' };
    }
    return { ok: true, state: { createdDirs: [], preexisting: true } };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : '';
    if (code !== 'ENOENT') {
      return { ok: false, code: 'directory_io' };
    }
  }

  const createdDirs: string[] = [];
  let cursor = directory;
  for (;;) {
    if (await pathExists(cursor)) {
      break;
    }
    createdDirs.push(cursor);
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      break;
    }
    cursor = parent;
  }
  try {
    await mkdir(directory, { recursive: true });
  } catch {
    await cleanupCreatedDirs(createdDirs);
    return { ok: false, code: 'directory_io' };
  }
  return { ok: true, state: { createdDirs, preexisting: false } };
}

async function cleanupCreatedDirs(createdDirs: string[]): Promise<void> {
  for (const dir of createdDirs) {
    await rmdir(dir).catch(() => undefined);
  }
}

async function cleanupInstall(
  directory: string,
  state: TargetDirectoryState,
  writtenFiles: string[],
): Promise<void> {
  for (const file of writtenFiles) {
    await unlink(file).catch(() => undefined);
  }
  await unlink(`${path.join(directory, 'server.jar')}.part`).catch(() => undefined);
  if (!state.preexisting) {
    await cleanupCreatedDirs(state.createdDirs);
  }
}

export async function installServer(options: InstallServerOptions): Promise<InstallServerResult> {
  if (options.eulaAccepted !== true) {
    return { ok: false, error: { code: 'eula_required' } };
  }
  const configResult = validateServerConfigInput(options.config, options.platform);
  if (!configResult.ok) {
    return { ok: false, error: { code: 'validation', issues: configResult.issues } };
  }
  const config: ServerConfigInput = configResult.value;
  const versionIssues: ValidationIssue[] = [];
  const versionId = validateVersionId(options.versionId, 'versionId', versionIssues);
  if (versionId === null) {
    return { ok: false, error: { code: 'validation', issues: versionIssues } };
  }
  if (
    typeof options.javaExecutablePath !== 'string' ||
    !isAbsolutePathForPlatform(options.javaExecutablePath, options.platform)
  ) {
    return { ok: false, error: { code: 'java_invalid' } };
  }

  const existingServers = await options.serverStore.list();
  if (existingServers.some((server) => server.name.toLowerCase() === config.name.toLowerCase())) {
    return { ok: false, error: { code: 'duplicate_name' } };
  }
  const normalizedDirectory = normalizeDirectory(config.directory, options.platform);
  if (
    existingServers.some(
      (server) => normalizeDirectory(server.directory, options.platform) === normalizedDirectory,
    )
  ) {
    return { ok: false, error: { code: 'duplicate_directory' } };
  }

  options.onProgress?.({ phase: 'metadata' });
  const manifest = await fetchVersionManifest(options.metadataOptions);
  if (!manifest.ok) {
    return {
      ok: false,
      error: { code: 'metadata', metadataCode: manifest.error.code },
    };
  }
  const version = manifest.value.versions.find((item) => item.id === versionId);
  if (version === undefined) {
    return { ok: false, error: { code: 'validation', issues: [{ path: 'versionId', code: 'invalid_value' }] } };
  }
  const detailsResult = await fetchVersionDetails(version, options.metadataOptions);
  if (!detailsResult.ok) {
    return {
      ok: false,
      error: { code: 'metadata', metadataCode: detailsResult.error.code },
    };
  }
  const details: MinecraftVersionDetails = detailsResult.value;

  const validateJava =
    options.validateJava ??
    ((executablePath: string, platform: PathPlatform) =>
      validateJavaExecutable(executablePath, platform));
  const javaResult = await validateJava(options.javaExecutablePath, options.platform);
  if (!javaResult.ok) {
    return { ok: false, error: { code: 'java_invalid' } };
  }
  const runtime: JavaRuntimeCandidate = javaResult.runtime;
  if (
    details.requiredJavaMajor !== null &&
    checkJavaCompatibility(runtime.major, details.requiredJavaMajor) === 'incompatible'
  ) {
    return { ok: false, error: { code: 'java_incompatible' } };
  }

  const prepared = await prepareTargetDirectory(config.directory);
  if (!prepared.ok) {
    return { ok: false, error: { code: prepared.code } };
  }
  const state = prepared.state;
  const writtenFiles: string[] = [];
  const serverJarPath = path.join(config.directory, 'server.jar');
  const propertiesPath = path.join(config.directory, 'server.properties');
  const eulaPath = path.join(config.directory, 'eula.txt');

  const download = await downloadServerJar({
    url: details.serverDownload.url,
    sha1: details.serverDownload.sha1,
    size: details.serverDownload.size,
    destinationPath: serverJarPath,
    fetchFn: options.downloadOptions?.fetchFn,
    allowedUrl: options.downloadOptions?.allowedUrl,
    timeoutMs: options.downloadOptions?.timeoutMs,
    signal: options.signal,
    onProgress: (progress) => {
      options.onProgress?.({
        phase: 'download',
        receivedBytes: progress.receivedBytes,
        totalBytes: progress.totalBytes,
      });
    },
  });
  if (!download.ok) {
    await cleanupInstall(config.directory, state, writtenFiles);
    return {
      ok: false,
      error: { code: 'download', downloadCode: download.error.code },
    };
  }
  writtenFiles.push(serverJarPath);

  options.onProgress?.({ phase: 'writing' });
  try {
    await writeFile(propertiesPath, buildServerProperties(config), { encoding: 'utf8', flag: 'wx' });
    writtenFiles.push(propertiesPath);
    await writeFile(eulaPath, EULA_FILE_CONTENT, { encoding: 'utf8', flag: 'wx' });
    writtenFiles.push(eulaPath);
  } catch {
    await cleanupInstall(config.directory, state, writtenFiles);
    return { ok: false, error: { code: 'io' } };
  }

  const now = options.now ?? ((): Date => new Date());
  const id = (options.idGenerator ?? randomUUID)();
  const record: ServerRecordV1 = {
    id,
    name: config.name,
    edition: 'java',
    versionId: details.id,
    versionType: 'release',
    directory: config.directory,
    javaExecutablePath: runtime.path,
    ramMinMb: Math.min(options.settings.ram.minRamMb, config.ramMaxMb),
    ramMaxMb: config.ramMaxMb,
    maxPlayers: config.maxPlayers,
    gameMode: config.gameMode,
    difficulty: config.difficulty,
    worldName: config.worldName,
    port: config.port,
    motd: config.motd,
    onlineMode: config.onlineMode,
    pvp: config.pvp,
    viewDistance: config.viewDistance,
    whiteList: config.whiteList,
    createdAt: now().toISOString(),
  };

  const added = await options.serverStore.add(record);
  if (!added.ok) {
    await cleanupInstall(config.directory, state, writtenFiles);
    if (added.error.code === 'duplicate_name') {
      return { ok: false, error: { code: 'duplicate_name' } };
    }
    if (added.error.code === 'duplicate_directory') {
      return { ok: false, error: { code: 'duplicate_directory' } };
    }
    if (added.error.code === 'validation') {
      return { ok: false, error: { code: 'validation', issues: added.error.issues } };
    }
    return { ok: false, error: { code: 'store_io' } };
  }

  options.onProgress?.({ phase: 'done' });
  return { ok: true, server: added.server };
}
