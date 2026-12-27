import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface PackageJson {
  version: string;
  build: {
    artifactName: string;
    win: {
      artifactName: string;
      target: Array<{ target: string; arch: string[] }>;
    };
    nsis: { artifactName: string };
    appx: {
      identityName: string;
      publisher: string;
      publisherDisplayName: string;
      displayName: string;
      applicationId: string;
      languages: string[];
      capabilities: string[];
      artifactName: string;
    };
  };
}

async function readPackageJson(): Promise<PackageJson> {
  return JSON.parse(
    await readFile(path.join(rootDir, 'package.json'), 'utf8'),
  ) as PackageJson;
}

describe('Microsoft Store appx packaging config', () => {
  it('uses the exact Partner Center identity values and keeps the unsigned NSIS path', async () => {
    const pkg = await readPackageJson();
    expect(pkg.build.appx).toMatchObject({
      identityName: 'CubiDock.CubiDock',
      publisher: 'CN=49AB26FD-49BE-4A13-9447-A35068DFB0B9',
      publisherDisplayName: 'CubiDock',
      displayName: 'CubiDock',
      applicationId: 'CubiDock',
      languages: ['en-US'],
      capabilities: ['runFullTrust'],
      artifactName: 'CubiDock-${version}-windows-x64-store.appx',
    });
    expect(pkg.build.artifactName).toBe(
      'CubiDock-${version}-windows-x64-unsigned-setup.${ext}',
    );
    expect(pkg.build.win.artifactName).toBe(
      'CubiDock-${version}-windows-x64-unsigned-setup.${ext}',
    );
    expect(pkg.build.nsis.artifactName).toBe(
      'CubiDock-${version}-windows-x64-unsigned-setup.${ext}',
    );
    expect(pkg.build.win.target).toEqual([{ target: 'nsis', arch: ['x64'] }]);
  });

  it('ships original CubiDock PNG assets with the required AppX sizes', async () => {
    const expected: Array<[string, number, number]> = [
      ['StoreLogo.png', 50, 50],
      ['Square44x44Logo.png', 44, 44],
      ['Square150x150Logo.png', 150, 150],
      ['Wide310x150Logo.png', 310, 150],
      ['SmallTile.png', 71, 71],
      ['LargeTile.png', 310, 310],
    ];
    for (const [name, width, height] of expected) {
      const contents = await readFile(path.join(rootDir, 'build', 'appx', name));
      expect(contents.subarray(0, 8).equals(PNG_SIGNATURE), name).toBe(true);
      expect(contents.readUInt32BE(16), name).toBe(width);
      expect(contents.readUInt32BE(20), name).toBe(height);
    }
  });

  it('passes the Linux preflight with --check and does not build on this host', () => {
    const result = spawnSync(
      process.execPath,
      [path.join(rootDir, 'scripts', 'package-store.mjs'), '--check'],
      { cwd: rootDir, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    expect(String(result.stdout)).toContain('Store packaging preflight passed');
    expect(String(result.stdout)).toContain('CubiDock-');
    expect(String(result.stdout)).toContain('-windows-x64-store.appx');
    expect(String(result.stdout)).toContain('did not run a Windows AppX build');
    if (process.platform !== 'win32') {
      expect(String(result.stdout)).toContain('NOT VERIFIED on');
    }
  });
});
