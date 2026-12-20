import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { downloadServerJar } from '../../src/modules/server-management/download';

const tempDirs: string[] = [];
const servers: Server[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-download-'));
  tempDirs.push(dir);
  return dir;
}

async function startServer(
  handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void,
): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer(handler);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${String(address.port)}` };
}

function sha1Of(data: Buffer): string {
  return createHash('sha1').update(data).digest('hex');
}

afterEach(async () => {
  while (servers.length > 0) {
    const server = servers.pop();
    if (server !== undefined) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir !== undefined) {
      await rm(dir, { recursive: true, force: true });
    }
  }
});

function localAllowed(url: string): boolean {
  return url.startsWith('http://127.0.0.1:');
}

describe('downloadServerJar', () => {
  it('downloads with progress, verifies SHA-1 and leaves only server.jar', async () => {
    const content = Buffer.from('fake-server-jar-content-'.repeat(500));
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, {
        'content-type': 'application/java-archive',
        'content-length': String(content.length),
      });
      res.end(content);
    });
    const dir = await makeTempDir();
    const destination = path.join(dir, 'server.jar');
    const progress: Array<{ receivedBytes: number; totalBytes: number }> = [];
    const result = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: destination,
      allowedUrl: localAllowed,
      onProgress: (value) => progress.push(value),
    });
    expect(result).toEqual({ ok: true, bytes: content.length, sha1: sha1Of(content) });
    expect(await readFile(destination)).toEqual(content);
    expect(await readdir(dir)).toEqual(['server.jar']);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toEqual({
      receivedBytes: content.length,
      totalBytes: content.length,
    });
  });

  it('deletes the partial file on hash mismatch and leaves no server.jar', async () => {
    const content = Buffer.from('wrong-hash-content');
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(content.length) });
      res.end(content);
    });
    const dir = await makeTempDir();
    const destination = path.join(dir, 'server.jar');
    const result = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: '0'.repeat(40),
      size: content.length,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'hash_mismatch' } });
    expect(await readdir(dir)).toEqual([]);
  });

  it('rejects wrong size responses and cleans up', async () => {
    const content = Buffer.from('too-large-content');
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(content.length) });
      res.end(content);
    });
    const dir = await makeTempDir();
    const destination = path.join(dir, 'server.jar');

    const declaredMismatch = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length + 10,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(declaredMismatch).toMatchObject({ ok: false, error: { code: 'size_mismatch' } });
    expect(await readdir(dir)).toEqual([]);

    // Chunked response (no content-length) with more bytes than expected.
    const { baseUrl: chunkedUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'transfer-encoding': 'chunked' });
      res.write(content);
      res.end();
    });
    const overflow = await downloadServerJar({
      url: `${chunkedUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length - 1,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(overflow).toMatchObject({ ok: false, error: { code: 'size_mismatch' } });
    expect(await readdir(dir)).toEqual([]);
  });

  it('fails cleanly on a truncated response and then succeeds on retry', async () => {
    const content = Buffer.from('recovery-content-'.repeat(200));
    let fail = true;
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(content.length) });
      if (fail) {
        res.write(content.subarray(0, 50));
        res.socket?.destroy();
      } else {
        res.end(content);
      }
    });
    const dir = await makeTempDir();
    const destination = path.join(dir, 'server.jar');
    const first = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(first.ok).toBe(false);
    expect(await readdir(dir)).toEqual([]);

    fail = false;
    const second = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(second.ok).toBe(true);
    expect(await readFile(destination)).toEqual(content);
  });

  it('never overwrites an existing destination and rejects non-allowlisted URLs', async () => {
    const content = Buffer.from('new-content');
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(content.length) });
      res.end(content);
    });
    const dir = await makeTempDir();
    const destination = path.join(dir, 'server.jar');
    await writeFile(destination, 'keep-me', 'utf8');

    const exists = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(exists).toMatchObject({ ok: false, error: { code: 'exists' } });
    expect(await readFile(destination, 'utf8')).toBe('keep-me');

    const blocked = await downloadServerJar({
      url: 'https://example.com/server.jar',
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: path.join(dir, 'other.jar'),
    });
    expect(blocked).toMatchObject({ ok: false, error: { code: 'unsupported_host' } });

    const http = await downloadServerJar({
      url: 'http://piston-data.mojang.com/server.jar',
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: path.join(dir, 'other.jar'),
    });
    expect(http).toMatchObject({ ok: false, error: { code: 'unsupported_host' } });
  });

  it('refuses a symlinked partial file and leaves the target unchanged', async () => {
    const content = Buffer.from('safe-content');
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(content.length) });
      res.end(content);
    });
    const dir = await makeTempDir();
    const outsideDir = await makeTempDir();
    const outside = path.join(outsideDir, 'outside.txt');
    await writeFile(outside, 'keep-outside', 'utf8');
    const destination = path.join(dir, 'server.jar');
    await symlink(outside, `${destination}.part`);
    const result = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'io' } });
    expect(await readFile(outside, 'utf8')).toBe('keep-outside');
    await expect(stat(destination)).rejects.toThrow();
  });

  it('replaces a stale regular partial file and completes the download', async () => {
    const content = Buffer.from('fresh-content');
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(content.length) });
      res.end(content);
    });
    const dir = await makeTempDir();
    const destination = path.join(dir, 'server.jar');
    await writeFile(`${destination}.part`, 'stale-partial', 'utf8');
    const result = await downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: destination,
      allowedUrl: localAllowed,
    });
    expect(result).toEqual({ ok: true, bytes: content.length, sha1: sha1Of(content) });
    expect(await readFile(destination)).toEqual(content);
    expect(await readdir(dir)).toEqual(['server.jar']);
  });

  it('cleans up and reports cancellation via AbortSignal', async () => {
    const content = Buffer.from('slow-content');
    const { baseUrl } = await startServer((_req, res) => {
      res.writeHead(200, { 'content-length': String(content.length) });
      res.write(content.subarray(0, 4));
      setTimeout(() => res.end(content.subarray(4)), 500);
    });
    const dir = await makeTempDir();
    const controller = new AbortController();
    const pending = downloadServerJar({
      url: `${baseUrl}/server.jar`,
      sha1: sha1Of(content),
      size: content.length,
      destinationPath: path.join(dir, 'server.jar'),
      allowedUrl: localAllowed,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 50);
    const result = await pending;
    expect(result).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    expect(await readdir(dir)).toEqual([]);
  });
});
