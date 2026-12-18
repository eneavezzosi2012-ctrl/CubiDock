import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  createServerProcess,
  createServerRuntime,
  type ServerProcess,
} from '../../src/modules/server-management/lifecycle';
import { createServerStore } from '../../src/modules/server-management/server-store';
import type { ServerRecordV1 } from '../../src/shared/server-registry';

const execFileAsync = promisify(execFile);

const FIXTURE_SOURCE = `
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.file.Files;
import java.nio.file.Path;

public class FixtureServer {
  public static void main(String[] args) throws Exception {
    String mode = "normal";
    Path modeFile = Path.of("fixture-mode.txt");
    if (Files.exists(modeFile)) {
      mode = Files.readString(modeFile).trim();
    }
    System.out.println("Fixture server starting mode=" + mode + " args=" + String.join(",", args));
    System.out.flush();
    if (mode.equals("crash")) {
      Thread.sleep(150);
      System.err.println("Simulated crash");
      System.err.flush();
      System.exit(3);
    }
    if (mode.equals("ignore-stop")) {
      while (true) {
        Thread.sleep(1000);
      }
    }
    BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
    String line;
    while ((line = reader.readLine()) != null) {
      System.out.println("Got command: " + line);
      System.out.flush();
      if (line.trim().equals("stop")) {
        Thread.sleep(100);
        System.out.println("Stopping");
        System.out.flush();
        return;
      }
    }
  }
}
`;

const tempDirs: string[] = [];
const liveProcesses: ServerProcess[] = [];
let fixtureJar = '';
let fixtureBuildDir = '';

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeServerDir(mode: string): Promise<string> {
  const dir = await makeTempDir('cubidock-lifecycle-real-');
  await copyFile(fixtureJar, path.join(dir, 'server.jar'));
  await writeFile(path.join(dir, 'fixture-mode.txt'), mode, 'utf8');
  return dir;
}

function makeRecord(directory: string, overrides: Partial<ServerRecordV1> = {}): ServerRecordV1 {
  return {
    id: '123e4567-e89b-12d3-a456-426614174000',
    name: 'Fixture Server',
    edition: 'java',
    versionId: '26.4.1',
    versionType: 'release',
    directory,
    javaExecutablePath: '/usr/bin/java',
    ramMinMb: 256,
    ramMaxMb: 256,
    maxPlayers: 20,
    gameMode: 'survival',
    difficulty: 'easy',
    worldName: 'world',
    port: 25565,
    motd: 'A Minecraft Server',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 10_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error('Timed out waiting for condition');
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

beforeAll(async () => {
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-fixture-build-'));
  const buildDir = fixtureBuildDir;
  const sourceDir = path.join(buildDir, 'src');
  const classesDir = path.join(buildDir, 'classes');
  await mkdir(sourceDir, { recursive: true });
  await mkdir(classesDir, { recursive: true });
  await writeFile(path.join(sourceDir, 'FixtureServer.java'), FIXTURE_SOURCE, 'utf8');
  await execFileAsync('javac', ['-d', classesDir, path.join(sourceDir, 'FixtureServer.java')]);
  fixtureJar = path.join(buildDir, 'fixture-server.jar');
  await execFileAsync('jar', [
    '--create',
    '--file',
    fixtureJar,
    '--main-class',
    'FixtureServer',
    '-C',
    classesDir,
    '.',
  ]);
});

afterAll(async () => {
  if (fixtureBuildDir.length > 0) {
    await rm(fixtureBuildDir, { recursive: true, force: true });
  }
});

afterEach(async () => {
  for (const processHandle of liveProcesses.splice(0)) {
    const snapshot = processHandle.getSnapshot();
    if (snapshot.status === 'running' || snapshot.status === 'starting') {
      await processHandle.stop().catch(() => undefined);
    }
    processHandle.dispose();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('real Java process lifecycle', () => {
  it('starts a real Java process, verifies running, and stops it gracefully via stdin', async () => {
    const dir = await makeServerDir('normal');
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: 'posix',
      stopTimeoutMs: 5_000,
    });
    liveProcesses.push(processHandle);

    const started = await processHandle.start();
    expect(started.ok).toBe(true);
    const snapshot = processHandle.getSnapshot();
    expect(snapshot.status).toBe('running');
    expect(snapshot.pid).not.toBeNull();
    const pid = snapshot.pid ?? 0;
    expect(isAlive(pid)).toBe(true);

    await waitFor(() =>
      processHandle.getOutputTail().some((line) => line.includes('Fixture server starting mode=normal')),
    );
    const startLine = processHandle.getOutputTail().find((line) => line.includes('Fixture server starting'));
    expect(startLine).toContain('args=nogui');

    const stopped = await processHandle.stop();
    expect(stopped).toMatchObject({ ok: true, snapshot: { status: 'stopped', exitCode: 0 } });
    expect(isAlive(pid)).toBe(false);
    expect(processHandle.getOutputTail().some((line) => line.includes('Got command: stop'))).toBe(true);
  });

  it('detects a crash with a non-zero exit code', async () => {
    const dir = await makeServerDir('crash');
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: 'posix',
      stopTimeoutMs: 5_000,
    });
    liveProcesses.push(processHandle);
    const started = await processHandle.start();
    expect(started.ok).toBe(true);
    await waitFor(() => processHandle.getSnapshot().status === 'crashed');
    expect(processHandle.getSnapshot()).toMatchObject({
      status: 'crashed',
      exitCode: 3,
      pid: null,
    });
  });

  it('terminates the process tree after the stop timeout', async () => {
    const dir = await makeServerDir('ignore-stop');
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: 'posix',
      stopTimeoutMs: 300,
      terminateGraceMs: 300,
    });
    liveProcesses.push(processHandle);
    const started = await processHandle.start();
    expect(started.ok).toBe(true);
    const pid = processHandle.getSnapshot().pid ?? 0;
    expect(isAlive(pid)).toBe(true);
    await waitFor(() =>
      processHandle.getOutputTail().some((line) => line.includes('Fixture server starting mode=ignore-stop')),
    );

    const stopped = await processHandle.stop();
    expect(stopped).toMatchObject({ ok: true, snapshot: { status: 'stopped' } });
    await waitFor(() => !isAlive(pid));
    expect(isAlive(pid)).toBe(false);
  });

  it('restarts with a new process and reports spawn failures', async () => {
    const dir = await makeServerDir('normal');
    const processHandle = createServerProcess(makeRecord(dir), {
      platform: 'posix',
      stopTimeoutMs: 5_000,
    });
    liveProcesses.push(processHandle);
    const started = await processHandle.start();
    expect(started.ok).toBe(true);
    const firstPid = processHandle.getSnapshot().pid ?? 0;

    const restarted = await processHandle.restart();
    expect(restarted.ok).toBe(true);
    const secondPid = processHandle.getSnapshot().pid ?? 0;
    expect(secondPid).not.toBe(firstPid);
    expect(isAlive(secondPid)).toBe(true);
    expect(isAlive(firstPid)).toBe(false);
    await processHandle.stop();

    const badJava = createServerProcess(
      makeRecord(dir, { javaExecutablePath: '/nonexistent/bin/java' }),
      { platform: 'posix' },
    );
    const failed = await badJava.start();
    expect(failed).toMatchObject({ ok: false, error: { code: 'spawn_failed' } });
    expect(badJava.getSnapshot().status).toBe('stopped');
  });

  it('shuts down all running servers through the runtime manager', async () => {
    const root = await makeTempDir('cubidock-runtime-');
    const serverDir = await makeServerDir('normal');
    const store = createServerStore({ directory: path.join(root, 'config'), platform: 'posix' });
    const record = makeRecord(serverDir);
    await store.add(record);
    const runtime = createServerRuntime({
      serverStore: store,
      platform: 'posix',
      stopTimeoutMs: 5_000,
    });
    const started = await runtime.start(record.id);
    expect(started.ok).toBe(true);
    const pid = started.ok ? started.snapshot.pid ?? 0 : 0;
    expect(isAlive(pid)).toBe(true);

    await runtime.shutdownAll();
    expect(runtime.getSnapshot(record.id)?.status).toBe('stopped');
    expect(isAlive(pid)).toBe(false);
    runtime.dispose();
  });
});
