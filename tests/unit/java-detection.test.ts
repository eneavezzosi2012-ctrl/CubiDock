import { describe, expect, it } from 'vitest';
import {
  collectJavaCandidatePaths,
  detectJavaRuntimes,
  validateJavaExecutable,
  type JavaDetectionOptions,
} from '../../src/modules/java-runtime/detection';

const OPENJDK_25 = 'openjdk version "25.0.5.1" 2026-11-17\nOpenJDK Runtime Environment';
const OPENJDK_21 = 'openjdk version "21.0.2" 2024-01-16\nOpenJDK Runtime Environment';
const JAVA_8 = 'java version "1.8.0_392"\nJava(TM) SE Runtime Environment';

describe('collectJavaCandidatePaths', () => {
  it('collects JAVA_HOME, PATH and /usr/lib/jvm candidates on posix', async () => {
    const paths = await collectJavaCandidatePaths({
      platform: 'posix',
      env: {
        JAVA_HOME: '/opt/jdk-21',
        PATH: '/usr/local/bin:/usr/bin',
      },
      listDir: async (dir) => (dir === '/usr/lib/jvm' ? ['java-21-openjdk-amd64', 'java-25-openjdk-amd64'] : []),
    });
    expect(paths).toEqual([
      '/opt/jdk-21/bin/java',
      '/usr/local/bin/java',
      '/usr/bin/java',
      '/usr/lib/jvm/java-21-openjdk-amd64/bin/java',
      '/usr/lib/jvm/java-25-openjdk-amd64/bin/java',
    ]);
  });

  it('deduplicates candidates and ignores empty entries', async () => {
    const paths = await collectJavaCandidatePaths({
      platform: 'posix',
      env: { JAVA_HOME: '/usr', PATH: '/usr/bin::/usr/bin' },
      listDir: async () => [],
    });
    expect(paths).toEqual(['/usr/bin/java']);
  });

  it('collects Windows vendor folders with java.exe (pure logic)', async () => {
    const paths = await collectJavaCandidatePaths({
      platform: 'win32',
      env: {
        JAVA_HOME: 'C:\\Program Files\\Java\\jdk-21',
        PATH: 'C:\\Windows\\System32;C:\\Tools\\jdk\\bin',
        ProgramFiles: 'C:\\Program Files',
      },
      listDir: async (dir) => {
        if (dir === 'C:\\Program Files\\Java') return ['jdk-21'];
        if (dir === 'C:\\Program Files\\Eclipse Adoptium') return ['jdk-25.0.1'];
        return [];
      },
    });
    expect(paths).toContain('C:\\Program Files\\Java\\jdk-21\\bin\\java.exe');
    expect(paths).toContain('C:\\Windows\\System32\\java.exe');
    expect(paths).toContain('C:\\Tools\\jdk\\bin\\java.exe');
    expect(paths).toContain('C:\\Program Files\\Eclipse Adoptium\\jdk-25.0.1\\bin\\java.exe');
    expect(paths.every((p) => p.endsWith('java.exe'))).toBe(true);
  });
});

describe('detectJavaRuntimes', () => {
  it('runs -version for executable candidates and parses the major version', async () => {
    const outputs: Record<string, string> = {
      '/jvm/25/bin/java': OPENJDK_25,
      '/jvm/21/bin/java': OPENJDK_21,
      '/jvm/8/bin/java': JAVA_8,
      '/jvm/broken/bin/java': 'not java',
    };
    const options: JavaDetectionOptions = {
      platform: 'posix',
      env: { PATH: '/jvm/25/bin:/jvm/21/bin:/jvm/8/bin:/jvm/broken/bin:/jvm/missing/bin' },
      listDir: async () => [],
      isExecutableFile: async (p) => !p.includes('missing'),
      runVersion: async (p) => outputs[p] ?? null,
    };
    const runtimes = await detectJavaRuntimes(options);
    expect(runtimes).toEqual([
      { path: '/jvm/25/bin/java', versionString: '25.0.5.1', major: 25 },
      { path: '/jvm/21/bin/java', versionString: '21.0.2', major: 21 },
      { path: '/jvm/8/bin/java', versionString: '1.8.0_392', major: 8 },
    ]);
  });

  it('returns an empty list when nothing is found', async () => {
    const runtimes = await detectJavaRuntimes({
      platform: 'posix',
      env: { PATH: '' },
      listDir: async () => [],
      isExecutableFile: async () => false,
      runVersion: async () => null,
    });
    expect(runtimes).toEqual([]);
  });
});

describe('validateJavaExecutable', () => {
  it('rejects relative paths and non-executable files', async () => {
    expect(
      await validateJavaExecutable('java', 'posix', {
        isExecutableFile: async () => true,
        runVersion: async () => OPENJDK_25,
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_path' } });
    expect(
      await validateJavaExecutable('/missing/java', 'posix', {
        isExecutableFile: async () => false,
        runVersion: async () => OPENJDK_25,
      }),
    ).toEqual({ ok: false, error: { code: 'invalid_path' } });
  });

  it('rejects executables that are not Java and failed runs', async () => {
    expect(
      await validateJavaExecutable('/usr/bin/node', 'posix', {
        isExecutableFile: async () => true,
        runVersion: async () => 'v24.24.0',
      }),
    ).toEqual({ ok: false, error: { code: 'not_java' } });
    expect(
      await validateJavaExecutable('/usr/bin/java', 'posix', {
        isExecutableFile: async () => true,
        runVersion: async () => null,
      }),
    ).toEqual({ ok: false, error: { code: 'failed' } });
  });

  it('accepts a valid Java executable after running -version', async () => {
    const result = await validateJavaExecutable('/opt/jdk/bin/java', 'posix', {
      isExecutableFile: async () => true,
      runVersion: async () => OPENJDK_21,
    });
    expect(result).toEqual({
      ok: true,
      runtime: { path: '/opt/jdk/bin/java', versionString: '21.0.2', major: 21 },
    });
  });
});
