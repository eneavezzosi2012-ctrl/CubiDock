import { randomBytes } from 'node:crypto';
import { constants, createWriteStream } from 'node:fs';
import { open, rename, unlink } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import {
  BACKUP_MANIFEST_NAME,
  MAX_ARCHIVE_DECOMPRESSED_BYTES,
  MAX_ARCHIVE_PATH_BYTES,
  MAX_BACKUP_ENTRIES,
  MAX_BACKUP_FILE_BYTES,
  MAX_BACKUP_TOTAL_BYTES,
} from '../../shared/backups';
import type { PathPlatform } from '../../shared/settings';
import { validateRelativePath } from '../file-management/path-safety';

const TAR_BLOCK_SIZE = 512;
const MAX_PAX_BYTES = 65_536;

export type ArchiveErrorCode =
  | 'invalid_archive'
  | 'unsafe_path'
  | 'unsupported_entry'
  | 'duplicate_entry'
  | 'limit_exceeded'
  | 'manifest_mismatch'
  | 'io';

export class ArchiveError extends Error {
  readonly code: ArchiveErrorCode;

  constructor(code: ArchiveErrorCode, message?: string) {
    super(message ?? code);
    this.name = 'ArchiveError';
    this.code = code;
  }
}

export function validateArchivePath(value: unknown): string {
  const validation = validateRelativePath(value, { allowRoot: false });
  if (!validation.ok) {
    throw new ArchiveError('unsafe_path', 'unsafe archive path');
  }
  if (Buffer.byteLength(validation.relative, 'utf8') > MAX_ARCHIVE_PATH_BYTES) {
    throw new ArchiveError('unsafe_path', 'archive path too long');
  }
  return validation.relative;
}

function paddingFor(size: number): number {
  const remainder = size % TAR_BLOCK_SIZE;
  return remainder === 0 ? 0 : TAR_BLOCK_SIZE - remainder;
}

function writeOctalField(buffer: Buffer, offset: number, length: number, value: number): void {
  const digits = length - 1;
  const text = Math.floor(Math.max(0, value)).toString(8).padStart(digits, '0');
  if (text.length > digits) {
    throw new ArchiveError('limit_exceeded', 'tar header field overflow');
  }
  buffer.write(text, offset, digits, 'ascii');
  buffer[offset + digits] = 0;
}

function writeAsciiField(buffer: Buffer, offset: number, value: string, maxBytes: number): void {
  const bytes = Buffer.from(value, 'ascii');
  if (bytes.length > maxBytes) {
    throw new ArchiveError('limit_exceeded', 'tar header field overflow');
  }
  bytes.copy(buffer, offset);
}

function buildHeader(options: {
  name: string;
  prefix: string;
  size: number;
  type: 'file' | 'directory' | 'pax';
  mode: number;
  mtimeSec: number;
}): Buffer {
  const block = Buffer.alloc(TAR_BLOCK_SIZE, 0);
  const nameBytes = Buffer.byteLength(options.name, 'utf8');
  const prefixBytes = Buffer.byteLength(options.prefix, 'utf8');
  if (nameBytes > 100 || prefixBytes > 155) {
    throw new ArchiveError('limit_exceeded', 'tar header name overflow');
  }
  Buffer.from(options.name, 'utf8').copy(block, 0);
  if (options.prefix.length > 0) {
    Buffer.from(options.prefix, 'utf8').copy(block, 345);
  }
  writeOctalField(block, 100, 8, options.mode);
  writeOctalField(block, 108, 8, 0);
  writeOctalField(block, 116, 8, 0);
  writeOctalField(block, 124, 12, options.size);
  writeOctalField(block, 136, 12, options.mtimeSec);
  block.write('        ', 148, 8, 'ascii');
  const typeflag = options.type === 'file' ? '0' : options.type === 'directory' ? '5' : 'x';
  block.write(typeflag, 156, 1, 'ascii');
  block.write('ustar', 257, 5, 'ascii');
  block[262] = 0;
  block.write('00', 263, 2, 'ascii');
  writeAsciiField(block, 265, 'cubidock', 32);
  writeAsciiField(block, 297, 'cubidock', 32);
  writeOctalField(block, 329, 8, 0);
  writeOctalField(block, 337, 8, 0);
  let checksum = 0;
  for (let index = 0; index < TAR_BLOCK_SIZE; index += 1) {
    checksum += block[index] as number;
  }
  const checksumText = checksum.toString(8).padStart(6, '0');
  block.write(checksumText, 148, 6, 'ascii');
  block[154] = 0;
  block[155] = 0x20;
  return block;
}

function paxRecord(key: string, value: string): Buffer {
  const rest = ` ${key}=${value}\n`;
  const restBytes = Buffer.byteLength(rest, 'utf8');
  let digits = 1;
  let length = digits + restBytes;
  while (String(length).length > digits) {
    digits = String(length).length;
    length = digits + restBytes;
  }
  return Buffer.from(`${String(length)}${rest}`, 'utf8');
}

function splitUstarPath(archivePath: string): { name: string; prefix: string } | null {
  if (Buffer.byteLength(archivePath, 'utf8') <= 100) {
    return { name: archivePath, prefix: '' };
  }
  for (let index = archivePath.length - 1; index > 0; index -= 1) {
    if (archivePath[index] !== '/') {
      continue;
    }
    const prefix = archivePath.slice(0, index);
    const name = archivePath.slice(index + 1);
    if (
      name.length > 0 &&
      Buffer.byteLength(prefix, 'utf8') <= 155 &&
      Buffer.byteLength(name, 'utf8') <= 100
    ) {
      return { name, prefix };
    }
  }
  return null;
}

function truncateUtf8(value: string, maxBytes: number): string {
  let result = value;
  while (result.length > 0 && Buffer.byteLength(result, 'utf8') > maxBytes) {
    result = result.slice(0, -1);
  }
  return result;
}

function fillerHeaderName(archivePath: string): string {
  if (Buffer.byteLength(archivePath, 'utf8') <= 100) {
    return archivePath;
  }
  const base = archivePath.slice(archivePath.lastIndexOf('/') + 1);
  const truncated = truncateUtf8(base, 100);
  return truncated.length > 0 ? truncated : 'entry';
}

export interface ArchiveSourceEntry {
  path: string;
  type: 'file' | 'directory';
  sourcePath?: string;
  buffer?: Buffer;
  size?: number;
  mtimeMs?: number;
}

async function* tarChunks(entries: ArchiveSourceEntry[]): AsyncGenerator<Buffer> {
  for (const entry of entries) {
    const archivePath = validateArchivePath(entry.path);
    const mtimeSec = Math.max(0, Math.floor((entry.mtimeMs ?? Date.now()) / 1000));
    let split = splitUstarPath(archivePath);
    if (split === null) {
      const paxData = paxRecord('path', archivePath);
      yield buildHeader({
        name: fillerHeaderName(archivePath),
        prefix: '',
        size: paxData.length,
        type: 'pax',
        mode: 0o644,
        mtimeSec,
      });
      if (paxData.length > 0) {
        yield paxData;
      }
      const pad = paddingFor(paxData.length);
      if (pad > 0) {
        yield Buffer.alloc(pad);
      }
      split = { name: fillerHeaderName(archivePath), prefix: '' };
    }

    if (entry.type === 'directory') {
      const withSlash = `${split.name}/`;
      const name =
        split.prefix === '' && Buffer.byteLength(withSlash, 'utf8') <= 100
          ? withSlash
          : split.name;
      yield buildHeader({
        name,
        prefix: split.prefix,
        size: 0,
        type: 'directory',
        mode: 0o755,
        mtimeSec,
      });
      continue;
    }

    let size: number;
    if (entry.buffer !== undefined) {
      size = entry.buffer.length;
    } else if (entry.size !== undefined) {
      size = entry.size;
    } else {
      throw new ArchiveError('io', 'missing file size');
    }
    if (size > MAX_BACKUP_FILE_BYTES) {
      throw new ArchiveError('limit_exceeded', 'file too large');
    }
    yield buildHeader({
      name: split.name,
      prefix: split.prefix,
      size,
      type: 'file',
      mode: 0o644,
      mtimeSec,
    });
    if (entry.buffer !== undefined) {
      if (entry.buffer.length > 0) {
        yield entry.buffer;
      }
      const pad = paddingFor(entry.buffer.length);
      if (pad > 0) {
        yield Buffer.alloc(pad);
      }
      continue;
    }
    if (entry.sourcePath === undefined) {
      throw new ArchiveError('io', 'missing source file path');
    }
    const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
    let sourceHandle;
    try {
      // O_NOFOLLOW closes the race where a source path is swapped for a symlink.
      sourceHandle = await open(entry.sourcePath, constants.O_RDONLY | noFollow);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'ELOOP') {
        throw new ArchiveError('unsupported_entry', 'symbolic links cannot be archived');
      }
      throw new ArchiveError('io', 'source file could not be opened');
    }
    try {
      let info;
      try {
        info = await sourceHandle.stat();
      } catch {
        throw new ArchiveError('io', 'source file could not be read');
      }
      if (!info.isFile()) {
        throw new ArchiveError('unsupported_entry', 'only regular files can be archived');
      }
      let written = 0;
      const buffer = Buffer.allocUnsafe(64 * 1024);
      for (;;) {
        const { bytesRead } = await sourceHandle.read(buffer, 0, buffer.length, null);
        if (bytesRead === 0) {
          break;
        }
        written += bytesRead;
        if (written > size) {
          throw new ArchiveError('io', 'source file changed while archiving');
        }
        if (bytesRead > 0) {
          yield Buffer.from(buffer.subarray(0, bytesRead));
        }
      }
      if (written !== size) {
        throw new ArchiveError('io', 'source file changed while archiving');
      }
    } catch (error) {
      if (error instanceof ArchiveError) {
        throw error;
      }
      throw new ArchiveError('io', 'source file could not be read');
    } finally {
      await sourceHandle.close().catch(() => undefined);
    }
    const pad = paddingFor(size);
    if (pad > 0) {
      yield Buffer.alloc(pad);
    }
  }
  yield Buffer.alloc(TAR_BLOCK_SIZE * 2);
}

export async function writeTarGzArchive(
  outputPath: string,
  entries: ArchiveSourceEntry[],
): Promise<void> {
  const tempPath = `${outputPath}.tmp-${randomBytes(6).toString('hex')}`;
  try {
    await pipeline(
      Readable.from(tarChunks(entries)),
      createGzip({ level: 6 }),
      createWriteStream(tempPath, { flags: 'wx', mode: 0o600 }),
    );
    await rename(tempPath, outputPath);
  } catch (error) {
    await unlink(tempPath).catch(() => undefined);
    if (error instanceof ArchiveError) {
      throw error;
    }
    throw new ArchiveError('io', error instanceof Error ? error.message : 'archive write failed');
  }
}

class ChunkReader {
  private readonly iterator: AsyncIterator<Buffer>;
  private readonly queue: Buffer[] = [];
  private buffered = 0;
  private finished = false;
  private decompressedBytes = 0;
  private readonly maxDecompressedBytes: number;

  constructor(stream: AsyncIterable<Buffer>, maxDecompressedBytes: number) {
    this.iterator = stream[Symbol.asyncIterator]();
    this.maxDecompressedBytes = maxDecompressedBytes;
  }

  private async pump(): Promise<boolean> {
    if (this.finished) {
      return false;
    }
    let result: IteratorResult<Buffer>;
    try {
      result = await this.iterator.next();
    } catch (error) {
      if (error instanceof ArchiveError) {
        throw error;
      }
      throw new ArchiveError(
        'invalid_archive',
        error instanceof Error ? error.message : 'archive read failed',
      );
    }
    if (result.done === true) {
      this.finished = true;
      return false;
    }
    const chunk = result.value;
    if (chunk.length > 0) {
      this.decompressedBytes += chunk.length;
      if (this.decompressedBytes > this.maxDecompressedBytes) {
        throw new ArchiveError('limit_exceeded', 'archive decompressed size limit exceeded');
      }
      this.queue.push(chunk);
      this.buffered += chunk.length;
    }
    return true;
  }

  async readExact(length: number): Promise<Buffer> {
    const output = Buffer.allocUnsafe(length);
    let offset = 0;
    while (offset < length) {
      if (this.buffered === 0) {
        const hasMore = await this.pump();
        if (!hasMore) {
          throw new ArchiveError('invalid_archive', 'unexpected end of archive');
        }
        continue;
      }
      const head = this.queue[0] as Buffer;
      const take = Math.min(head.length, length - offset);
      head.copy(output, offset, 0, take);
      offset += take;
      this.buffered -= take;
      if (take === head.length) {
        this.queue.shift();
      } else {
        this.queue[0] = head.subarray(take);
      }
    }
    return output;
  }

  async readUpTo(max: number): Promise<Buffer | null> {
    if (this.buffered === 0) {
      const hasMore = await this.pump();
      if (!hasMore) {
        return null;
      }
    }
    const head = this.queue[0] as Buffer;
    const take = Math.min(head.length, max);
    const output = head.subarray(0, take);
    this.buffered -= take;
    if (take === head.length) {
      this.queue.shift();
    } else {
      this.queue[0] = head.subarray(take);
    }
    return output;
  }

  async skip(length: number): Promise<void> {
    let remaining = length;
    while (remaining > 0) {
      const part = await this.readUpTo(Math.min(remaining, 65_536));
      if (part === null) {
        throw new ArchiveError('invalid_archive', 'unexpected end of archive');
      }
      remaining -= part.length;
    }
  }

  async drainAllZero(): Promise<void> {
    for (;;) {
      const chunk = await this.readUpTo(65_536);
      if (chunk === null) {
        return;
      }
      for (const byte of chunk) {
        if (byte !== 0) {
          throw new ArchiveError('invalid_archive', 'unexpected data after end of archive');
        }
      }
    }
  }

  async close(): Promise<void> {
    try {
      await this.iterator.return?.();
    } catch {
      // Ignore stream cleanup errors.
    }
  }
}

function readTextField(block: Buffer, offset: number, length: number): string {
  const slice = block.subarray(offset, offset + length);
  let end = slice.indexOf(0);
  if (end === -1) {
    end = slice.length;
  }
  return slice.subarray(0, end).toString('utf8');
}

function parseOctalField(block: Buffer, offset: number, length: number): number {
  const slice = block.subarray(offset, offset + length);
  let end = slice.indexOf(0);
  if (end === -1) {
    end = slice.length;
  }
  const text = slice.subarray(0, end).toString('ascii').trim();
  if (text.length === 0) {
    return 0;
  }
  if (!/^[0-7]+$/.test(text)) {
    throw new ArchiveError('invalid_archive', 'invalid numeric field');
  }
  const value = parseInt(text, 8);
  if (!Number.isSafeInteger(value)) {
    throw new ArchiveError('invalid_archive', 'numeric field overflow');
  }
  return value;
}

function isZeroBlock(block: Buffer): boolean {
  for (const byte of block) {
    if (byte !== 0) {
      return false;
    }
  }
  return true;
}

interface ParsedHeader {
  name: string;
  prefix: string;
  size: number;
  typeflag: string;
  mode: number;
  mtimeSec: number;
  linkname: string;
}

function parseHeader(block: Buffer): ParsedHeader {
  const storedChecksum = parseOctalField(block, 148, 8);
  let sum = 0;
  for (let index = 0; index < TAR_BLOCK_SIZE; index += 1) {
    sum += index >= 148 && index < 156 ? 0x20 : (block[index] as number);
  }
  if (sum !== storedChecksum) {
    throw new ArchiveError('invalid_archive', 'invalid tar header checksum');
  }
  if (block.subarray(257, 262).toString('ascii') !== 'ustar') {
    throw new ArchiveError('invalid_archive', 'unsupported tar format');
  }
  return {
    name: readTextField(block, 0, 100),
    prefix: readTextField(block, 345, 155),
    size: parseOctalField(block, 124, 12),
    typeflag: String.fromCharCode(block[156] ?? 0),
    mode: parseOctalField(block, 100, 8),
    mtimeSec: parseOctalField(block, 136, 12),
    linkname: readTextField(block, 157, 100),
  };
}

function parsePaxRecords(data: Buffer): string | null {
  let offset = 0;
  let pathValue: string | null = null;
  while (offset < data.length) {
    const spaceIndex = data.indexOf(0x20, offset);
    if (spaceIndex === -1) {
      throw new ArchiveError('invalid_archive', 'invalid PAX record');
    }
    const lengthText = data.subarray(offset, spaceIndex).toString('ascii');
    if (!/^[0-9]+$/.test(lengthText)) {
      throw new ArchiveError('invalid_archive', 'invalid PAX record length');
    }
    const recordLength = parseInt(lengthText, 10);
    const headerLength = spaceIndex - offset + 1;
    if (recordLength <= headerLength || offset + recordLength > data.length) {
      throw new ArchiveError('invalid_archive', 'invalid PAX record bounds');
    }
    const record = data.subarray(offset, offset + recordLength);
    if (record[record.length - 1] !== 0x0a) {
      throw new ArchiveError('invalid_archive', 'invalid PAX record terminator');
    }
    const content = record
      .subarray(spaceIndex - offset + 1, record.length - 1)
      .toString('utf8');
    const equalsIndex = content.indexOf('=');
    if (equalsIndex <= 0) {
      throw new ArchiveError('invalid_archive', 'invalid PAX record key');
    }
    const key = content.slice(0, equalsIndex);
    const value = content.slice(equalsIndex + 1);
    if (key === 'path') {
      pathValue = value;
    } else if (key === 'linkpath') {
      throw new ArchiveError('unsupported_entry', 'links are not allowed');
    }
    offset += recordLength;
  }
  return pathValue;
}

export interface TarEntryHeader {
  path: string;
  type: 'file' | 'directory';
  size: number;
  mtimeMs: number;
}

export interface TarEntryHandler {
  write?: (chunk: Buffer) => void | Promise<void>;
  end?: () => void | Promise<void>;
}

export interface TarVisitor {
  onEntry(header: TarEntryHeader): TarEntryHandler | null;
}

export interface ReadTarOptions {
  platform?: PathPlatform;
  stopAfterPath?: string;
  maxDecompressedBytes?: number;
}

export async function readTarGzArchive(
  archivePath: string,
  visitor: TarVisitor,
  options: ReadTarOptions = {},
): Promise<void> {
  const noFollow = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;
  let archiveHandle;
  try {
    // O_NOFOLLOW closes the race where the archive path is swapped for a symlink.
    archiveHandle = await open(archivePath, constants.O_RDONLY | noFollow);
  } catch {
    throw new ArchiveError('io', 'archive could not be opened');
  }
  const fileStream = archiveHandle.createReadStream({ autoClose: true });
  const gunzip = createGunzip();
  fileStream.on('error', (error: Error) => {
    gunzip.destroy(error);
  });
  const stream = fileStream.pipe(gunzip);
  const reader = new ChunkReader(
    stream as AsyncIterable<Buffer>,
    options.maxDecompressedBytes ?? MAX_ARCHIVE_DECOMPRESSED_BYTES,
  );
  const seen = new Set<string>();
  let entries = 0;
  let totalBytes = 0;
  let pendingPaxPath: string | null = null;
  let firstNonPaxSeen = false;

  try {
    for (;;) {
      const headerBlock = await reader.readExact(TAR_BLOCK_SIZE);
      if (isZeroBlock(headerBlock)) {
        const secondBlock = await reader.readExact(TAR_BLOCK_SIZE);
        if (!isZeroBlock(secondBlock)) {
          throw new ArchiveError('invalid_archive', 'invalid end of archive marker');
        }
        await reader.drainAllZero();
        break;
      }

      const header = parseHeader(headerBlock);
      entries += 1;
      if (entries > MAX_BACKUP_ENTRIES) {
        throw new ArchiveError('limit_exceeded', 'too many archive entries');
      }
      if (header.linkname.length > 0) {
        throw new ArchiveError('unsupported_entry', 'links are not allowed');
      }

      if (header.typeflag === 'x') {
        if (header.size > MAX_PAX_BYTES) {
          throw new ArchiveError('limit_exceeded', 'PAX header too large');
        }
        const paxData = await reader.readExact(header.size);
        await reader.skip(paddingFor(header.size));
        const paxPath = parsePaxRecords(paxData);
        if (paxPath !== null) {
          pendingPaxPath = paxPath;
        }
        continue;
      }

      let type: 'file' | 'directory';
      if (header.typeflag === '0' || header.typeflag === '\0') {
        type = 'file';
      } else if (header.typeflag === '5') {
        type = 'directory';
      } else {
        throw new ArchiveError('unsupported_entry', 'unsupported tar entry type');
      }
      if (type === 'directory' && header.size !== 0) {
        throw new ArchiveError('invalid_archive', 'directory entry has data');
      }
      if (type === 'file' && header.size > MAX_BACKUP_FILE_BYTES) {
        throw new ArchiveError('limit_exceeded', 'file too large');
      }

      const rawPath =
        pendingPaxPath ?? (header.prefix.length > 0 ? `${header.prefix}/${header.name}` : header.name);
      pendingPaxPath = null;
      let entryPath = rawPath;
      if (type === 'directory' && entryPath.endsWith('/')) {
        entryPath = entryPath.slice(0, -1);
      }
      const validatedPath = validateArchivePath(entryPath);
      if (!firstNonPaxSeen) {
        firstNonPaxSeen = true;
        if (validatedPath !== BACKUP_MANIFEST_NAME) {
          throw new ArchiveError(
            'invalid_archive',
            'manifest.json must be the first archive entry',
          );
        }
      }
      const key = options.platform === 'win32' ? validatedPath.toLowerCase() : validatedPath;
      if (seen.has(key)) {
        throw new ArchiveError('duplicate_entry', 'duplicate archive entry');
      }
      seen.add(key);

      if (type === 'file') {
        totalBytes += header.size;
        if (totalBytes > MAX_BACKUP_TOTAL_BYTES) {
          throw new ArchiveError('limit_exceeded', 'archive too large');
        }
      }

      const handler = visitor.onEntry({
        path: validatedPath,
        type,
        size: header.size,
        mtimeMs: header.mtimeSec * 1000,
      });
      if (type === 'file') {
        let remaining = header.size;
        while (remaining > 0) {
          const chunk = await reader.readUpTo(Math.min(remaining, 65_536));
          if (chunk === null) {
            throw new ArchiveError('invalid_archive', 'unexpected end of archive');
          }
          remaining -= chunk.length;
          if (handler?.write !== undefined) {
            await handler.write(chunk);
          }
        }
        await reader.skip(paddingFor(header.size));
      }
      if (handler?.end !== undefined) {
        await handler.end();
      }
      if (options.stopAfterPath !== undefined && validatedPath === options.stopAfterPath) {
        return;
      }
    }
  } finally {
    await reader.close();
    fileStream.destroy();
    gunzip.destroy();
  }
}
