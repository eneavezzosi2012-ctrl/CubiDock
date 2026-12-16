import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { IPC_CHANNELS } from '../../src/shared/ipc';

const source = readFileSync(new URL('../../src/preload/index.ts', import.meta.url), 'utf8');

describe('preload contract', () => {
  it('uses inline channel strings that match the shared IPC channels', () => {
    for (const channel of Object.values(IPC_CHANNELS)) {
      expect(source).toContain(`'${channel}'`);
    }
  });

  it('keeps all runtime imports limited to electron', () => {
    const runtimeImports = source
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('import ') && !line.startsWith('import type '));
    expect(runtimeImports.length).toBeGreaterThan(0);
    for (const line of runtimeImports) {
      expect(line).toMatch(/from\s+['"]electron['"]/);
    }
    const codeWithoutComments = source
      .split('\n')
      .filter((line) => !line.trim().startsWith('//'))
      .join('\n');
    expect(codeWithoutComments).not.toMatch(/\brequire\s*\(/);
    expect(codeWithoutComments).not.toMatch(/from\s+['"]node:/);
  });

  it('exposes only the narrow cubidock API, never raw ipcRenderer', () => {
    expect(source).toContain("contextBridge.exposeInMainWorld('cubidock', api)");
    expect(source).not.toMatch(/exposeInMainWorld\s*\(\s*['"]cubidock['"]\s*,\s*ipcRenderer/);
    expect(source).not.toMatch(/exposeInMainWorld\s*\(\s*['"][^'"]+['"]\s*,\s*(ipcRenderer|\{)/);
    expect(source).toContain('settings:');
    expect(source).toContain('dialog:');
    expect(source).toContain('get:');
    expect(source).toContain('update:');
    expect(source).toContain('selectDirectory:');
    expect(source).not.toMatch(/ipcRenderer\.send(Sync)?\s*\(/);
    expect(source).not.toMatch(/ipcRenderer\.on\s*\(/);
  });
});
