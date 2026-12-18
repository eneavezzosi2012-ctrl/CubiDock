export const CONSOLE_BUFFER_LINES = 2000;
export const MAX_CONSOLE_COMMAND_LENGTH = 512;

export type ConsoleStream = 'stdout' | 'stderr' | 'system';

export interface ConsoleLine {
  serverId: string;
  seq: number;
  timestamp: string;
  stream: ConsoleStream;
  text: string;
}

export type ConsoleErrorCode =
  | 'forbidden'
  | 'validation'
  | 'not_found'
  | 'not_running'
  | 'write_failed'
  | 'busy'
  | 'io';

export type ConsoleHistoryResult =
  | { ok: true; lines: ConsoleLine[] }
  | { ok: false; error: { code: ConsoleErrorCode } };

export type ConsoleSendResult = { ok: true } | { ok: false; error: { code: ConsoleErrorCode } };

export type ConsoleExportResult =
  | { ok: true; canceled: boolean; path: string | null }
  | { ok: false; error: { code: ConsoleErrorCode } };

export type ConsoleCommandValidation =
  | { ok: true; command: string }
  | { ok: false; error: { code: 'validation' } };

export function validateConsoleCommand(value: unknown): ConsoleCommandValidation {
  if (typeof value !== 'string') {
    return { ok: false, error: { code: 'validation' } };
  }
  const command = value.trim();
  if (command.length === 0 || command.length > MAX_CONSOLE_COMMAND_LENGTH) {
    return { ok: false, error: { code: 'validation' } };
  }
  for (let index = 0; index < command.length; index += 1) {
    const code = command.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return { ok: false, error: { code: 'validation' } };
    }
  }
  return { ok: true, command };
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatConsoleTime(timestamp: string): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return '--:--:--';
  }
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatConsoleLine(line: ConsoleLine): string {
  return `[${formatConsoleTime(line.timestamp)}] ${line.text}`;
}
