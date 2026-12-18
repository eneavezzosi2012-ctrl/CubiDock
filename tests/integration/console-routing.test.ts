import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  createConsoleHub,
  writeConsoleExportFile,
} from '../../src/modules/logging/console-hub';
import { createServerRuntime, type ServerRuntime } from '../../src/modules/server-management/lifecycle';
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
    String identity = Files.readString(Path.of("fixture-identity.txt")).trim();
    System.out.println(identity + " ready");
    System.out.flush();
    BufferedReader reader = new BufferedReader(new InputStreamReader(System.in));
    String line;
    while ((line = reader.readLine()) != null) {
      if (line.startsWith("stderr:")) {
        System.err.println(identity + " error: " + line.substring(7).trim());
        System.err.flush();
      } else {
        System.out.println(identity + " got command: " + line);
        System.out.flush();
      }
      if (line.startsWith("stop")) {
        Thread.sleep(100);
        System.out.println(identity + " stopping");
        System.out.flush();
        return;
      }
    }
  }
}
`;

const SERVER_A = '123e4567-e89b-12d3-a456-426614174000';
const SERVER_B = '223e4567-e89b-12d3-a456-426614174000';
const tempDirs: string[] = [];
const liveRuntimes: ServerRuntime[] = [];
let fixtureJar = '';
let fixtureBuildDir = '';

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

async function makeServerDir(identity: string): Promise<string> {
  const dir = await makeTempDir(`cubidock-console-${identity.toLowerCase()}-`);
  await copyFile(fixtureJar, path.join(dir, 'server.jar'));
  await writeFile(path.join(dir, 'fixture-identity.txt'), identity, 'utf8');
  return dir;
}

function makeRecord(
  id: string,
  name: string,
  directory: string,
  port: number,
): ServerRecordV1 {
  return {
    id,
    name,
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
    port,
    motd: 'A Minecraft Server',
    onlineMode: true,
    pvp: true,
    viewDistance: 10,
    whiteList: false,
    createdAt: '2026-12-18T10:00:00.000Z',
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

beforeAll(async () => {
  fixtureBuildDir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-console-fixture-'));
  const sourceDir = path.join(fixtureBuildDir, 'src');
  const classesDir = path.join(fixtureBuildDir, 'classes');
  await mkdir(sourceDir, { recursive: true });
  await mkdir(classesDir, { recursive: true });
  await writeFile(path.join(sourceDir, 'FixtureServer.java'), FIXTURE_SOURCE, 'utf8');
  await execFileAsync('javac', ['-d', classesDir, path.join(sourceDir, 'FixtureServer.java')]);
  fixtureJar = path.join(fixtureBuildDir, 'fixture-server.jar');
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
  for (const runtime of liveRuntimes.splice(0)) {
    await runtime.shutdownAll().catch(() => undefined);
    runtime.dispose();
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

describe('console routing between two real Java servers', () => {
  it('delivers commands only to the target server, tags stderr and builds export content', async () => {
    const configDir = await makeTempDir('cubidock-console-cfg-');
    const dirA = await makeServerDir('A');
    const dirB = await makeServerDir('B');
    const store = createServerStore({ directory: configDir, platform: 'posix' });
    await store.add(makeRecord(SERVER_A, 'Server A', dirA, 25571));
    await store.add(makeRecord(SERVER_B, 'Server B', dirB, 25572));

    const hub = createConsoleHub();
    const runtime = createServerRuntime({
      serverStore: store,
      platform: 'posix',
      stopTimeoutMs: 5_000,
      onOutput: (serverId, line, stream) => {
        hub.append(serverId, stream, line);
      },
    });
    liveRuntimes.push(runtime);

    expect((await runtime.start(SERVER_A)).ok).toBe(true);
    expect((await runtime.start(SERVER_B)).ok).toBe(true);
    await waitFor(() =>
      hub.history(SERVER_A).some((line) => line.text === 'A ready'),
    );
    await waitFor(() =>
      hub.history(SERVER_B).some((line) => line.text === 'B ready'),
    );

    expect(await runtime.sendCommand(SERVER_A, 'say hello')).toEqual({ ok: true });
    await waitFor(() =>
      hub.history(SERVER_A).some((line) => line.text === 'A got command: say hello'),
    );
    expect(hub.history(SERVER_B).some((line) => line.text.includes('say hello'))).toBe(false);
    expect(hub.history(SERVER_B).map((line) => line.text)).toEqual(['B ready']);

    expect(await runtime.sendCommand(SERVER_B, 'stderr: boom')).toEqual({ ok: true });
    await waitFor(() =>
      hub.history(SERVER_B).some((line) => line.text === 'B error: boom'),
    );
    const errorLine = hub.history(SERVER_B).find((line) => line.text === 'B error: boom');
    expect(errorLine?.stream).toBe('stderr');
    expect(hub.history(SERVER_A).some((line) => line.text.includes('boom'))).toBe(false);

    expect(await runtime.sendCommand(SERVER_A, 'bad\ncommand')).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await runtime.sendCommand(SERVER_A, '   ')).toMatchObject({
      ok: false,
      error: { code: 'validation' },
    });

    expect((await runtime.stop(SERVER_A)).ok).toBe(true);
    await waitFor(() => runtime.getSnapshot(SERVER_A)?.status === 'stopped');
    expect(await runtime.sendCommand(SERVER_A, 'list')).toMatchObject({
      ok: false,
      error: { code: 'not_running' },
    });

    const exportContent = hub.buildExport(SERVER_B);
    expect(exportContent).toMatch(/^\[\d{2}:\d{2}:\d{2}\] B ready\n/);
    expect(exportContent).toContain('] B error: boom\n');
    const exportPath = path.join(await makeTempDir('cubidock-export-'), 'server-b.log');
    expect(await writeConsoleExportFile(exportPath, exportContent)).toEqual({ ok: true });
    expect(await readFile(exportPath, 'utf8')).toBe(exportContent);
  });
});
