import { createInflateRaw } from 'node:zlib';
import { lstat, mkdir, open, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import { PassThrough, Readable, Transform, Writable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { openRegularFileNoFollow } from '../file-management/regular-file';

function createZipSliceStream(handle: FileHandle, start: number, length: number): Readable {
  let position = 0;
  let reading = false;
  return new Readable({
    highWaterMark: 64 * 1024,
    read() {
      if (reading) {
        return;
      }
      reading = true;
      void (async () => {
        try {
          if (position >= length) {
            this.push(null);
            return;
          }
          const chunkLength = Math.min(64 * 1024, length - position);
          const buffer = Buffer.allocUnsafe(chunkLength);
          const { bytesRead } = await handle.read(buffer, 0, chunkLength, start + position);
          if (bytesRead === 0) {
            this.destroy(new BedrockZipError('invalid_archive', 'unexpected end of entry data'));
            return;
          }
          position += bytesRead;
          this.push(buffer.subarray(0, bytesRead));
        } catch (error) {
          this.destroy(
            error instanceof Error ? error : new BedrockZipError('io', 'could not read ZIP data'),
          );
        } finally {
          reading = false;
        }
      })();
    },
  });
}

export const MAX_ZIP_ENTRIES = 20_000;
export const MAX_ZIP_FILE_BYTES = 512 * 1024 * 1024;
export const MAX_ZIP_TOTAL_BYTES = 1024 * 1024 * 1024;
export const MAX_ZIP_COMPRESSION_RATIO = 100;
export const MAX_ZIP_CENTRAL_DIRECTORY_BYTES = 64 * 1024 * 1024;
export const MAX_ZIP_PATH_LENGTH = 512;

const SIG_EOCD = 0x06054b50;
const SIG_CENTRAL_DIRECTORY = 0x02014b50;
const SIG_LOCAL_HEADER = 0x04034b50;
const SIG_ZIP64_EOCD_LOCATOR = 0x07064b50;
const WINDOWS_DEVICE_PATTERN = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const ILLEGAL_WINDOWS_CHARS = /[*?"<>|:]/;

export type ZipErrorCode =
  | 'invalid_archive'
  | 'unsafe_path'
  | 'encrypted'
  | 'unsupported_method'
  | 'zip64'
  | 'symlink_entry'
  | 'duplicate_entry'
  | 'limit_exceeded'
  | 'crc_mismatch'
  | 'io';

export class BedrockZipError extends Error {
  readonly code: ZipErrorCode;

  constructor(code: ZipErrorCode, message: string) {
    super(message);
    this.name = 'BedrockZipError';
    this.code = code;
  }
}

export interface ZipEntry {
  name: string;
  isDirectory: boolean;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
  dataOffset: number;
  flags: number;
}

export interface ZipInspection {
  entries: ZipEntry[];
  totalUncompressedBytes: number;
}

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable !== null) {
    return crcTable;
  }
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

export function crc32Update(crc: number, data: Uint8Array): number {
  const table = getCrcTable();
  let value = (crc ^ 0xffffffff) >>> 0;
  for (let index = 0; index < data.length; index += 1) {
    value = (table[(value ^ data[index]!) & 0xff]! ^ (value >>> 8)) >>> 0;
  }
  return (value ^ 0xffffffff) >>> 0;
}

export function crc32(data: Uint8Array): number {
  return crc32Update(0, data);
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function validateZipEntryPath(rawName: string): { name: string; isDirectory: boolean } {
  if (rawName.length === 0 || Buffer.byteLength(rawName, 'utf8') > MAX_ZIP_PATH_LENGTH) {
    throw new BedrockZipError('unsafe_path', 'empty or overly long entry path');
  }
  const isDirectory = rawName.endsWith('/');
  const trimmed = isDirectory ? rawName.slice(0, -1) : rawName;
  if (
    trimmed.length === 0 ||
    trimmed.startsWith('/') ||
    trimmed.startsWith('\\') ||
    trimmed.includes('\\') ||
    /^[A-Za-z]:/.test(trimmed) ||
    trimmed.includes(':') ||
    hasControlCharacters(trimmed)
  ) {
    throw new BedrockZipError('unsafe_path', 'absolute, drive, UNC, control or colon path');
  }
  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (
      segment.length === 0 ||
      segment.length > 255 ||
      segment === '.' ||
      segment === '..' ||
      segment.endsWith('.') ||
      segment.endsWith(' ') ||
      ILLEGAL_WINDOWS_CHARS.test(segment) ||
      WINDOWS_DEVICE_PATTERN.test(segment.trim())
    ) {
      throw new BedrockZipError('unsafe_path', 'invalid path segment');
    }
  }
  return { name: segments.join('/'), isDirectory };
}

async function readExact(
  handle: FileHandle,
  length: number,
  position: number,
): Promise<Buffer> {
  const buffer = Buffer.alloc(length);
  let offset = 0;
  while (offset < length) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset);
    if (bytesRead === 0) {
      throw new BedrockZipError('invalid_archive', 'unexpected end of archive');
    }
    offset += bytesRead;
  }
  return buffer;
}

function parseExtraFields(extra: Buffer): void {
  let offset = 0;
  while (offset + 4 <= extra.length) {
    const headerId = extra.readUInt16LE(offset);
    const size = extra.readUInt16LE(offset + 2);
    if (offset + 4 + size > extra.length) {
      throw new BedrockZipError('invalid_archive', 'truncated extra field');
    }
    if (headerId === 0x0001) {
      throw new BedrockZipError('zip64', 'ZIP64 entries are not allowed');
    }
    offset += 4 + size;
  }
  if (offset !== extra.length) {
    throw new BedrockZipError('invalid_archive', 'malformed extra field');
  }
}

function findEndOfCentralDirectory(tail: Buffer): number {
  for (let index = tail.length - 22; index >= 0; index -= 1) {
    if (tail.readUInt32LE(index) === SIG_EOCD) {
      const commentLength = tail.readUInt16LE(index + 20);
      if (index + 22 + commentLength === tail.length) {
        return index;
      }
    }
  }
  return -1;
}

async function parseArchive(handle: FileHandle, fileSize: number): Promise<ZipInspection> {
  if (fileSize < 22) {
    throw new BedrockZipError('invalid_archive', 'file is too small to be a ZIP archive');
  }
  const tailLength = Math.min(fileSize, 22 + 0xffff);
  const tailStart = fileSize - tailLength;
  const tail = await readExact(handle, tailLength, tailStart);
  const eocdInTail = findEndOfCentralDirectory(tail);
  if (eocdInTail < 0) {
    throw new BedrockZipError('invalid_archive', 'end of central directory not found');
  }
  const eocdOffset = tailStart + eocdInTail;
  const eocd = tail.subarray(eocdInTail, eocdInTail + 22);
  if (eocdOffset >= 20) {
    const locator = await readExact(handle, 4, eocdOffset - 20);
    if (locator.readUInt32LE(0) === SIG_ZIP64_EOCD_LOCATOR) {
      throw new BedrockZipError('zip64', 'ZIP64 archives are not allowed');
    }
  }
  const diskNumber = eocd.readUInt16LE(4);
  const centralDirectoryDisk = eocd.readUInt16LE(6);
  const entriesOnDisk = eocd.readUInt16LE(8);
  const entriesTotal = eocd.readUInt16LE(10);
  const centralDirectorySize = eocd.readUInt32LE(12);
  const centralDirectoryOffset = eocd.readUInt32LE(16);
  if (
    diskNumber === 0xffff ||
    centralDirectoryDisk === 0xffff ||
    entriesOnDisk === 0xffff ||
    entriesTotal === 0xffff ||
    centralDirectorySize === 0xffffffff ||
    centralDirectoryOffset === 0xffffffff
  ) {
    throw new BedrockZipError('zip64', 'ZIP64 archives are not allowed');
  }
  if (diskNumber !== 0 || centralDirectoryDisk !== 0 || entriesOnDisk !== entriesTotal) {
    throw new BedrockZipError('invalid_archive', 'multi-disk archives are not allowed');
  }
  if (entriesTotal > MAX_ZIP_ENTRIES) {
    throw new BedrockZipError('limit_exceeded', 'too many ZIP entries');
  }
  if (centralDirectorySize > MAX_ZIP_CENTRAL_DIRECTORY_BYTES) {
    throw new BedrockZipError('limit_exceeded', 'central directory too large');
  }
  if (centralDirectoryOffset + centralDirectorySize > eocdOffset) {
    throw new BedrockZipError('invalid_archive', 'central directory out of bounds');
  }
  const directory = await readExact(handle, centralDirectorySize, centralDirectoryOffset);
  const entries: ZipEntry[] = [];
  const seen = new Set<string>();
  let offset = 0;
  let totalUncompressedBytes = 0;
  for (let index = 0; index < entriesTotal; index += 1) {
    if (offset + 46 > directory.length) {
      throw new BedrockZipError('invalid_archive', 'truncated central directory');
    }
    if (directory.readUInt32LE(offset) !== SIG_CENTRAL_DIRECTORY) {
      throw new BedrockZipError('invalid_archive', 'bad central directory signature');
    }
    const flags = directory.readUInt16LE(offset + 8);
    const method = directory.readUInt16LE(offset + 10);
    const entryCrc = directory.readUInt32LE(offset + 16);
    const compressedSize = directory.readUInt32LE(offset + 20);
    const uncompressedSize = directory.readUInt32LE(offset + 24);
    const nameLength = directory.readUInt16LE(offset + 28);
    const extraLength = directory.readUInt16LE(offset + 30);
    const commentLength = directory.readUInt16LE(offset + 32);
    const diskStart = directory.readUInt16LE(offset + 34);
    const externalAttributes = directory.readUInt32LE(offset + 38);
    const localHeaderOffset = directory.readUInt32LE(offset + 42);
    const recordEnd = offset + 46 + nameLength + extraLength + commentLength;
    if (recordEnd > directory.length) {
      throw new BedrockZipError('invalid_archive', 'truncated central directory entry');
    }
    if ((flags & 0x0001) !== 0 || (flags & 0x0040) !== 0) {
      throw new BedrockZipError('encrypted', 'encrypted ZIP entries are not allowed');
    }
    if ((flags & 0x2000) !== 0) {
      throw new BedrockZipError('invalid_archive', 'masked ZIP headers are not allowed');
    }
    if (method !== 0 && method !== 8) {
      throw new BedrockZipError('unsupported_method', 'only Store and Deflate are allowed');
    }
    if (diskStart !== 0) {
      throw new BedrockZipError('invalid_archive', 'multi-disk entries are not allowed');
    }
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff) {
      throw new BedrockZipError('zip64', 'ZIP64 entries are not allowed');
    }
    if (localHeaderOffset === 0xffffffff) {
      throw new BedrockZipError('zip64', 'ZIP64 entries are not allowed');
    }
    const extra = directory.subarray(offset + 46 + nameLength, offset + 46 + nameLength + extraLength);
    parseExtraFields(extra);
    let rawName: string;
    try {
      rawName = new TextDecoder('utf-8', { fatal: true }).decode(
        directory.subarray(offset + 46, offset + 46 + nameLength),
      );
    } catch {
      throw new BedrockZipError('unsafe_path', 'invalid UTF-8 entry name');
    }
    const validatedPath = validateZipEntryPath(rawName);
    const windowsMode = (externalAttributes >>> 16) & 0xffff;
    const unixType = windowsMode & 0xf000;
    if (unixType === 0xa000) {
      throw new BedrockZipError('symlink_entry', 'symbolic links are not allowed');
    }
    if (unixType !== 0 && unixType !== 0x8000 && unixType !== 0x4000) {
      throw new BedrockZipError('symlink_entry', 'special files are not allowed');
    }
    if ((externalAttributes & 0x400) !== 0) {
      throw new BedrockZipError('symlink_entry', 'reparse points are not allowed');
    }
    if (validatedPath.isDirectory && unixType === 0x8000) {
      throw new BedrockZipError('invalid_archive', 'directory entry marked as a file');
    }
    if (!validatedPath.isDirectory && unixType === 0x4000) {
      throw new BedrockZipError('invalid_archive', 'file entry marked as a directory');
    }
    if (validatedPath.isDirectory && (compressedSize !== 0 || uncompressedSize !== 0)) {
      throw new BedrockZipError('invalid_archive', 'directory entry has file data');
    }
    if (method === 0 && compressedSize !== uncompressedSize) {
      throw new BedrockZipError('invalid_archive', 'stored entry size mismatch');
    }
    if (uncompressedSize > MAX_ZIP_FILE_BYTES) {
      throw new BedrockZipError('limit_exceeded', 'ZIP entry is too large');
    }
    if (
      method === 8 &&
      uncompressedSize > 0 &&
      (compressedSize === 0 || uncompressedSize > compressedSize * MAX_ZIP_COMPRESSION_RATIO)
    ) {
      throw new BedrockZipError('limit_exceeded', 'ZIP compression ratio is too high');
    }
    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_ZIP_TOTAL_BYTES) {
      throw new BedrockZipError('limit_exceeded', 'ZIP total uncompressed size is too large');
    }
    const duplicateKey = validatedPath.name.toLowerCase();
    if (seen.has(duplicateKey)) {
      throw new BedrockZipError('duplicate_entry', 'duplicate ZIP entry');
    }
    seen.add(duplicateKey);
    if (localHeaderOffset + 30 > centralDirectoryOffset) {
      throw new BedrockZipError('invalid_archive', 'local header out of bounds');
    }
    const local = await readExact(handle, 30, localHeaderOffset);
    if (local.readUInt32LE(0) !== SIG_LOCAL_HEADER) {
      throw new BedrockZipError('invalid_archive', 'bad local header signature');
    }
    const localFlags = local.readUInt16LE(6);
    const localMethod = local.readUInt16LE(8);
    const localCrc = local.readUInt32LE(14);
    const localCompressed = local.readUInt32LE(18);
    const localUncompressed = local.readUInt32LE(22);
    const localNameLength = local.readUInt16LE(26);
    const localExtraLength = local.readUInt16LE(28);
    if (
      (localFlags & 0x0001) !== 0 ||
      (localFlags & 0x0040) !== 0 ||
      (localFlags & 0x2000) !== 0 ||
      (localFlags & 0x0008) !== (flags & 0x0008)
    ) {
      throw new BedrockZipError('invalid_archive', 'local header flags mismatch');
    }
    if (localMethod !== method) {
      throw new BedrockZipError('invalid_archive', 'local header method mismatch');
    }
    const dataOffset = localHeaderOffset + 30 + localNameLength + localExtraLength;
    if (dataOffset + compressedSize > centralDirectoryOffset) {
      throw new BedrockZipError('invalid_archive', 'entry data out of bounds');
    }
    const localName = await readExact(handle, localNameLength, localHeaderOffset + 30);
    let localNameText: string;
    try {
      localNameText = new TextDecoder('utf-8', { fatal: true }).decode(localName);
    } catch {
      throw new BedrockZipError('invalid_archive', 'invalid local header name');
    }
    if (localNameText !== rawName) {
      throw new BedrockZipError('invalid_archive', 'local header name mismatch');
    }
    if (localExtraLength > 0) {
      const localExtra = await readExact(
        handle,
        localExtraLength,
        localHeaderOffset + 30 + localNameLength,
      );
      parseExtraFields(localExtra);
    }
    const usesDataDescriptor = (flags & 0x0008) !== 0;
    if (!usesDataDescriptor) {
      if (
        localCrc !== entryCrc ||
        localCompressed !== compressedSize ||
        localUncompressed !== uncompressedSize
      ) {
        throw new BedrockZipError('invalid_archive', 'local header size or CRC mismatch');
      }
    } else if (
      (localCrc !== 0 && localCrc !== entryCrc) ||
      (localCompressed !== 0 && localCompressed !== compressedSize) ||
      (localUncompressed !== 0 && localUncompressed !== uncompressedSize)
    ) {
      throw new BedrockZipError('invalid_archive', 'local header size or CRC mismatch');
    }
    entries.push({
      name: validatedPath.name,
      isDirectory: validatedPath.isDirectory,
      method,
      crc32: entryCrc,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
      dataOffset,
      flags,
    });
    offset = recordEnd;
  }
  if (offset !== directory.length) {
    throw new BedrockZipError('invalid_archive', 'central directory has trailing data');
  }
  return { entries, totalUncompressedBytes };
}

export async function inspectBedrockZip(zipPath: string): Promise<ZipInspection> {
  const opened = await openRegularFileNoFollow(zipPath);
  if (!opened.ok) {
    throw new BedrockZipError('io', `ZIP file cannot be opened: ${opened.reason}`);
  }
  try {
    return await parseArchive(opened.handle, opened.stat.size);
  } finally {
    await opened.handle.close().catch(() => undefined);
  }
}

async function ensureDirectoryPath(root: string, segments: string[]): Promise<string> {
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    let info;
    try {
      info = await lstat(current);
    } catch (error) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code !== 'ENOENT') {
        throw new BedrockZipError('io', 'could not inspect extraction path');
      }
      try {
        await mkdir(current, { mode: 0o700 });
      } catch {
        throw new BedrockZipError('io', 'could not create extraction directory');
      }
      continue;
    }
    if (info.isSymbolicLink()) {
      throw new BedrockZipError('symlink_entry', 'symlink in extraction path');
    }
    if (!info.isDirectory()) {
      throw new BedrockZipError('unsafe_path', 'parent path is not a directory');
    }
  }
  return current;
}

export interface ExtractBedrockZipResult {
  entries: ZipEntry[];
  totalUncompressedBytes: number;
}

export async function extractBedrockZip(
  zipPath: string,
  targetDirectory: string,
): Promise<ExtractBedrockZipResult> {
  const rootInfo = await lstat(targetDirectory).catch(() => null);
  if (rootInfo === null || rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
    throw new BedrockZipError('io', 'target directory is not a safe directory');
  }
  const opened = await openRegularFileNoFollow(zipPath);
  if (!opened.ok) {
    throw new BedrockZipError('io', `ZIP file cannot be opened: ${opened.reason}`);
  }
  const zipHandle = opened.handle;
  let extractedCount = 0;
  try {
    const inspection = await parseArchive(zipHandle, opened.stat.size);
    for (const entry of inspection.entries) {
      const segments = entry.name.split('/');
      if (entry.isDirectory) {
        await ensureDirectoryPath(targetDirectory, segments);
        extractedCount += 1;
        continue;
      }
      const parentSegments = segments.slice(0, -1);
      const parent = await ensureDirectoryPath(targetDirectory, parentSegments);
      const targetPath = path.join(parent, segments[segments.length - 1] as string);
      let output: FileHandle | null = null;
      try {
        output = await open(targetPath, 'wx', 0o600);
      } catch {
        throw new BedrockZipError('io', 'could not create extracted file');
      }
      try {
        if (entry.compressedSize === 0) {
          if (entry.uncompressedSize !== 0 || entry.crc32 !== 0) {
            throw new BedrockZipError('crc_mismatch', 'empty entry size or CRC mismatch');
          }
        } else {
          const source = createZipSliceStream(zipHandle, entry.dataOffset, entry.compressedSize);
          const decoder = entry.method === 8 ? createInflateRaw() : new PassThrough();
          let outputBytes = 0;
          let runningCrc = 0;
          const verifier = new Transform({
            transform(chunk: Buffer, _encoding, callback) {
              outputBytes += chunk.length;
              if (
                outputBytes > entry.uncompressedSize ||
                outputBytes > MAX_ZIP_FILE_BYTES ||
                outputBytes > MAX_ZIP_TOTAL_BYTES
              ) {
                callback(new BedrockZipError('limit_exceeded', 'entry expands past its limit'));
                return;
              }
              runningCrc = crc32Update(runningCrc, chunk);
              callback(null, chunk);
            },
          });
          const activeOutput = output;
          const destination = new Writable({
            write(chunk: Buffer, _encoding, callback) {
              activeOutput.write(chunk).then(
                () => callback(),
                (error: unknown) =>
                  callback(error instanceof Error ? error : new Error('write failed')),
              );
            },
          });
          await pipeline(source, decoder, verifier, destination);
          if (outputBytes !== entry.uncompressedSize || runningCrc !== entry.crc32) {
            throw new BedrockZipError('crc_mismatch', 'entry size or CRC mismatch');
          }
        }
        await output.sync();
      } catch (error) {
        if (error instanceof BedrockZipError) {
          throw error;
        }
        throw new BedrockZipError('invalid_archive', 'could not decompress ZIP entry');
      } finally {
        await output.close().catch(() => undefined);
      }
      extractedCount += 1;
    }
    if (extractedCount !== inspection.entries.length) {
      throw new BedrockZipError('invalid_archive', 'not all entries were extracted');
    }
    return {
      entries: inspection.entries,
      totalUncompressedBytes: inspection.totalUncompressedBytes,
    };
  } finally {
    await zipHandle.close().catch(() => undefined);
  }
}
