import { chmod, mkdtemp, mkdir, readFile, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deleteEntry,
  listDirectory,
  readTextFile,
  saveTextFile,
} from '../../src/modules/file-management/file-service';
import { MAX_EDITABLE_FILE_BYTES } from '../../src/shared/file-manager';

const options = { platform: 'posix' as const };
const tempDirs: string[] = [];

async function makeServerDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-files-'));
  tempDirs.push(dir);
  await writeFile(path.join(dir, 'server.jar'), 'binary-jar', 'utf8');
  await writeFile(path.join(dir, 'eula.txt'), 'eula=true\n', 'utf8');
  await writeFile(path.join(dir, 'server.properties'), 'server-port=25565\n', 'utf8');
  await writeFile(path.join(dir, 'notes.txt'), 'hello world\n', 'utf8');
  await writeFile(path.join(dir, 'script.sh'), 'echo no\n', 'utf8');
  await mkdir(path.join(dir, 'logs'));
  await writeFile(path.join(dir, 'logs', 'latest.log'), 'line one\n', 'utf8');
  await mkdir(path.join(dir, 'world'));
  await writeFile(path.join(dir, 'world', 'region.mca'), 'binary', 'utf8');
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

describe('file service: listing', () => {
  it('lists root entries with kinds, sizes and flags without following symlinks', async () => {
    const root = await makeServerDir();
    const result = await listDirectory(root, '', options);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path).toBe('');
    expect(result.truncated).toBe(false);
    expect(result.entries.map((entry) => entry.name)).toEqual([
      'logs',
      'world',
      'eula.txt',
      'notes.txt',
      'script.sh',
      'server.jar',
      'server.properties',
    ]);
    const byName = Object.fromEntries(result.entries.map((entry) => [entry.name, entry]));
    expect(byName['notes.txt']).toEqual({
      name: 'notes.txt',
      kind: 'file',
      size: 12,
      editable: true,
      protected: false,
    });
    expect(byName['server.properties']?.protected).toBe(true);
    expect(byName['server.properties']?.editable).toBe(false);
    expect(byName['server.jar']).toMatchObject({ editable: false, protected: true });
    expect(byName['script.sh']).toMatchObject({ editable: false, protected: false });
    expect(byName['logs']).toMatchObject({ kind: 'directory', editable: false, size: null });
  });

  it('lists a nested directory and rejects missing or non-directory targets', async () => {
    const root = await makeServerDir();
    const logs = await listDirectory(root, 'logs', options);
    expect(logs.ok).toBe(true);
    if (logs.ok) {
      expect(logs.path).toBe('logs');
      expect(logs.entries.map((entry) => entry.name)).toEqual(['latest.log']);
      expect(logs.entries[0]?.editable).toBe(true);
    }
    expect(await listDirectory(root, 'missing', options)).toEqual({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(await listDirectory(root, 'notes.txt', options)).toEqual({
      ok: false,
      error: { code: 'not_directory' },
    });
  });

  it('truncates listings over 2000 entries', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'cubidock-files-many-'));
    tempDirs.push(root);
    for (let index = 0; index < 2005; index += 1) {
      await writeFile(path.join(root, `f${String(index).padStart(4, '0')}.txt`), '', 'utf8');
    }
    const result = await listDirectory(root, '', options);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.entries).toHaveLength(2000);
      expect(result.truncated).toBe(true);
    }
  });
});

describe('file service: read and save', () => {
  it('reads an allowed text file and saves atomically without temp leftovers', async () => {
    const root = await makeServerDir();
    const read = await readTextFile(root, 'notes.txt', options);
    expect(read).toEqual({ ok: true, path: 'notes.txt', content: 'hello world\n', size: 12 });
    const saved = await saveTextFile(root, 'logs/latest.log', 'updated\nline two\n', options);
    expect(saved).toEqual({ ok: true });
    expect(await readFile(path.join(root, 'logs', 'latest.log'), 'utf8')).toBe('updated\nline two\n');
    const entries = await readdir(path.join(root, 'logs'));
    expect(entries).toEqual(['latest.log']);
  });

  it('preserves the existing file mode on POSIX atomic saves', async () => {
    if (process.platform === 'win32') {
      return;
    }
    const root = await makeServerDir();
    await chmod(path.join(root, 'notes.txt'), 0o644);
    expect(await saveTextFile(root, 'notes.txt', 'mode check\n', options)).toEqual({ ok: true });
    expect((await stat(path.join(root, 'notes.txt'))).mode & 0o777).toBe(0o644);
  });

  it('refuses protected, non-editable, binary, missing and oversized files', async () => {
    const root = await makeServerDir();
    for (const rel of ['server.jar', 'eula.txt', 'server.properties']) {
      expect(await readTextFile(root, rel, options), rel).toEqual({
        ok: false,
        error: { code: 'protected_file' },
      });
      expect(await saveTextFile(root, rel, 'changed', options), rel).toEqual({
        ok: false,
        error: { code: 'protected_file' },
      });
    }
    expect(await readTextFile(root, 'script.sh', options)).toEqual({
      ok: false,
      error: { code: 'not_editable' },
    });
    expect(await saveTextFile(root, 'script.sh', 'changed', options)).toEqual({
      ok: false,
      error: { code: 'not_editable' },
    });
    expect(await readTextFile(root, 'missing.txt', options)).toEqual({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(await saveTextFile(root, 'missing.txt', 'x', options)).toEqual({
      ok: false,
      error: { code: 'not_found' },
    });
    expect(await readTextFile(root, 'logs', options)).toEqual({
      ok: false,
      error: { code: 'not_file' },
    });
    await writeFile(path.join(root, 'binary.txt'), Buffer.from([0x61, 0x00, 0x62]));
    expect(await readTextFile(root, 'binary.txt', options)).toEqual({
      ok: false,
      error: { code: 'not_editable' },
    });
    await writeFile(path.join(root, 'invalid.txt'), Buffer.from([0xff, 0xfe, 0xfd]));
    expect(await readTextFile(root, 'invalid.txt', options)).toEqual({
      ok: false,
      error: { code: 'not_editable' },
    });
    await writeFile(path.join(root, 'large.txt'), 'a'.repeat(MAX_EDITABLE_FILE_BYTES + 1), 'utf8');
    expect(await readTextFile(root, 'large.txt', options)).toEqual({
      ok: false,
      error: { code: 'too_large' },
    });
    expect(await saveTextFile(root, 'notes.txt', 'a'.repeat(MAX_EDITABLE_FILE_BYTES + 1), options)).toEqual({
      ok: false,
      error: { code: 'too_large' },
    });
    expect(await saveTextFile(root, 'notes.txt', 42, options)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await saveTextFile(root, 'notes.txt', 'bad\u0000content', options)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
  });

  it('allows a file exactly at the size limit', async () => {
    const root = await makeServerDir();
    const content = 'a'.repeat(MAX_EDITABLE_FILE_BYTES);
    expect(await saveTextFile(root, 'notes.txt', content, options)).toEqual({ ok: true });
    const read = await readTextFile(root, 'notes.txt', options);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.size).toBe(MAX_EDITABLE_FILE_BYTES);
    }
  });
});

describe('file service: path traversal and symlink attacks', () => {
  it('rejects traversal, absolute, UNC, device-name and invalid paths on every operation', async () => {
    const root = await makeServerDir();
    for (const bad of ['../outside.txt', '/etc/passwd', 'logs/../../outside.txt', '\\\\srv\\share\\x', 'C:\\x.txt', 'CON', 'logs//latest.log']) {
      expect((await listDirectory(root, bad, options)).ok, bad).toBe(false);
      expect((await readTextFile(root, bad, options)).ok, bad).toBe(false);
      expect((await saveTextFile(root, bad, 'x', options)).ok, bad).toBe(false);
      expect((await deleteEntry(root, bad, true, options)).ok, bad).toBe(false);
    }
  });

  it('blocks a file symlink that points outside the server directory', async () => {
    const root = await makeServerDir();
    const outside = await mkdtemp(path.join(os.tmpdir(), 'cubidock-outside-'));
    tempDirs.push(outside);
    const secret = path.join(outside, 'secret.txt');
    await writeFile(secret, 'top secret\n', 'utf8');
    await symlink(secret, path.join(root, 'leak.txt'));
    expect(await readTextFile(root, 'leak.txt', options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await saveTextFile(root, 'leak.txt', 'overwrite', options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await deleteEntry(root, 'leak.txt', true, options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await readFile(secret, 'utf8')).toBe('top secret\n');
    const listing = await listDirectory(root, '', options);
    expect(listing.ok).toBe(true);
    if (listing.ok) {
      expect(listing.entries.find((entry) => entry.name === 'leak.txt')).toMatchObject({
        kind: 'symlink',
        editable: false,
      });
    }
  });

  it('blocks a directory symlink that points outside the server directory', async () => {
    const root = await makeServerDir();
    const outside = await mkdtemp(path.join(os.tmpdir(), 'cubidock-outside-dir-'));
    tempDirs.push(outside);
    await writeFile(path.join(outside, 'secret.txt'), 'top secret\n', 'utf8');
    await symlink(outside, path.join(root, 'linkdir'));
    expect(await listDirectory(root, 'linkdir', options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await readTextFile(root, 'linkdir/secret.txt', options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await saveTextFile(root, 'linkdir/new.txt', 'x', options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await deleteEntry(root, 'linkdir', true, options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await readFile(path.join(outside, 'secret.txt'), 'utf8')).toBe('top secret\n');
  });

  it('blocks symlinks even when they point inside the server directory', async () => {
    const root = await makeServerDir();
    await symlink(path.join(root, 'notes.txt'), path.join(root, 'alias.txt'));
    expect(await readTextFile(root, 'alias.txt', options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
  });

  it('refuses a symlinked server root directory', async () => {
    const realRoot = await makeServerDir();
    const parent = await mkdtemp(path.join(os.tmpdir(), 'cubidock-linkroot-'));
    tempDirs.push(parent);
    const linkedRoot = path.join(parent, 'server-link');
    await symlink(realRoot, linkedRoot);
    expect(await listDirectory(linkedRoot, '', options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
  });
});

describe('file service: deletion', () => {
  it('requires confirmed=true and deletes single files and empty folders only', async () => {
    const root = await makeServerDir();
    expect(await deleteEntry(root, 'notes.txt', false, options)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await deleteEntry(root, 'notes.txt', undefined, options)).toEqual({
      ok: false,
      error: { code: 'validation' },
    });
    expect(await readFile(path.join(root, 'notes.txt'), 'utf8')).toBe('hello world\n');
    expect(await deleteEntry(root, 'notes.txt', true, options)).toEqual({ ok: true });
    expect((await readdir(root)).includes('notes.txt')).toBe(false);

    expect(await deleteEntry(root, 'world', true, options)).toEqual({
      ok: false,
      error: { code: 'not_empty' },
    });
    await mkdir(path.join(root, 'empty'));
    expect(await deleteEntry(root, 'empty', true, options)).toEqual({ ok: true });
    expect((await readdir(root)).includes('empty')).toBe(false);

    for (const protectedName of ['server.jar', 'eula.txt', 'server.properties']) {
      expect(await deleteEntry(root, protectedName, true, options), protectedName).toEqual({
        ok: false,
        error: { code: 'protected_file' },
      });
      expect(await readFile(path.join(root, protectedName), 'utf8')).toBeTruthy();
    }
    expect(await deleteEntry(root, 'missing.txt', true, options)).toEqual({
      ok: false,
      error: { code: 'not_found' },
    });
  });
});
