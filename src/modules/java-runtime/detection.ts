import { spawn, type ChildProcess } from 'node:child_process';
import { constants } from 'node:fs';
import { access, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { parseJavaVersionOutput, type JavaRuntimeCandidate } from '../../shared/java';
import { isAbsolutePathForPlatform, type PathPlatform } from '../../shared/settings';

const DEFAULT_TIMEOUT_MS = 5_000;
const MAX_OUTPUT_BYTES = 64 * 1024;
const WINDOWS_JAVA_VENDOR_DIRS = [
  'Java',
  'Eclipse Adoptium',
  'Microsoft',
  'Zulu',
  'BellSoft',
  'Amazon Corretto',
];

export type JavaVersionRunner = (executablePath: string, timeoutMs: number) => Promise<string | null>;
export type DirectoryLister = (directory: string) => Promise<string[]>;
export type ExecutableChecker = (filePath: string) => Promise<boolean>;

export interface JavaDetectionOptions {
  platform: PathPlatform;
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
  runVersion?: JavaVersionRunner;
  listDir?: DirectoryLister;
  isExecutableFile?: ExecutableChecker;
}

export type JavaValidationResult =
  | { ok: true; runtime: JavaRuntimeCandidate }
  | { ok: false; error: { code: 'invalid_path' | 'not_java' | 'failed' } };

function pathApiFor(platform: PathPlatform): typeof path.posix | typeof path.win32 {
  return platform === 'win32' ? path.win32 : path.posix;
}

function javaExecutableName(platform: PathPlatform): string {
  return platform === 'win32' ? 'java.exe' : 'java';
}

async function defaultListDir(directory: string): Promise<string[]> {
  try {
    return await readdir(directory);
  } catch {
    return [];
  }
}

async function defaultIsExecutableFile(filePath: string): Promise<boolean> {
  try {
    const info = await stat(filePath);
    if (!info.isFile()) {
      return false;
    }
    if (process.platform !== 'win32') {
      await access(filePath, constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

export function runJavaVersion(executablePath: string, timeoutMs: number): Promise<string | null> {
  return new Promise((resolve) => {
    let output = '';
    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(executablePath, ['-version'], {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch {
      resolve(null);
      return;
    }
    const finish = (value: string | null): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(null);
    }, timeoutMs);
    const append = (chunk: Buffer): void => {
      if (output.length < MAX_OUTPUT_BYTES) {
        output += chunk.toString('utf8');
      }
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    child.on('error', () => finish(null));
    child.on('close', (code) => {
      if (code === 0 || output.length > 0) {
        finish(output);
      } else {
        finish(null);
      }
    });
  });
}

export async function collectJavaCandidatePaths(
  options: Pick<JavaDetectionOptions, 'platform' | 'env' | 'listDir'>,
): Promise<string[]> {
  const platform = options.platform;
  const env = options.env ?? process.env;
  const listDir = options.listDir ?? defaultListDir;
  const pathApi = pathApiFor(platform);
  const exe = javaExecutableName(platform);
  const candidates: string[] = [];
  const seen = new Set<string>();
  const add = (candidate: string): void => {
    if (candidate.length === 0) {
      return;
    }
    const key = platform === 'win32' ? candidate.toLowerCase() : candidate;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push(candidate);
    }
  };

  const javaHome = env.JAVA_HOME;
  if (typeof javaHome === 'string' && javaHome.trim().length > 0) {
    add(pathApi.join(javaHome.trim(), 'bin', exe));
  }

  const pathValue = env.PATH ?? env.Path ?? '';
  const delimiter = platform === 'win32' ? ';' : ':';
  for (const entry of pathValue.split(delimiter)) {
    const trimmed = entry.trim().replace(/^"|"$/g, '');
    if (trimmed.length > 0) {
      add(pathApi.join(trimmed, exe));
    }
  }

  if (platform === 'posix') {
    const jvmDir = '/usr/lib/jvm';
    for (const name of await listDir(jvmDir)) {
      add(pathApi.join(jvmDir, name, 'bin', exe));
    }
  } else {
    const programFiles = env.ProgramFiles ?? 'C:\\Program Files';
    for (const vendor of WINDOWS_JAVA_VENDOR_DIRS) {
      const vendorDir = pathApi.join(programFiles, vendor);
      for (const name of await listDir(vendorDir)) {
        add(pathApi.join(vendorDir, name, 'bin', exe));
      }
    }
  }

  return candidates;
}

export async function detectJavaRuntimes(
  options: JavaDetectionOptions,
): Promise<JavaRuntimeCandidate[]> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const runVersion = options.runVersion ?? runJavaVersion;
  const isExecutableFile = options.isExecutableFile ?? defaultIsExecutableFile;
  const candidates = await collectJavaCandidatePaths(options);
  const runtimes: JavaRuntimeCandidate[] = [];
  for (const candidate of candidates) {
    if (!(await isExecutableFile(candidate))) {
      continue;
    }
    const output = await runVersion(candidate, timeoutMs);
    if (output === null) {
      continue;
    }
    const parsed = parseJavaVersionOutput(output);
    if (parsed === null) {
      continue;
    }
    runtimes.push({
      path: candidate,
      versionString: parsed.versionString,
      major: parsed.major,
    });
  }
  runtimes.sort((a, b) => b.major - a.major || a.path.localeCompare(b.path));
  return runtimes;
}

export async function validateJavaExecutable(
  executablePath: unknown,
  platform: PathPlatform,
  options: Omit<JavaDetectionOptions, 'platform'> = {},
): Promise<JavaValidationResult> {
  if (typeof executablePath !== 'string' || !isAbsolutePathForPlatform(executablePath, platform)) {
    return { ok: false, error: { code: 'invalid_path' } };
  }
  const isExecutableFile = options.isExecutableFile ?? defaultIsExecutableFile;
  if (!(await isExecutableFile(executablePath))) {
    return { ok: false, error: { code: 'invalid_path' } };
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const runVersion = options.runVersion ?? runJavaVersion;
  const output = await runVersion(executablePath, timeoutMs);
  if (output === null) {
    return { ok: false, error: { code: 'failed' } };
  }
  const parsed = parseJavaVersionOutput(output);
  if (parsed === null) {
    return { ok: false, error: { code: 'not_java' } };
  }
  return {
    ok: true,
    runtime: {
      path: executablePath,
      versionString: parsed.versionString,
      major: parsed.major,
    },
  };
}
