import { EventEmitter } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { prepareBedrockLaunch } from '../../src/modules/bedrock-runtime/lifecycle';
import { createServerProcess, type ServerProcessOptions } from '../../src/modules/server-management/lifecycle';
import type { BedrockServerRecord } from '../../src/shared/server-registry';

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-bedrock-life-'));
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

class FakeStdin extends EventEmitter {
  writable = true;
  written: string[] = [];
  write(data: string): boolean {
    this.written.push(data);
    return true;
  }
  end(): void {
    this.writable = false;
  }
}

class FakeChild extends EventEmitter {
  pid: number | undefined;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  stdin = new FakeStdin();
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  constructor(pid: number) {
    super();
    this.pid = pid;
  }
  kill(): boolean {
    return true;
  }
  emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }
}

function makeRecord(directory: string): BedrockServerRecord {
  return {
    id: '523e4567-e89b-12d3-a456-426614174000',
    name: 'Bedrock Lifecycle',
    edition: 'bedrock',
    versionId: '1.26.71.1',
    versionType: 'release',
    directory,
    port: 19132,
    udpPorts: '',
    maxPlayers: 10,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'Bedrock level',
    serverName: 'Dedicated Server',
    onlineMode: true,
    allowList: true,
    viewDistance: 32,
    licenseAcceptedAt: '2026-12-21T09:00:00.000Z',
    createdAt: '2026-12-21T09:00:00.000Z',
  };
}

describe('Bedrock lifecycle', () => {
  it('prepares launch only when bedrock_server.exe is a real file', async () => {
    const dir = await makeTempDir();
    expect(await prepareBedrockLaunch(makeRecord(dir))).toMatchObject({
      ok: false,
      code: 'missing_bedrock_executable',
    });
    await writeFile(path.join(dir, 'bedrock_server.exe'), 'synthetic fixture', 'utf8');
    const prepared = await prepareBedrockLaunch(makeRecord(dir));
    expect(prepared).toEqual({
      ok: true,
      spec: { command: path.join(dir, 'bedrock_server.exe'), args: [], cwd: dir },
    });
  });

  it('starts bedrock_server.exe directly, sends stop and reports missing executable', async () => {
    const dir = await makeTempDir();
    const missing = createServerProcess(makeRecord(dir), {
      platform: process.platform === 'win32' ? 'win32' : 'posix',
    });
    expect(await missing.start()).toEqual({
      ok: false,
      error: { code: 'missing_bedrock_executable' },
    });
    await writeFile(path.join(dir, 'bedrock_server.exe'), 'synthetic fixture', 'utf8');
    const calls: Array<{ command: string; args: readonly string[]; options: unknown }> = [];
    let child: FakeChild | null = null;
    const spawnFn = ((command: string, args: readonly string[], options: unknown) => {
      calls.push({ command, args, options });
      child = new FakeChild(2000);
      queueMicrotask(() => child?.emit('spawn'));
      return child as unknown as ReturnType<typeof import('node:child_process').spawn>;
    }) as unknown as NonNullable<ServerProcessOptions['spawnFn']>;
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: process.platform === 'win32' ? 'win32' : 'posix',
      spawnFn,
    });
    const started = await processHandle.start();
    expect(started.ok).toBe(true);
    expect(calls[0]).toMatchObject({
      command: path.join(dir, 'bedrock_server.exe'),
      args: [],
      options: {
        cwd: dir,
        shell: false,
        windowsHide: true,
      },
    });
    const stopPromise = processHandle.stop();
    expect((child as FakeChild | null)?.stdin.written).toEqual(['stop\n']);
    (child as FakeChild | null)?.emitExit(0);
    const stopped = await stopPromise;
    expect(stopped.ok).toBe(true);
  });
});
