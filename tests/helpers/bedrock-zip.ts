import { deflateRawSync } from 'node:zlib';
import { crc32 } from '../../src/modules/bedrock-runtime/zip';

export interface FixtureZipEntry {
  name: string;
  data?: Buffer | string;
  method?: number;
  flags?: number;
  externalAttributes?: number;
  localName?: string;
  localFlags?: number;
  localMethod?: number;
  localCrc?: number;
  localCompressedSize?: number;
  localUncompressedSize?: number;
  centralCrc?: number;
  centralCompressedSize?: number;
  centralUncompressedSize?: number;
  centralExtra?: Buffer;
  localExtra?: Buffer;
  compressedData?: Buffer;
  useDataDescriptor?: boolean;
}

export interface FixtureZipOptions {
  entriesTotal?: number;
  comment?: Buffer;
}

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;

export function buildFixtureZip(
  entries: readonly FixtureZipEntry[],
  options: FixtureZipOptions = {},
): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, 'utf8');
    const data =
      typeof entry.data === 'string'
        ? Buffer.from(entry.data, 'utf8')
        : (entry.data ?? Buffer.alloc(0));
    const method = entry.method ?? 0;
    const compressed =
      entry.compressedData ??
      (method === 8 ? deflateRawSync(data) : method === 0 ? data : Buffer.from('raw'));
    const isDirectory = entry.name.endsWith('/');
    const flags =
      (entry.flags ?? 0) | (entry.useDataDescriptor === true ? 0x0008 : 0);
    const crc = entry.centralCrc ?? crc32(data);
    const uncompressedSize = entry.centralUncompressedSize ?? data.length;
    const compressedSize = entry.centralCompressedSize ?? compressed.length;
    const localNameBytes = Buffer.from(entry.localName ?? entry.name, 'utf8');
    const localExtra = entry.localExtra ?? Buffer.alloc(0);
    const centralExtra = entry.centralExtra ?? Buffer.alloc(0);
    const localFlags = entry.localFlags ?? flags;
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(SIG_LOCAL, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(localFlags, 6);
    localHeader.writeUInt16LE(entry.localMethod ?? method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(
      entry.localCrc ?? (entry.useDataDescriptor === true ? 0 : crc),
      14,
    );
    localHeader.writeUInt32LE(
      entry.localCompressedSize ?? (entry.useDataDescriptor === true ? 0 : compressedSize),
      18,
    );
    localHeader.writeUInt32LE(
      entry.localUncompressedSize ?? (entry.useDataDescriptor === true ? 0 : uncompressedSize),
      22,
    );
    localHeader.writeUInt16LE(localNameBytes.length, 26);
    localHeader.writeUInt16LE(localExtra.length, 28);
    localParts.push(localHeader, localNameBytes, localExtra, compressed);
    const externalAttributes =
      entry.externalAttributes ??
      (isDirectory ? ((0o040755 << 16) | 0x10) >>> 0 : (0o100644 << 16) >>> 0);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CENTRAL, 0);
    central.writeUInt16LE((3 << 8) | 30, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressedSize, 20);
    central.writeUInt32LE(uncompressedSize, 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt16LE(centralExtra.length, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(externalAttributes, 38);
    central.writeUInt32LE(localOffset, 42);
    centralParts.push(central, nameBytes, centralExtra);
    localOffset += localHeader.length + localNameBytes.length + localExtra.length + compressed.length;
  }
  const centralDirectory = Buffer.concat(centralParts);
  const comment = options.comment ?? Buffer.alloc(0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(SIG_EOCD, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(options.entriesTotal ?? entries.length, 8);
  eocd.writeUInt16LE(options.entriesTotal ?? entries.length, 10);
  eocd.writeUInt32LE(centralDirectory.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(comment.length, 20);
  return Buffer.concat([...localParts, centralDirectory, eocd, comment]);
}

export function minimalBedrockZipEntries(
  properties = [
    'server-name=Dedicated Server',
    'gamemode=survival',
    'difficulty=easy',
    'max-players=10',
    'online-mode=true',
    'allow-list=true',
    'server-port=19132',
    '# server-udp-ports=',
    'server-portv6=19133',
    'level-name=Bedrock level',
    'view-distance=32',
    '# custom-comment',
    'unknown-key=keep-me',
    '',
  ].join('\n'),
): FixtureZipEntry[] {
  return [
    { name: 'bedrock_server.exe', data: 'synthetic executable fixture' },
    { name: 'server.properties', data: properties },
    { name: 'allowlist.json', data: '[]\n' },
    { name: 'config/default/permissions.json', data: '{}\n' },
    { name: 'behavior_packs/example.txt', data: 'excluded pack fixture' },
    { name: 'logs/example.txt', data: 'excluded log fixture' },
  ];
}
