import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const devScriptPath = path.join(rootDir, 'scripts', 'dev.mjs');

describe('dev launcher script', () => {
  it('uses Node with the TypeScript JS entrypoint instead of a Windows .cmd shim', async () => {
    const source = await readFile(devScriptPath, 'utf8');
    expect(source).toContain('process.execPath');
    expect(source).toContain("'typescript', 'bin', 'tsc'");
    expect(source).not.toContain('.cmd');
    expect(source).not.toContain('shell: true');
    expect(source).not.toContain("shell: isWindows");
    const checked = spawnSync(process.execPath, ['--check', devScriptPath], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    expect(checked.status).toBe(0);
  });
});
