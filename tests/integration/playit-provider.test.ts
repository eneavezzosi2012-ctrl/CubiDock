import { createHash } from 'node:crypto';
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createPlayitProvider,
  type PlayitProviderOptions,
} from '../../src/modules/networking/playit-provider';
import type { NetworkingProvider } from '../../src/modules/networking/provider';
import type { NetworkingStatusSnapshot } from '../../src/shared/networking';

const FAKE_DAEMON_HEADER = `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline');
const args = process.argv.slice(2);
const ipcIndex = args.indexOf('--ipc');
if (ipcIndex === -1 || args[ipcIndex + 1] !== 'stdio') process.exit(2);
function argValue(name) { const index = args.indexOf(name); return index >= 0 ? args[index + 1] : null; }
const secretPath = argValue('--secret-path');
const logPath = argValue('--log-path');
if (!secretPath || !logPath) process.exit(2);
fs.writeFileSync(path.join(__dirname, 'daemon.pid'), String(process.pid));
const protocol = { ipc_version: 3, capabilities: ['stream_events'] };
function send(value) { process.stdout.write(JSON.stringify(value) + String.fromCharCode(10)); }
function response(requestId, type, data) {
  send({ message_kind: 'response', data: { ipc_version: 3, request_id: requestId, response: { type: type, data: data } } });
}
function event(type, data) {
  send({ message_kind: 'event', data: { ipc_version: 3, event: { type: type, data: data } } });
}
function subscribeSnapshot(lifecycle) {
  return {
    protocol: protocol,
    snapshot: {
      status: { phase: 'starting', pid: process.pid, uptime_secs: 0, version: '2.1.1', socket_path: '', secret_path: secretPath, has_secret: false, protocol: protocol, last_error: null },
      lifecycle: lifecycle,
      stats: { bytes_in: 0, bytes_out: 0, active_tcp: 0, active_udp: 0 }
    }
  };
}
`;

const NORMAL_SCRIPT = `${FAKE_DAEMON_HEADER}
fs.writeFileSync(secretPath, 'SECRET-CONTENT-DO-NOT-LEAK');
fs.writeFileSync(logPath, 'RAW-LOG-DO-NOT-LEAK');
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  if (message.ipc_version !== 3) process.exit(3);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    response(message.request_id, 'subscribe', subscribeSnapshot({ state: 'waiting_for_secret' }));
    setTimeout(() => {
      event('lifecycle', { state: 'running', data: { version: '2.1.1', tunnels: [{ id: 'tunnel-1', display_address: 'mc.example.playit.gg:25565', destination: '127.0.0.1:25565', is_disabled: false, disabled_reason: null }], pending_tunnels: [{ id: 'pending-1', status_msg: 'connecting' }], notices: [], account_status: 'guest', agent_id: 'agent-1', login_link: null, start_time: 1 } });
      event('stats', { bytes_in: 1024, bytes_out: 2048, active_tcp: 1, active_udp: 0 });
      event('log', { level: 'info', target: 'agent', message: 'RAW-LOG-SECRET-LINE', timestamp: 1 });
    }, 40);
  } else if (type === 'get_account_login_url') {
    // Real playitd v2.1.1 has no client API in waiting_for_secret and returns an error.
    response(message.request_id, 'error', { code: 'provisioning_unavailable', message: 'playitd is not ready to generate a login URL yet', retryable: false, details: null });
  } else if (type === 'stop') {
    response(message.request_id, 'stop', { accepted: true, message: null });
    setTimeout(() => process.exit(0), 10);
  }
});
rl.on('close', () => process.exit(0));
`;

const EARLY_HELLO_SCRIPT = `#!/bin/sh
printf '%s\\n' '{"message_kind":"hello","data":{"protocol":{"ipc_version":3,"capabilities":["stream_events"]}}}'
while IFS= read -r line; do
  case "$line" in
    *'"type":"subscribe"'*)
      printf '%s\\n' '{"message_kind":"response","data":{"ipc_version":3,"request_id":1,"response":{"type":"subscribe","data":{"protocol":{"ipc_version":3,"capabilities":["stream_events"]},"snapshot":{"status":{"phase":"starting","version":"2.1.1","has_secret":false},"lifecycle":{"state":"starting"},"stats":{"bytes_in":0,"bytes_out":0,"active_tcp":0,"active_udp":0}}}}}}'
      ;;
    *'"type":"stop"'*)
      printf '%s\\n' '{"message_kind":"response","data":{"ipc_version":3,"request_id":2,"response":{"type":"stop","data":{"accepted":true}}}}'
      exit 0
      ;;
  esac
done
`;

const DUP_HELLO_SCRIPT = `${FAKE_DAEMON_HEADER}
send({ message_kind: 'hello', data: { protocol: protocol } });
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    response(message.request_id, 'subscribe', subscribeSnapshot({ state: 'starting' }));
  }
});
setInterval(() => {}, 1000);
`;

const BAD_VERSION_SCRIPT = `${FAKE_DAEMON_HEADER}
send({ message_kind: 'hello', data: { protocol: { ipc_version: 2, capabilities: [] } } });
setInterval(() => {}, 1000);
readline.createInterface({ input: process.stdin });
`;

const MALFORMED_SCRIPT = `${FAKE_DAEMON_HEADER}
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    process.stdout.write('not json' + String.fromCharCode(10));
  }
});
setInterval(() => {}, 1000);
`;

const NO_HELLO_SCRIPT = `${FAKE_DAEMON_HEADER}
setInterval(() => {}, 1000);
readline.createInterface({ input: process.stdin });
`;

const CRASH_SCRIPT = `${FAKE_DAEMON_HEADER}
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    response(message.request_id, 'subscribe', subscribeSnapshot({ state: 'starting' }));
    setTimeout(() => process.exit(1), 60);
  }
});
rl.on('close', () => process.exit(0));
`;

const IGNORE_STOP_SCRIPT = `${FAKE_DAEMON_HEADER}
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    response(message.request_id, 'subscribe', subscribeSnapshot({ state: 'starting' }));
  }
});
setInterval(() => {}, 1000);
`;

const EVIL_LOGIN_SCRIPT = `${FAKE_DAEMON_HEADER}
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    response(message.request_id, 'subscribe', subscribeSnapshot({ state: 'waiting_for_secret' }));
    setTimeout(() => {
      event('lifecycle', { state: 'running', data: { version: '2.1.1', tunnels: [], pending_tunnels: [], notices: [], account_status: 'guest', agent_id: 'agent-1', login_link: 'https://playit.gg.evil.example/login', start_time: 1 } });
    }, 40);
  } else if (type === 'get_account_login_url') {
    response(message.request_id, 'account_login_url', { login_url: 'https://evil.example/phish' });
  } else if (type === 'stop') {
    response(message.request_id, 'stop', { accepted: true, message: null });
    setTimeout(() => process.exit(0), 10);
  }
});
rl.on('close', () => process.exit(0));
`;

const CLAIM_SUCCESS_SCRIPT = `${FAKE_DAEMON_HEADER}
fs.writeFileSync(secretPath, 'SECRET-CONTENT-DO-NOT-LEAK');
fs.writeFileSync(logPath, 'RAW-LOG-DO-NOT-LEAK');
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  if (message.ipc_version !== 3) process.exit(3);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    response(message.request_id, 'subscribe', subscribeSnapshot({ state: 'waiting_for_secret' }));
  } else if (type === 'get_account_login_url') {
    response(message.request_id, 'error', { code: 'provisioning_unavailable', message: 'playitd is not ready to generate a login URL yet', retryable: false, details: null });
  } else if (type === 'set_secret') {
    fs.writeFileSync(path.join(__dirname, 'set-secret.txt'), String(message.request.secret));
    response(message.request_id, 'set_secret', { accepted: true, message: null });
    setTimeout(() => {
      event('lifecycle', { state: 'starting' });
      setTimeout(() => {
        event('lifecycle', { state: 'running', data: { version: '2.1.1', tunnels: [], pending_tunnels: [], notices: [], account_status: 'guest', agent_id: 'agent-1', login_link: null, start_time: 1 } });
      }, 15);
    }, 10);
  } else if (type === 'stop') {
    response(message.request_id, 'stop', { accepted: true, message: null });
    setTimeout(() => process.exit(0), 10);
  }
});
rl.on('close', () => process.exit(0));
`;

const EXIT_AFTER_WAIT_SCRIPT = `${FAKE_DAEMON_HEADER}
send({ message_kind: 'hello', data: { protocol: protocol } });
const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  const message = JSON.parse(line);
  const type = message.request ? message.request.type : null;
  if (type === 'subscribe') {
    response(message.request_id, 'subscribe', subscribeSnapshot({ state: 'waiting_for_secret' }));
    setTimeout(() => process.exit(1), 60);
  } else if (type === 'get_account_login_url') {
    response(message.request_id, 'error', { code: 'provisioning_unavailable', message: 'playitd is not ready to generate a login URL yet', retryable: false, details: null });
  }
});
`;

const describePosix = process.platform === 'win32' ? describe.skip : describe;

const tempDirs: string[] = [];
const trackedProviders: NetworkingProvider[] = [];

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-playit-'));
  tempDirs.push(dir);
  return dir;
}

async function writeScript(directory: string, fileName: string, source: string): Promise<string> {
  await mkdir(directory, { recursive: true });
  const filePath = path.join(directory, fileName);
  await writeFile(filePath, source, 'utf8');
  await chmod(filePath, 0o755);
  return filePath;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function pendingFetch(): typeof fetch {
  return (async () =>
    jsonResponse({ status: 'success', data: 'WaitingForUserVisit' })) as unknown as typeof fetch;
}

function claimCodeFrom(link: string | null): string {
  expect(link).toMatch(/^https:\/\/playit\.gg\/claim\/[0-9a-f]{10}$/);
  return (link ?? '').slice('https://playit.gg/claim/'.length);
}

async function waitForCondition(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await delay(10);
  }
}

function makeProvider(
  baseDirectory: string,
  overrides: Partial<PlayitProviderOptions> = {},
): NetworkingProvider {
  const provider = createPlayitProvider({
    baseDirectory,
    platform: 'posix',
    managedSupported: true,
    ipcTimeoutMs: 2000,
    stopTimeoutMs: 1000,
    fetchImpl: pendingFetch(),
    claimPollIntervalMs: 15,
    claimMaxPollIntervalMs: 30,
    claimRequestTimeoutMs: 300,
    claimFlowTimeoutMs: 4000,
    ...overrides,
  });
  trackedProviders.push(provider);
  return provider;
}

async function waitForStatus(
  provider: NetworkingProvider,
  predicate: (status: NetworkingStatusSnapshot) => boolean,
  timeoutMs = 3000,
): Promise<NetworkingStatusSnapshot> {
  const started = Date.now();
  for (;;) {
    const result = await provider.getStatus();
    if (result.ok && predicate(result.status)) {
      return result.status;
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error('Timed out waiting for networking status');
    }
    await delay(25);
  }
}

async function waitForPidFile(directory: string): Promise<number> {
  const pidPath = path.join(directory, 'daemon.pid');
  const started = Date.now();
  for (;;) {
    try {
      const text = await readFile(pidPath, 'utf8');
      const pid = Number(text.trim());
      if (Number.isInteger(pid) && pid > 0) {
        return pid;
      }
    } catch {
      // Retry until the daemon writes its pid file.
    }
    if (Date.now() - started > 2000) {
      throw new Error('No daemon pid file was written');
    }
    await delay(20);
  }
}

async function waitForProcessExit(pid: number): Promise<void> {
  const started = Date.now();
  for (;;) {
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch {
      alive = false;
    }
    if (!alive) {
      return;
    }
    if (Date.now() - started > 3000) {
      throw new Error(`Daemon process ${String(pid)} is still alive`);
    }
    await delay(25);
  }
}

afterEach(async () => {
  for (const provider of trackedProviders.splice(0)) {
    try {
      await provider.shutdown();
    } catch {
      // Ignore cleanup failures in tests.
    }
  }
  for (const dir of tempDirs.splice(0)) {
    await rm(dir, { recursive: true, force: true });
  }
});

describePosix('Playit provider binary verification (real files)', () => {
  it('hashes regular files, stores the record and rejects tampered or unsafe paths', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', NORMAL_SCRIPT);
    const hash = createHash('sha256').update(NORMAL_SCRIPT).digest('hex');
    const provider = makeProvider(base);

    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'unconfigured', configured: false, managedSupported: true },
    });
    expect(await provider.configureBinary?.('relative/playitd.exe', null)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(
      await provider.configureBinary?.(path.join(binDir, 'missing.exe'), null),
    ).toEqual({ ok: false, error: { code: 'binary_missing' } });

    const linkPath = path.join(binDir, 'link.exe');
    await symlink(binaryPath, linkPath);
    expect(await provider.configureBinary?.(linkPath, null)).toEqual({
      ok: false,
      error: { code: 'binary_not_regular' },
    });

    expect(await provider.configureBinary?.(binaryPath, 'f'.repeat(64))).toEqual({
      ok: false,
      error: { code: 'binary_hash_mismatch' },
    });
    await expect(readFile(path.join(base, 'binary.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });

    const configured = await provider.configureBinary?.(binaryPath, hash.toUpperCase());
    expect(configured).toMatchObject({
      ok: true,
      status: {
        phase: 'stopped',
        configured: true,
        binaryPath,
        binarySha256: hash,
        expectedSha256: hash,
        errorCode: null,
      },
    });
    const record = JSON.parse(await readFile(path.join(base, 'binary.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    expect(record).toEqual({
      schemaVersion: 1,
      binaryPath,
      binarySha256: hash,
      expectedSha256: hash,
    });

    const fresh = makeProvider(base);
    expect(await fresh.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'stopped', configured: true, binaryPath, binarySha256: hash },
    });
  });

  it('rejects known Playit CLI/GUI file names without saving a binary record', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const provider = makeProvider(base);
    for (const fileName of [
      'playit-windows-x86_64-signed.exe',
      'playit-gui-windows-x86_64-signed.exe',
      'playitd-tray-windows-x86_64-signed.exe',
    ]) {
      const binaryPath = await writeScript(binDir, fileName, NORMAL_SCRIPT);
      expect(await provider.configureBinary?.(binaryPath, null), fileName).toEqual({
        ok: false,
        error: { code: 'wrong_binary' },
      });
    }
    await expect(readFile(path.join(base, 'binary.json'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'unconfigured', configured: false, errorCode: null },
    });

    const renamed = await writeScript(binDir, 'renamed-agent.exe', NORMAL_SCRIPT);
    expect(await provider.configureBinary?.(renamed, null)).toMatchObject({ ok: true });
  });

  it('reports guided-only mode on non-Windows platforms and refuses managed actions', async () => {
    const root = await makeTempDir();
    const provider = makeProvider(path.join(root, 'base'), { managedSupported: false });
    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'guided_only', managedSupported: false, configured: false },
    });
    expect(await provider.start()).toEqual({
      ok: false,
      error: { code: 'platform_unsupported' },
    });
    expect(
      await provider.configureBinary?.(path.join(root, 'playitd.exe'), null),
    ).toEqual({ ok: false, error: { code: 'platform_unsupported' } });
    expect(await provider.stop()).toEqual({ ok: false, error: { code: 'not_running' } });
    expect(await provider.getConnectionInfo()).toEqual({
      ok: true,
      info: { tunnels: [], pendingTunnels: [], stats: null },
    });
  });
});

describePosix('Playit provider stdio IPC v3 (real child process)', () => {
  it('starts the daemon, exposes status and connection info, and stops it', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', NORMAL_SCRIPT);
    const events: NetworkingStatusSnapshot[] = [];
    const provider = makeProvider(base, {
      onStatusChange: (snapshot) => events.push(snapshot),
    });

    expect(await provider.start()).toEqual({ ok: false, error: { code: 'not_configured' } });
    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'unconfigured', configured: false },
    });
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({
      ok: true,
      status: { phase: 'stopped', configured: true },
    });

    const started = await provider.start();
    expect(started).toMatchObject({
      ok: true,
      status: { phase: 'waiting_for_login', daemonVersion: '2.1.1', errorCode: null },
    });
    if (!started.ok) {
      return;
    }
    expect(started.status.loginLink).toMatch(/^https:\/\/playit\.gg\/claim\/[0-9a-f]{10}$/);

    const running = await waitForStatus(provider, (status) => status.phase === 'running');
    expect(running.tunnels).toEqual([
      {
        id: 'tunnel-1',
        displayAddress: 'mc.example.playit.gg:25565',
        destination: '127.0.0.1:25565',
        isDisabled: false,
        disabledReason: null,
      },
    ]);
    expect(running.pendingTunnels).toEqual([{ id: 'pending-1', statusMessage: 'connecting' }]);
    expect(running.stats).toEqual({ bytesIn: 1024, bytesOut: 2048, activeTcp: 1, activeUdp: 0 });
    expect(running.loginLink).toBeNull();
    expect(await provider.getConnectionInfo()).toEqual({
      ok: true,
      info: {
        tunnels: running.tunnels,
        pendingTunnels: running.pendingTunnels,
        stats: running.stats,
      },
    });

    const files = await readdir(base);
    expect(files).toEqual(
      expect.arrayContaining(['binary.json', 'playit.toml', 'playitd.log']),
    );
    expect(await readFile(path.join(base, 'playit.toml'), 'utf8')).toBe(
      'SECRET-CONTENT-DO-NOT-LEAK',
    );
    expect(await readFile(path.join(base, 'playitd.log'), 'utf8')).toBe(
      'RAW-LOG-DO-NOT-LEAK',
    );
    const serializedEvents = JSON.stringify(events);
    expect(serializedEvents).not.toContain('SECRET-CONTENT');
    expect(serializedEvents).not.toContain('RAW-LOG');
    expect(serializedEvents).not.toContain('playit.toml');
    expect(events.map((event) => event.phase)).toEqual(
      expect.arrayContaining(['starting', 'waiting_for_login', 'running']),
    );
    const pid = await waitForPidFile(binDir);

    const stopped = await provider.stop();
    expect(stopped).toMatchObject({
      ok: true,
      status: {
        phase: 'stopped',
        errorCode: null,
        daemonVersion: null,
        loginLink: null,
        tunnels: [],
        pendingTunnels: [],
        stats: null,
      },
    });
    await waitForProcessExit(pid);
    expect(await provider.stop()).toEqual({ ok: false, error: { code: 'not_running' } });

    const restarted = await provider.start();
    expect(restarted).toMatchObject({ ok: true, status: { phase: 'waiting_for_login' } });
    expect(await provider.stop()).toMatchObject({ ok: true, status: { phase: 'stopped' } });
  });

  it('re-verifies the binary hash before every start', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', NORMAL_SCRIPT);
    const events: NetworkingStatusSnapshot[] = [];
    const provider = makeProvider(base, { onStatusChange: (snapshot) => events.push(snapshot) });
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });

    await writeFile(binaryPath, `${NORMAL_SCRIPT}\n// tampered`, 'utf8');
    expect(await provider.start()).toEqual({ ok: false, error: { code: 'binary_hash_mismatch' } });
    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'error', errorCode: 'binary_hash_mismatch', tunnels: [] },
    });
    expect(await readdir(binDir)).not.toContain('daemon.pid');
    expect(await readdir(base)).not.toContain('playit.toml');
    expect(events.map((event) => event.errorCode)).toContain('binary_hash_mismatch');

    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    expect(await provider.start()).toMatchObject({
      ok: true,
      status: { phase: 'waiting_for_login' },
    });
    expect(await provider.stop()).toMatchObject({ ok: true, status: { phase: 'stopped' } });
  });

  it('rejects a wrong IPC version, malformed output and missing hello', async () => {
    const root = await makeTempDir();

    const wrongBase = path.join(root, 'wrong-base');
    const wrongDir = path.join(root, 'wrong-bin');
    const wrongBin = await writeScript(wrongDir, 'playitd.exe', BAD_VERSION_SCRIPT);
    const wrong = makeProvider(wrongBase, { stopTimeoutMs: 400 });
    expect(await wrong.configureBinary?.(wrongBin, null)).toMatchObject({ ok: true });
    expect(await wrong.start()).toEqual({
      ok: false,
      error: { code: 'ipc_version_mismatch' },
    });
    expect(await wrong.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'error', errorCode: 'ipc_version_mismatch' },
    });
    await waitForProcessExit(await waitForPidFile(wrongDir));

    const malformedBase = path.join(root, 'malformed-base');
    const malformedDir = path.join(root, 'malformed-bin');
    const malformedBin = await writeScript(malformedDir, 'playitd.exe', MALFORMED_SCRIPT);
    const malformed = makeProvider(malformedBase, { stopTimeoutMs: 400 });
    expect(await malformed.configureBinary?.(malformedBin, null)).toMatchObject({ ok: true });
    expect(await malformed.start()).toEqual({
      ok: false,
      error: { code: 'protocol_error' },
    });
    expect(await malformed.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'error', errorCode: 'protocol_error' },
    });
    await waitForProcessExit(await waitForPidFile(malformedDir));

    const silentBase = path.join(root, 'silent-base');
    const silentDir = path.join(root, 'silent-bin');
    const silentBin = await writeScript(silentDir, 'playitd.exe', NO_HELLO_SCRIPT);
    const silent = makeProvider(silentBase, { ipcTimeoutMs: 200, stopTimeoutMs: 400 });
    expect(await silent.configureBinary?.(silentBin, null)).toMatchObject({ ok: true });
    expect(await silent.start()).toEqual({ ok: false, error: { code: 'timeout' } });
    expect(await silent.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'error', errorCode: 'timeout' },
    });
    await waitForProcessExit(await waitForPidFile(silentDir));
  });

  it('accepts a hello that arrives before waitForHello and rejects a duplicate hello', async () => {
    const root = await makeTempDir();

    const earlyBase = path.join(root, 'early-base');
    const earlyDir = path.join(root, 'early-bin');
    const earlyBin = await writeScript(earlyDir, 'playitd.exe', EARLY_HELLO_SCRIPT);
    const early = makeProvider(earlyBase, { ipcTimeoutMs: 500, stopTimeoutMs: 500 });
    expect(await early.configureBinary?.(earlyBin, null)).toMatchObject({ ok: true });
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(await early.start()).toMatchObject({
        ok: true,
        status: { phase: 'starting', daemonVersion: '2.1.1', errorCode: null },
      });
      expect(await early.stop()).toMatchObject({ ok: true, status: { phase: 'stopped' } });
    }

    const dupBase = path.join(root, 'dup-base');
    const dupDir = path.join(root, 'dup-bin');
    const dupBin = await writeScript(dupDir, 'playitd.exe', DUP_HELLO_SCRIPT);
    const dup = makeProvider(dupBase, { ipcTimeoutMs: 500, stopTimeoutMs: 400 });
    expect(await dup.configureBinary?.(dupBin, null)).toMatchObject({ ok: true });
    expect(await dup.start()).toEqual({ ok: false, error: { code: 'protocol_error' } });
    expect(await dup.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'error', errorCode: 'protocol_error' },
    });
    await waitForProcessExit(await waitForPidFile(dupDir));
  });

  it('detects an unexpected daemon exit', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', CRASH_SCRIPT);
    const events: NetworkingStatusSnapshot[] = [];
    const provider = makeProvider(base, {
      onStatusChange: (snapshot) => events.push(snapshot),
    });
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    expect(await provider.start()).toMatchObject({
      ok: true,
      status: { phase: 'starting' },
    });
    const pid = await waitForPidFile(binDir);
    const failed = await waitForStatus(provider, (status) => status.phase === 'error');
    expect(failed.errorCode).toBe('daemon_error');
    expect(failed.tunnels).toEqual([]);
    expect(await provider.getConnectionInfo()).toEqual({
      ok: true,
      info: { tunnels: [], pendingTunnels: [], stats: null },
    });
    expect(events.map((event) => event.errorCode)).toContain('daemon_error');
    await waitForProcessExit(pid);
  });

  it('stops a daemon that ignores stop requests with the kill fallback', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', IGNORE_STOP_SCRIPT);
    const provider = makeProvider(base, { stopTimeoutMs: 200, ipcTimeoutMs: 200 });
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    expect(await provider.start()).toMatchObject({ ok: true, status: { phase: 'starting' } });
    const pid = await waitForPidFile(binDir);
    const stopped = await provider.stop();
    expect(stopped).toMatchObject({ ok: true, status: { phase: 'stopped' } });
    await waitForProcessExit(pid);
  });

  it('resets a stale phase to unconfigured when the binary record is missing', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', NORMAL_SCRIPT);
    const provider = makeProvider(base);
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    await writeFile(binaryPath, `${NORMAL_SCRIPT}\n// tampered`, 'utf8');
    expect(await provider.start()).toEqual({ ok: false, error: { code: 'binary_hash_mismatch' } });
    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'error', errorCode: 'binary_hash_mismatch' },
    });

    await rm(path.join(base, 'binary.json'));
    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: {
        phase: 'unconfigured',
        configured: false,
        errorCode: null,
        tunnels: [],
        pendingTunnels: [],
        stats: null,
      },
    });
  });

  it('ignores daemon login links outside playit.gg and still uses the official claim link', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', EVIL_LOGIN_SCRIPT);
    const provider = makeProvider(base);
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    const started = await provider.start();
    expect(started).toMatchObject({
      ok: true,
      status: { phase: 'waiting_for_login', errorCode: null },
    });
    if (!started.ok) {
      return;
    }
    expect(started.status.loginLink).toMatch(/^https:\/\/playit\.gg\/claim\/[0-9a-f]{10}$/);
    expect(started.status.loginLink).not.toContain('evil');
    const running = await waitForStatus(provider, (status) => status.phase === 'running');
    expect(running.loginLink).toBeNull();
    expect(await provider.stop()).toMatchObject({ ok: true, status: { phase: 'stopped' } });
  });

  it('shuts down a running daemon during application quit', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', NORMAL_SCRIPT);
    const provider = makeProvider(base);
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    expect(await provider.start()).toMatchObject({ ok: true });
    const pid = await waitForPidFile(binDir);
    await provider.shutdown();
    await waitForProcessExit(pid);
    expect(await provider.getStatus()).toMatchObject({
      ok: true,
      status: { phase: 'stopped', tunnels: [], daemonVersion: null },
    });
    await provider.shutdown();
  });
});

describePosix('Playit provider claim flow (injected fetch)', () => {
  it('runs claim/setup, claim/exchange and set_secret without exposing the secret', async () => {
    const root = await makeTempDir();
    const base = path.join(root, 'base');
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', CLAIM_SUCCESS_SCRIPT);
    const SECRET = 'playit_secret_DO_NOT_LEAK_0123456789';
    const calls: Array<{ url: string; init: RequestInit }> = [];
    let setupCount = 0;
    const fetchImpl = (async (input: unknown, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init: init ?? {} });
      if (url === 'https://api.playit.gg/claim/setup') {
        setupCount += 1;
        if (setupCount === 1) {
          return jsonResponse({ status: 'success', data: 'WaitingForUserVisit' });
        }
        if (setupCount === 2) {
          return jsonResponse({ status: 'success', data: 'WaitingForUser' });
        }
        return jsonResponse({ status: 'success', data: 'UserAccepted' });
      }
      if (url === 'https://api.playit.gg/claim/exchange') {
        return jsonResponse({ status: 'success', data: { secret_key: SECRET } });
      }
      throw new Error('unexpected fetch URL');
    }) as unknown as typeof fetch;
    const events: NetworkingStatusSnapshot[] = [];
    const provider = makeProvider(base, {
      fetchImpl,
      onStatusChange: (snapshot) => events.push(snapshot),
    });
    expect(await provider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    const started = await provider.start();
    expect(started).toMatchObject({
      ok: true,
      status: { phase: 'waiting_for_login', daemonVersion: '2.1.1', errorCode: null },
    });
    if (!started.ok) {
      return;
    }
    const code = claimCodeFrom(started.status.loginLink);
    const running = await waitForStatus(provider, (status) => status.phase === 'running');
    expect(running.loginLink).toBeNull();
    expect(setupCount).toBe(3);
    const setupCalls = calls.filter((call) => call.url === 'https://api.playit.gg/claim/setup');
    const exchangeCalls = calls.filter((call) => call.url === 'https://api.playit.gg/claim/exchange');
    expect(setupCalls).toHaveLength(3);
    expect(exchangeCalls).toHaveLength(1);
    for (const call of calls) {
      expect(call.init.method).toBe('POST');
      expect(call.init.redirect).toBe('error');
      expect(call.init.signal).toBeInstanceOf(AbortSignal);
      expect(call.init.headers).toMatchObject({
        accept: 'application/json',
        'content-type': 'application/json',
      });
    }
    for (const call of setupCalls) {
      expect(JSON.parse(String(call.init.body))).toEqual({
        code,
        agent_type: 'assignable',
        version: 'playit 2.1.1',
      });
    }
    expect(JSON.parse(String(exchangeCalls[0]?.init.body))).toEqual({ code });
    expect(await readFile(path.join(binDir, 'set-secret.txt'), 'utf8')).toBe(SECRET);
    expect(JSON.stringify(await provider.getStatus())).not.toContain(SECRET);
    expect(JSON.stringify(events)).not.toContain(SECRET);
    expect(JSON.stringify(calls)).not.toContain(SECRET);
    expect(await provider.stop()).toMatchObject({ ok: true, status: { phase: 'stopped' } });
  });

  it('rejects invalid API data and invalid secret keys without sending set_secret', async () => {
    const root = await makeTempDir();
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', CLAIM_SUCCESS_SCRIPT);

    const fetchInvalidState = (async () =>
      jsonResponse({ status: 'success', data: 'SomethingElse' })) as unknown as typeof fetch;
    const invalidStateProvider = makeProvider(path.join(root, 'base1'), {
      fetchImpl: fetchInvalidState,
    });
    expect(await invalidStateProvider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    await invalidStateProvider.start();
    const invalidState = await waitForStatus(
      invalidStateProvider,
      (status) => status.errorCode === 'claim_invalid_data',
    );
    expect(invalidState.phase).toBe('waiting_for_login');
    expect(await invalidStateProvider.stop()).toMatchObject({ ok: true });

    let exchangeCalled = false;
    const fetchInvalidSecret = (async (input: unknown) => {
      if (String(input).endsWith('/claim/setup')) {
        return jsonResponse({ status: 'success', data: 'UserAccepted' });
      }
      exchangeCalled = true;
      return jsonResponse({
        status: 'success',
        data: { secret_key: 'RAW-BODY-DO-NOT-LEAK with space' },
      });
    }) as unknown as typeof fetch;
    const events: NetworkingStatusSnapshot[] = [];
    const invalidSecretProvider = makeProvider(path.join(root, 'base2'), {
      fetchImpl: fetchInvalidSecret,
      onStatusChange: (snapshot) => events.push(snapshot),
    });
    expect(await invalidSecretProvider.configureBinary?.(binaryPath, null)).toMatchObject({
      ok: true,
    });
    await invalidSecretProvider.start();
    const invalidSecret = await waitForStatus(
      invalidSecretProvider,
      (status) => status.errorCode === 'claim_invalid_data',
    );
    expect(exchangeCalled).toBe(true);
    expect(invalidSecret.phase).toBe('waiting_for_login');
    expect(JSON.stringify(await invalidSecretProvider.getStatus())).not.toContain(
      'RAW-BODY-DO-NOT-LEAK',
    );
    expect(JSON.stringify(events)).not.toContain('RAW-BODY-DO-NOT-LEAK');
    await expect(readFile(path.join(binDir, 'set-secret.txt'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await invalidSecretProvider.stop()).toMatchObject({ ok: true });

    const fetchOversized = (async () =>
      new Response(JSON.stringify({ status: 'success', data: 'x'.repeat(20 * 1024) }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const oversizedProvider = makeProvider(path.join(root, 'base3'), {
      fetchImpl: fetchOversized,
    });
    expect(await oversizedProvider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    await oversizedProvider.start();
    const oversized = await waitForStatus(
      oversizedProvider,
      (status) => status.errorCode === 'claim_invalid_data',
    );
    expect(oversized.phase).toBe('waiting_for_login');
    expect(await oversizedProvider.stop()).toMatchObject({ ok: true });
  });

  it('surfaces UserRejected from setup and from exchange', async () => {
    const root = await makeTempDir();
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', CLAIM_SUCCESS_SCRIPT);

    let exchangeCalled = false;
    const fetchSetupReject = (async (input: unknown) => {
      if (String(input).endsWith('/claim/exchange')) {
        exchangeCalled = true;
      }
      return jsonResponse({ status: 'success', data: 'UserRejected' });
    }) as unknown as typeof fetch;
    const setupRejectProvider = makeProvider(path.join(root, 'base1'), {
      fetchImpl: fetchSetupReject,
    });
    expect(await setupRejectProvider.configureBinary?.(binaryPath, null)).toMatchObject({
      ok: true,
    });
    await setupRejectProvider.start();
    const rejectedSetup = await waitForStatus(
      setupRejectProvider,
      (status) => status.errorCode === 'claim_rejected',
    );
    expect(rejectedSetup.phase).toBe('waiting_for_login');
    expect(exchangeCalled).toBe(false);
    expect(await setupRejectProvider.stop()).toMatchObject({ ok: true });

    const fetchExchangeReject = (async (input: unknown) => {
      if (String(input).endsWith('/claim/setup')) {
        return jsonResponse({ status: 'success', data: 'UserAccepted' });
      }
      return jsonResponse({ status: 'fail', data: 'UserRejected' }, 400);
    }) as unknown as typeof fetch;
    const exchangeRejectProvider = makeProvider(path.join(root, 'base2'), {
      fetchImpl: fetchExchangeReject,
    });
    expect(await exchangeRejectProvider.configureBinary?.(binaryPath, null)).toMatchObject({
      ok: true,
    });
    await exchangeRejectProvider.start();
    const rejectedExchange = await waitForStatus(
      exchangeRejectProvider,
      (status) => status.errorCode === 'claim_rejected',
    );
    expect(rejectedExchange.phase).toBe('waiting_for_login');
    await expect(readFile(path.join(binDir, 'set-secret.txt'), 'utf8')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    expect(await exchangeRejectProvider.stop()).toMatchObject({ ok: true });
  });

  it('reports offline and timeout errors while staying in waiting_for_login', async () => {
    const root = await makeTempDir();
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', CLAIM_SUCCESS_SCRIPT);

    const fetchOffline = (async () => {
      throw new TypeError('network down');
    }) as unknown as typeof fetch;
    const offlineProvider = makeProvider(path.join(root, 'base1'), {
      fetchImpl: fetchOffline,
      claimFlowTimeoutMs: 120,
    });
    expect(await offlineProvider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    await offlineProvider.start();
    const offlineStatus = await waitForStatus(
      offlineProvider,
      (status) => status.errorCode === 'claim_offline',
    );
    expect(offlineStatus.phase).toBe('waiting_for_login');
    expect(await offlineProvider.stop()).toMatchObject({ ok: true });

    const fetchTimeout = ((_input: unknown, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (signal === undefined || signal === null) {
          reject(new Error('missing signal'));
          return;
        }
        if (signal.aborted) {
          reject(new Error('aborted'));
          return;
        }
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      })) as unknown as typeof fetch;
    const timeoutProvider = makeProvider(path.join(root, 'base2'), {
      fetchImpl: fetchTimeout,
      claimRequestTimeoutMs: 30,
      claimFlowTimeoutMs: 150,
    });
    expect(await timeoutProvider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    await timeoutProvider.start();
    const timeoutStatus = await waitForStatus(
      timeoutProvider,
      (status) => status.errorCode === 'claim_timeout',
    );
    expect(timeoutStatus.phase).toBe('waiting_for_login');
    expect(await timeoutProvider.stop()).toMatchObject({ ok: true });
  });

  it('aborts the claim request immediately on stop, shutdown and daemon exit', async () => {
    const root = await makeTempDir();
    const binDir = path.join(root, 'bin');
    const binaryPath = await writeScript(binDir, 'playitd.exe', CLAIM_SUCCESS_SCRIPT);
    const makeHangingFetch = (): { fetchImpl: typeof fetch; signals: AbortSignal[] } => {
      const signals: AbortSignal[] = [];
      const fetchImpl = ((_input: unknown, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (signal === undefined || signal === null) {
            reject(new Error('missing signal'));
            return;
          }
          signals.push(signal);
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        })) as unknown as typeof fetch;
      return { fetchImpl, signals };
    };

    const stopFetch = makeHangingFetch();
    const stopProvider = makeProvider(path.join(root, 'base1'), {
      fetchImpl: stopFetch.fetchImpl,
      claimRequestTimeoutMs: 5000,
    });
    expect(await stopProvider.configureBinary?.(binaryPath, null)).toMatchObject({ ok: true });
    await stopProvider.start();
    await waitForCondition(() => stopFetch.signals.length > 0);
    expect(stopFetch.signals[0]?.aborted).toBe(false);
    expect(await stopProvider.stop()).toMatchObject({ ok: true, status: { phase: 'stopped' } });
    expect(stopFetch.signals[0]?.aborted).toBe(true);

    const shutdownFetch = makeHangingFetch();
    const shutdownProvider = makeProvider(path.join(root, 'base2'), {
      fetchImpl: shutdownFetch.fetchImpl,
      claimRequestTimeoutMs: 5000,
    });
    expect(await shutdownProvider.configureBinary?.(binaryPath, null)).toMatchObject({
      ok: true,
    });
    await shutdownProvider.start();
    await waitForCondition(() => shutdownFetch.signals.length > 0);
    await shutdownProvider.shutdown();
    expect(shutdownFetch.signals[0]?.aborted).toBe(true);

    const exitDir = path.join(root, 'exit-bin');
    const exitBinary = await writeScript(exitDir, 'playitd.exe', EXIT_AFTER_WAIT_SCRIPT);
    const exitFetch = makeHangingFetch();
    const exitProvider = makeProvider(path.join(root, 'base3'), {
      fetchImpl: exitFetch.fetchImpl,
      claimRequestTimeoutMs: 5000,
    });
    expect(await exitProvider.configureBinary?.(exitBinary, null)).toMatchObject({ ok: true });
    await exitProvider.start();
    await waitForCondition(() => exitFetch.signals.length > 0);
    const failed = await waitForStatus(exitProvider, (status) => status.phase === 'error');
    expect(failed.errorCode).toBe('daemon_error');
    expect(exitFetch.signals[0]?.aborted).toBe(true);
  });
});
