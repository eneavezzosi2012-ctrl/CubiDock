import { chmod, mkdtemp, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  readServerProperties,
  saveServerProperties,
} from '../../src/modules/file-management/server-properties-service';
import type { ServerPropertiesFields } from '../../src/shared/server-properties';

const options = { platform: 'posix' as const };
const tempDirs: string[] = [];

const FIELDS: ServerPropertiesFields = {
  port: '25565',
  maxPlayers: '20',
  gameMode: 'survival',
  difficulty: 'easy',
  worldName: 'world',
  motd: 'A Minecraft Server',
  onlineMode: 'true',
  pvp: 'true',
  viewDistance: '10',
  whiteList: 'false',
};

const VALID_FILE = [
  '#Minecraft server properties',
  '#keep this comment',
  'custom-option=preserved',
  'server-port=25565',
  'max-players=20',
  'gamemode=survival',
  'difficulty=easy',
  'level-name=world',
  'motd=A Minecraft Server',
  'online-mode=true',
  'pvp=true',
  'view-distance=10',
  'white-list=false',
  '',
].join('\n');

async function makeDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-props-'));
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

describe('server.properties service with real files', () => {
  it('reads and saves a real server.properties preserving comments and unknown keys', async () => {
    const root = await makeDir();
    await writeFile(path.join(root, 'server.properties'), VALID_FILE, 'utf8');
    const read = await readServerProperties(root, options);
    expect(read).toMatchObject({
      ok: true,
      fields: FIELDS,
      issues: [],
      hasStructuralErrors: false,
      hasInvalidValues: false,
    });
    const saved = await saveServerProperties(
      root,
      { ...FIELDS, port: '25570', motd: 'Updated MOTD', whiteList: 'true' },
      options,
    );
    expect(saved).toEqual({ ok: true });
    const disk = await readFile(path.join(root, 'server.properties'), 'utf8');
    expect(disk).toContain('#keep this comment\ncustom-option=preserved\n');
    expect(disk).toContain('server-port=25570\n');
    expect(disk).toContain('motd=Updated MOTD\n');
    expect(disk).toContain('white-list=true\n');
    const reread = await readServerProperties(root, options);
    expect(reread.ok).toBe(true);
    if (reread.ok) {
      expect(reread.fields).toMatchObject({ port: '25570', motd: 'Updated MOTD', whiteList: 'true' });
      expect(reread.issues).toEqual([]);
    }
  });

  it('preserves the existing file mode on POSIX atomic saves', async () => {
    if (process.platform === 'win32') {
      return;
    }
    const dir = await makeDir();
    const filePath = path.join(dir, 'server.properties');
    await writeFile(filePath, VALID_FILE, 'utf8');
    await chmod(filePath, 0o640);
    const saved = await saveServerProperties(dir, FIELDS, options);
    expect(saved).toEqual({ ok: true });
    expect((await stat(filePath)).mode & 0o777).toBe(0o640);
  });

  it('detects invalid configuration and refuses to save structural errors or invalid fields', async () => {
    const root = await makeDir();
    const invalidFile = VALID_FILE.replace('server-port=25565', 'server-port=70000');
    await writeFile(path.join(root, 'server.properties'), invalidFile, 'utf8');
    const read = await readServerProperties(root, options);
    expect(read.ok).toBe(true);
    if (read.ok) {
      expect(read.hasInvalidValues).toBe(true);
      expect(read.issues).toContainEqual({ code: 'invalid_value', line: 4, key: 'server-port' });
    }
    // Fixing the invalid field is allowed.
    expect(await saveServerProperties(root, FIELDS, options)).toEqual({ ok: true });

    const structural = `${VALID_FILE}pvp=false\n`;
    await writeFile(path.join(root, 'server.properties'), structural, 'utf8');
    expect(await saveServerProperties(root, FIELDS, options)).toEqual({
      ok: false,
      error: { code: 'structural_error' },
    });
    expect(await saveServerProperties(root, { ...FIELDS, port: '0' }, options)).toEqual({
      ok: false,
      error: { code: 'invalid_fields' },
    });
  });

  it('reports a missing file, a symlinked file and invalid encoding', async () => {
    const root = await makeDir();
    expect(await readServerProperties(root, options)).toEqual({
      ok: false,
      error: { code: 'missing' },
    });
    expect(await saveServerProperties(root, FIELDS, options)).toEqual({
      ok: false,
      error: { code: 'missing' },
    });

    const outside = await makeDir();
    const externalFile = path.join(outside, 'real.properties');
    await writeFile(externalFile, VALID_FILE, 'utf8');
    await symlink(externalFile, path.join(root, 'server.properties'));
    expect(await readServerProperties(root, options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await saveServerProperties(root, FIELDS, options)).toEqual({
      ok: false,
      error: { code: 'symlink' },
    });
    expect(await readFile(externalFile, 'utf8')).toBe(VALID_FILE);

    await rm(path.join(root, 'server.properties'));
    await writeFile(path.join(root, 'server.properties'), Buffer.from([0xff, 0xfe, 0x00]));
    expect(await readServerProperties(root, options)).toEqual({
      ok: false,
      error: { code: 'invalid_encoding' },
    });
  });
});
