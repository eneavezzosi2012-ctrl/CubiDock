import { describe, expect, it } from 'vitest';
import {
  hasEditableExtension,
  isEditableFileName,
  isProtectedFileName,
} from '../../src/shared/file-manager';
import type { DeletePathCheckOptions } from '../../src/shared/server-delete';
import { checkDeletableDirectory } from '../../src/modules/server-management/delete-path-safety';
import {
  formatConsoleLine,
  formatConsoleTime,
  validateConsoleCommand,
} from '../../src/shared/server-console';
import { isWindowsDeviceName, validateRelativePath } from '../../src/modules/file-management/path-safety';

describe('validateRelativePath', () => {
  it('accepts normal nested paths and root when allowed', () => {
    expect(validateRelativePath('logs/latest.log')).toEqual({
      ok: true,
      relative: 'logs/latest.log',
      segments: ['logs', 'latest.log'],
    });
    expect(validateRelativePath('world/level.dat')).toEqual({
      ok: true,
      relative: 'world/level.dat',
      segments: ['world', 'level.dat'],
    });
    expect(validateRelativePath('', { allowRoot: true })).toEqual({
      ok: true,
      relative: '',
      segments: [],
    });
  });

  it('rejects traversal, empty segments, dot segments and non-strings', () => {
    for (const value of [
      '',
      '..',
      '../secret.txt',
      'a/../../b',
      'a/./b',
      'a//b',
      'a/',
      '/etc/passwd',
      'logs/../server.jar',
      42,
      null,
      undefined,
    ]) {
      expect(validateRelativePath(value).ok, String(value)).toBe(false);
    }
    expect(validateRelativePath('', { allowRoot: false }).ok).toBe(false);
  });

  it('rejects absolute, UNC, drive and backslash paths', () => {
    for (const value of [
      'C:\\Windows\\system.ini',
      'C:/Windows/system.ini',
      'c:file.txt',
      '\\\\server\\share\\file.txt',
      '//server/share/file.txt',
      'logs\\latest.log',
      'a:b.txt',
    ]) {
      expect(validateRelativePath(value).ok, value).toBe(false);
    }
  });

  it('rejects control characters and overlong paths', () => {
    expect(validateRelativePath('a\u0000b.txt').ok).toBe(false);
    expect(validateRelativePath('a\nb.txt').ok).toBe(false);
    expect(validateRelativePath(`${'a'.repeat(300)}/b.txt`).ok).toBe(false);
    expect(validateRelativePath('a'.repeat(1025)).ok).toBe(false);
  });

  it('rejects Windows device names and trailing dots or spaces', () => {
    for (const value of [
      'CON',
      'con.txt',
      'NUL',
      'NUL.txt',
      'aux.log',
      'COM1',
      'com9.txt',
      'LPT1',
      'lpt9.log',
      'logs/PRN',
      'logs/prn.json',
      'folder./x.txt',
      'folder /x.txt',
      'file.txt.',
      'file.txt ',
    ]) {
      expect(validateRelativePath(value).ok, value).toBe(false);
    }
    expect(isWindowsDeviceName('console.txt')).toBe(false);
    expect(validateRelativePath('logs/lpt9.log').ok).toBe(false);
    expect(validateRelativePath('logs/lpt.log').ok).toBe(true);
  });
});

describe('file type and protection rules', () => {
  it('allows only the approved editable extensions', () => {
    for (const name of [
      'notes.txt',
      'server.properties',
      'config.json',
      'config.yml',
      'config.yaml',
      'app.conf',
      'app.cfg',
      'latest.log',
      'functions.mcfunction',
      'README.md',
      'NOTES.TXT',
    ]) {
      expect(hasEditableExtension(name), name).toBe(true);
    }
    for (const name of ['server.jar', 'world.mca', 'level.dat', 'image.png', 'script.sh', '.txt', 'noext']) {
      expect(hasEditableExtension(name), name).toBe(false);
    }
  });

  it('protects server.jar, eula.txt and server.properties', () => {
    expect(isProtectedFileName('server.jar')).toBe(true);
    expect(isProtectedFileName('SERVER.JAR')).toBe(true);
    expect(isProtectedFileName('eula.txt')).toBe(true);
    expect(isProtectedFileName('server.properties')).toBe(true);
    expect(isProtectedFileName('Server.Properties')).toBe(true);
    expect(isProtectedFileName('other.properties')).toBe(false);
    expect(isEditableFileName('server.properties')).toBe(false);
    expect(isEditableFileName('eula.txt')).toBe(false);
    expect(isEditableFileName('notes.txt')).toBe(true);
  });
});

describe('checkDeletableDirectory', () => {
  const posix: DeletePathCheckOptions = {
    platform: 'posix',
    homeDir: '/home/user',
    protectedDirectories: [
      '/home/user/Documents/CubiDock/servers',
      '/home/user/Downloads/CubiDock',
      '/home/user/.config/CubiDock',
    ],
  };

  it('accepts a registered-looking server directory inside the default server directory', () => {
    expect(checkDeletableDirectory('/home/user/Documents/CubiDock/servers/my-server', posix)).toEqual({
      ok: true,
      normalized: '/home/user/Documents/CubiDock/servers/my-server',
    });
    expect(checkDeletableDirectory('/tmp/cubidock-test-abc/server', posix).ok).toBe(true);
  });

  it('rejects root, direct children of root, home, ancestors and protected directories', () => {
    for (const dir of [
      '/',
      '/home',
      '/tmp',
      '/etc',
      '/home/user',
      '/home/user/Documents/CubiDock/servers',
      '/home/user/Documents/CubiDock',
      '/home/user/Documents',
      '/home/user/.config/CubiDock',
      '/home/user/.config',
      '/home/user/Downloads/CubiDock',
    ]) {
      expect(checkDeletableDirectory(dir, posix).ok, dir).toBe(false);
    }
  });

  it('rejects well-known system directories and paths inside them', () => {
    for (const dir of ['/etc/conf', '/usr/share/app', '/var/lib/data', '/bin/tool', '/proc/1']) {
      expect(checkDeletableDirectory(dir, posix).ok, dir).toBe(false);
    }
  });

  it('rejects invalid values, relative paths, control characters and null bytes', () => {
    for (const dir of ['', 'relative/path', '../x', '/tmp/a\u0000b', 123, null, undefined]) {
      expect(checkDeletableDirectory(dir, posix).ok, String(dir)).toBe(false);
    }
  });

  it('applies pure-logic Windows rules (not verified on real Windows)', () => {
    const win: DeletePathCheckOptions = {
      platform: 'win32',
      homeDir: 'C:\\Users\\user',
      protectedDirectories: ['C:\\Users\\user\\Documents\\CubiDock\\servers'],
    };
    expect(checkDeletableDirectory('C:\\Users\\user\\Documents\\CubiDock\\servers\\my-server', win)).toEqual({
      ok: true,
      normalized: 'C:\\Users\\user\\Documents\\CubiDock\\servers\\my-server',
    });
    for (const dir of [
      'C:\\',
      'C:\\Windows',
      'C:\\Windows\\System32\\cfg',
      'C:\\Users',
      'C:\\Users\\user',
      'C:\\Users\\user\\Documents\\CubiDock\\servers',
      'C:\\Users\\user\\Documents',
      'C:\\Temp',
      '\\\\server\\share\\folder',
      'D:\\Program Files\\App',
    ]) {
      expect(checkDeletableDirectory(dir, win).ok, dir).toBe(false);
    }
  });
});

describe('console command validation and formatting', () => {
  it('accepts trimmed single-line commands within the limit', () => {
    expect(validateConsoleCommand('  list  ')).toEqual({ ok: true, command: 'list' });
    expect(validateConsoleCommand('say Hello world')).toEqual({
      ok: true,
      command: 'say Hello world',
    });
    expect(validateConsoleCommand('a'.repeat(512)).ok).toBe(true);
  });

  it('rejects newlines, control characters, empty, non-string and overlong commands', () => {
    for (const value of ['', '   ', 'stop\nop test', 'stop\r\nop test', 'say a\tb', 'x'.repeat(513), 5, null]) {
      expect(validateConsoleCommand(value).ok, String(value)).toBe(false);
    }
  });

  it('formats local HH:mm:ss timestamps and console lines', () => {
    const timestamp = new Date(2026, 11, 18, 9, 5, 7).toISOString();
    expect(formatConsoleTime(timestamp)).toBe('09:05:07');
    expect(formatConsoleTime('not-a-date')).toBe('--:--:--');
    expect(
      formatConsoleLine({
        serverId: 'id',
        seq: 1,
        timestamp,
        stream: 'stdout',
        text: 'Done (1.2s)!',
      }),
    ).toBe('[09:05:07] Done (1.2s)!');
  });
});
