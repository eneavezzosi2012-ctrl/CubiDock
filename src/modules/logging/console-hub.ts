import { writeFile } from 'node:fs/promises';
import {
  CONSOLE_BUFFER_LINES,
  formatConsoleLine,
  type ConsoleLine,
  type ConsoleStream,
} from '../../shared/server-console';

export interface ConsoleHubOptions {
  now?: () => Date;
  maxLines?: number;
  onLine?: (line: ConsoleLine) => void;
}

export interface ConsoleHub {
  append(serverId: string, stream: ConsoleStream, text: string): ConsoleLine;
  history(serverId: string): ConsoleLine[];
  buildExport(serverId: string): string;
  forget(serverId: string): void;
  reset(): void;
}

interface ServerBuffer {
  nextSeq: number;
  lines: ConsoleLine[];
}

export function createConsoleHub(options: ConsoleHubOptions = {}): ConsoleHub {
  const maxLines = options.maxLines ?? CONSOLE_BUFFER_LINES;
  const getNow = options.now ?? ((): Date => new Date());
  const buffers = new Map<string, ServerBuffer>();

  function getBuffer(serverId: string): ServerBuffer {
    let buffer = buffers.get(serverId);
    if (buffer === undefined) {
      buffer = { nextSeq: 1, lines: [] };
      buffers.set(serverId, buffer);
    }
    return buffer;
  }

  return {
    append(serverId: string, stream: ConsoleStream, text: string): ConsoleLine {
      const buffer = getBuffer(serverId);
      const line: ConsoleLine = {
        serverId,
        seq: buffer.nextSeq,
        timestamp: getNow().toISOString(),
        stream,
        text,
      };
      buffer.nextSeq += 1;
      buffer.lines.push(line);
      if (buffer.lines.length > maxLines) {
        buffer.lines.splice(0, buffer.lines.length - maxLines);
      }
      options.onLine?.(line);
      return line;
    },
    history(serverId: string): ConsoleLine[] {
      const buffer = buffers.get(serverId);
      return buffer === undefined ? [] : [...buffer.lines];
    },
    buildExport(serverId: string): string {
      const lines = this.history(serverId);
      if (lines.length === 0) {
        return '';
      }
      return `${lines.map(formatConsoleLine).join('\n')}\n`;
    },
    forget(serverId: string): void {
      buffers.delete(serverId);
    },
    reset(): void {
      buffers.clear();
    },
  };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function slugifyServerName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return slug.length === 0 ? 'server' : slug;
}

export function exportDefaultFileName(serverName: string, date: Date): string {
  const stamp = `${String(date.getFullYear())}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}-${pad2(date.getHours())}${pad2(date.getMinutes())}${pad2(date.getSeconds())}`;
  return `${slugifyServerName(serverName)}-console-${stamp}.log`;
}

export async function writeConsoleExportFile(
  destinationPath: string,
  content: string,
): Promise<{ ok: true } | { ok: false; error: { code: 'io' } }> {
  try {
    await writeFile(destinationPath, content, { encoding: 'utf8' });
    return { ok: true };
  } catch {
    return { ok: false, error: { code: 'io' } };
  }
}
