import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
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

function buildZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = Buffer.from(file.content, 'utf8');
    const checksum = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    localParts.push(local, data);
    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    offset += 30 + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, centralDirectory, eocd]);
}

function buildZip64(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const data = Buffer.from(file.content, 'utf8');
    const checksum = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt32LE(checksum, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    localParts.push(local, data);
    const extra = Buffer.alloc(4 + 24);
    extra.writeUInt16LE(0x0001, 0);
    extra.writeUInt16LE(24, 2);
    extra.writeBigUInt64LE(BigInt(data.length), 4);
    extra.writeBigUInt64LE(BigInt(data.length), 12);
    extra.writeBigUInt64LE(BigInt(offset), 20);
    const central = Buffer.alloc(46 + name.length + extra.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(45, 4);
    central.writeUInt16LE(45, 6);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(checksum, 16);
    central.writeUInt32LE(0xffffffff, 20);
    central.writeUInt32LE(0xffffffff, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(0xffffffff, 42);
    name.copy(central, 46);
    extra.copy(central, 46 + name.length);
    centralParts.push(central);
    offset += 30 + name.length + data.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const zip64Eocd = Buffer.alloc(56);
  zip64Eocd.writeUInt32LE(0x06064b50, 0);
  zip64Eocd.writeBigUInt64LE(44n, 4);
  zip64Eocd.writeUInt16LE(45, 12);
  zip64Eocd.writeUInt16LE(45, 14);
  zip64Eocd.writeBigUInt64LE(BigInt(files.length), 24);
  zip64Eocd.writeBigUInt64LE(BigInt(files.length), 32);
  zip64Eocd.writeBigUInt64LE(BigInt(centralDirectory.length), 40);
  zip64Eocd.writeBigUInt64LE(BigInt(offset), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(offset + centralDirectory.length), 8);
  locator.writeUInt32LE(1, 16);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0xffff, 8);
  eocd.writeUInt16LE(0xffff, 10);
  eocd.writeUInt32LE(0xffffffff, 12);
  eocd.writeUInt32LE(0xffffffff, 16);
  return Buffer.concat([...localParts, centralDirectory, zip64Eocd, locator, eocd]);
}

function buildManifest(overrides: Partial<Record<string, string>> = {}): string {
  const values = {
    name: 'CubiDock.CubiDock',
    publisher: 'CN=49AB26FD-49BE-4A13-9447-A35068DFB0B9',
    arch: 'x64',
    publisherDisplayName: 'CubiDock',
    applicationId: 'CubiDock',
    capability: '<rescap:Capability Name="runFullTrust"/>',
    ...overrides,
  };
  return `<?xml version="1.0" encoding="utf-8"?>
<Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10">
  <Identity Name="${values.name}" ProcessorArchitecture="${values.arch}" Publisher="${values.publisher}" Version="0.1.1.0" />
  <Properties>
    <DisplayName>CubiDock</DisplayName>
    <PublisherDisplayName>${values.publisherDisplayName}</PublisherDisplayName>
  </Properties>
  <Capabilities>
    ${values.capability}
  </Capabilities>
  <Applications>
    <Application Id="${values.applicationId}" Executable="CubiDock.exe" EntryPoint="Windows.FullTrustApplication"></Application>
  </Applications>
</Package>`;
}

async function runAppxVerification(
  files: Array<{ name: string; content: string }> | Buffer,
): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'cubidock-appx-'));
  try {
    const appxPath = path.join(dir, 'CubiDock-test-store.appx');
    await writeFile(appxPath, Buffer.isBuffer(files) ? files : buildZip(files));
    const result = spawnSync(
      process.execPath,
      [path.join(rootDir, 'scripts', 'verify-package.mjs'), '--appx', appxPath],
      { cwd: rootDir, encoding: 'utf8' },
    );
    return { status: result.status, stdout: String(result.stdout), stderr: String(result.stderr) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe('Microsoft Store appx verification', () => {
  it('accepts an appx with the expected manifest and no Minecraft/JAR/Bedrock/Playit files', async () => {
    const result = await runAppxVerification([
      { name: 'AppxManifest.xml', content: buildManifest() },
      { name: 'CubiDock.exe', content: 'stub' },
      { name: 'resources/app.asar', content: 'asar' },
    ]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('Store AppX verification passed');
    expect(result.stdout).toContain('NOT VERIFIED');
  });

  it('rejects wrong manifest identity values', async () => {
    const cases: Array<Partial<Record<string, string>>> = [
      { name: 'Other.App' },
      { publisher: 'CN=WRONG' },
      { arch: 'x86' },
      { publisherDisplayName: 'Other' },
      { applicationId: 'Other' },
      { capability: '<Capability Name="internetClient"/>' },
    ];
    for (const overrides of cases) {
      const result = await runAppxVerification([
        { name: 'AppxManifest.xml', content: buildManifest(overrides) },
      ]);
      expect(result.status, JSON.stringify(overrides)).not.toBe(0);
      expect(result.stderr, JSON.stringify(overrides)).toContain('Package verification failed');
    }
  });

  it('accepts manifest capability forms written by makeappx', async () => {
    for (const capability of [
      '<rescap:Capability Name="runFullTrust" />',
      '<rescap:Capability Name="runFullTrust"></rescap:Capability>',
    ]) {
      const result = await runAppxVerification([
        { name: 'AppxManifest.xml', content: buildManifest({ capability }) },
      ]);
      expect(result.status, `${capability}\n${result.stderr}`).toBe(0);
    }
  });

  it('rejects an appx without AppxManifest.xml or with Minecraft/JAR/Bedrock/Playit files', async () => {
    const missingManifest = await runAppxVerification([
      { name: 'CubiDock.exe', content: 'stub' },
    ]);
    expect(missingManifest.status).not.toBe(0);
    expect(missingManifest.stderr).toContain('AppxManifest.xml');
    const forbiddenEntries = [
      'resources/server.jar',
      'resources/bedrock_server.exe',
      'resources/playitd-windows-x86_64-signed.exe',
      'resources/bedrock-server-1.26.71.1.zip',
    ];
    for (const name of forbiddenEntries) {
      const result = await runAppxVerification([
        { name: 'AppxManifest.xml', content: buildManifest() },
        { name, content: 'forbidden' },
      ]);
      expect(result.status, name).not.toBe(0);
      expect(result.stderr, name).toContain('found inside the appx');
    }
  });
});

describe('Microsoft Store appx ZIP64 verification', () => {
  it('accepts a valid ZIP64 appx with locator, record and 0x0001 extra field', async () => {
    const result = await runAppxVerification(
      buildZip64([
        { name: 'AppxManifest.xml', content: buildManifest() },
        { name: 'CubiDock.exe', content: 'stub' },
        { name: 'resources/app.asar', content: 'asar' },
      ]),
    );
    expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(0);
    expect(result.stdout).toContain('Store AppX verification passed');
  });

  it('rejects a wrong manifest or forbidden files inside a ZIP64 appx', async () => {
    const wrongManifest = await runAppxVerification(
      buildZip64([
        { name: 'AppxManifest.xml', content: buildManifest({ publisher: 'CN=WRONG' }) },
      ]),
    );
    expect(wrongManifest.status).not.toBe(0);
    expect(wrongManifest.stderr).toContain('Identity Publisher');
    const forbidden = await runAppxVerification(
      buildZip64([
        { name: 'AppxManifest.xml', content: buildManifest() },
        { name: 'resources/server.jar', content: 'forbidden' },
      ]),
    );
    expect(forbidden.status).not.toBe(0);
    expect(forbidden.stderr).toContain('found inside the appx');
  });

  it('rejects truncated ZIP64 data and ZIP64 fields without a locator', async () => {
    const valid = buildZip64([
      { name: 'AppxManifest.xml', content: buildManifest() },
    ]);
    const truncated = valid.subarray(0, valid.length - 10);
    const truncatedResult = await runAppxVerification(Buffer.from(truncated));
    expect(truncatedResult.status).not.toBe(0);
    const noLocator = Buffer.from(valid);
    noLocator.writeUInt32LE(0, noLocator.length - 22 - 20);
    const noLocatorResult = await runAppxVerification(noLocator);
    expect(noLocatorResult.status).not.toBe(0);
    expect(noLocatorResult.stderr).toContain('locator');
  });
});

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
    expect(result.status, `${result.stderr}\n${result.stdout}`).toBe(0);
    expect(String(result.stdout)).toContain('Store packaging preflight passed');
    expect(String(result.stdout)).toContain('CubiDock-');
    expect(String(result.stdout)).toContain('-windows-x64-store.appx');
    expect(String(result.stdout)).toContain('--check did not require dist/');
    expect(String(result.stdout)).toContain('did not run a Windows AppX build');
    if (process.platform !== 'win32') {
      expect(String(result.stdout)).toContain('NOT VERIFIED on');
    }
  });
});
