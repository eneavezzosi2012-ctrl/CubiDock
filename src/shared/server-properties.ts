import {
  validateDifficulty,
  validateGameMode,
  validateMaxPlayers,
  validateMotd,
  validatePort,
  validateViewDistance,
  validateWorldName,
  escapePropertyValue,
  type Difficulty,
  type GameMode,
} from './servers';
import type { ValidationIssue } from './settings';

export const KNOWN_PROPERTY_KEYS = [
  'server-port',
  'max-players',
  'gamemode',
  'difficulty',
  'level-name',
  'motd',
  'online-mode',
  'pvp',
  'view-distance',
  'white-list',
] as const;

export type ServerPropertiesKey = (typeof KNOWN_PROPERTY_KEYS)[number];

export interface ServerPropertiesFields {
  port: string;
  maxPlayers: string;
  gameMode: string;
  difficulty: string;
  worldName: string;
  motd: string;
  onlineMode: string;
  pvp: string;
  viewDistance: string;
  whiteList: string;
}

export type ServerPropertiesField = keyof ServerPropertiesFields;

export const FIELD_TO_PROPERTY_KEY: Record<ServerPropertiesField, ServerPropertiesKey> = {
  port: 'server-port',
  maxPlayers: 'max-players',
  gameMode: 'gamemode',
  difficulty: 'difficulty',
  worldName: 'level-name',
  motd: 'motd',
  onlineMode: 'online-mode',
  pvp: 'pvp',
  viewDistance: 'view-distance',
  whiteList: 'white-list',
};

export const PROPERTY_KEY_TO_FIELD: Record<ServerPropertiesKey, ServerPropertiesField> = {
  'server-port': 'port',
  'max-players': 'maxPlayers',
  gamemode: 'gameMode',
  difficulty: 'difficulty',
  'level-name': 'worldName',
  motd: 'motd',
  'online-mode': 'onlineMode',
  pvp: 'pvp',
  'view-distance': 'viewDistance',
  'white-list': 'whiteList',
};

export type ServerPropertiesIssueCode =
  | 'malformed_line'
  | 'duplicate_key'
  | 'invalid_value'
  | 'missing_key';

export interface ServerPropertiesIssue {
  code: ServerPropertiesIssueCode;
  line: number | null;
  key: string | null;
}

export interface ServerPropertiesLine {
  kind: 'blank' | 'comment' | 'property';
  raw: string;
  key?: string;
  value?: string;
  line: number;
}

export interface ParsedServerProperties {
  lines: ServerPropertiesLine[];
  rawValues: Record<string, string>;
  fields: Partial<ServerPropertiesFields>;
  issues: ServerPropertiesIssue[];
  hasStructuralErrors: boolean;
  hasInvalidValues: boolean;
}

export type ConfigErrorCode =
  | 'forbidden'
  | 'validation'
  | 'not_found'
  | 'missing'
  | 'symlink'
  | 'not_file'
  | 'too_large'
  | 'invalid_encoding'
  | 'invalid_fields'
  | 'structural_error'
  | 'server_active'
  | 'io';

export type ServerPropertiesReadResult =
  | {
      ok: true;
      fields: Partial<ServerPropertiesFields>;
      issues: ServerPropertiesIssue[];
      hasStructuralErrors: boolean;
      hasInvalidValues: boolean;
    }
  | { ok: false; error: { code: ConfigErrorCode } };

export type ServerPropertiesSaveResult =
  | { ok: true }
  | { ok: false; error: { code: ConfigErrorCode } };

export type ServerPropertyFieldsValidation =
  | { ok: true; fields: ServerPropertiesFields }
  | { ok: false; issues: Array<{ field: ServerPropertiesField; code: 'invalid_value' }> };

function isWhitespace(char: string): boolean {
  return char === ' ' || char === '\t' || char === '\f';
}

function isHexDigit(char: string): boolean {
  return /^[0-9A-Fa-f]$/.test(char);
}

export function unescapePropertyValue(raw: string): { ok: true; value: string } | { ok: false } {
  let out = '';
  for (let index = 0; index < raw.length; index += 1) {
    const char = raw[index] as string;
    if (char !== '\\') {
      out += char;
      continue;
    }
    index += 1;
    if (index >= raw.length) {
      return { ok: false };
    }
    const next = raw[index] as string;
    if (next === 't') {
      out += '\t';
    } else if (next === 'n') {
      out += '\n';
    } else if (next === 'r') {
      out += '\r';
    } else if (next === 'f') {
      out += '\f';
    } else if (next === 'u') {
      const hex = raw.slice(index + 1, index + 5);
      if (hex.length !== 4 || ![...hex].every(isHexDigit)) {
        return { ok: false };
      }
      out += String.fromCharCode(parseInt(hex, 16));
      index += 4;
    } else {
      out += next;
    }
  }
  return { ok: true, value: out };
}

function splitPropertyLine(
  line: string,
): { keyRaw: string; valueRaw: string } | null {
  let index = 0;
  while (index < line.length && isWhitespace(line[index] as string)) {
    index += 1;
  }
  const keyStart = index;
  let escaped = false;
  let separatorFound = false;
  while (index < line.length) {
    const char = line[index] as string;
    if (escaped) {
      escaped = false;
      index += 1;
      continue;
    }
    if (char === '\\') {
      escaped = true;
      index += 1;
      continue;
    }
    if (char === '=' || char === ':' || isWhitespace(char)) {
      separatorFound = true;
      break;
    }
    index += 1;
  }
  if (!separatorFound) {
    return null;
  }
  const keyRaw = line.slice(keyStart, index);
  if (keyRaw.length === 0) {
    return null;
  }
  while (index < line.length && isWhitespace(line[index] as string)) {
    index += 1;
  }
  if (index < line.length && (line[index] === '=' || line[index] === ':')) {
    index += 1;
    while (index < line.length && isWhitespace(line[index] as string)) {
      index += 1;
    }
  }
  return { keyRaw, valueRaw: line.slice(index) };
}

function parseIntegerString(raw: string, min: number, max: number): number | null {
  if (!/^[0-9]+$/.test(raw)) {
    return null;
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    return null;
  }
  return value;
}

export function normalizeKnownPropertyValue(
  key: ServerPropertiesKey,
  rawValue: string,
): string | null {
  const issues: ValidationIssue[] = [];
  switch (key) {
    case 'server-port': {
      const value = parseIntegerString(rawValue, 1, 65535);
      return value === null ? null : String(validatePort(value, 'port', issues));
    }
    case 'max-players': {
      const value = parseIntegerString(rawValue, 1, 1000);
      return value === null ? null : String(validateMaxPlayers(value, 'maxPlayers', issues));
    }
    case 'view-distance': {
      const value = parseIntegerString(rawValue, 3, 32);
      return value === null ? null : String(validateViewDistance(value, 'viewDistance', issues));
    }
    case 'gamemode': {
      const value = validateGameMode(rawValue, 'gameMode', issues) as GameMode | null;
      return value;
    }
    case 'difficulty': {
      const value = validateDifficulty(rawValue, 'difficulty', issues) as Difficulty | null;
      return value;
    }
    case 'level-name':
      return validateWorldName(rawValue, 'worldName', issues);
    case 'motd':
      return validateMotd(rawValue, 'motd', issues);
    case 'online-mode':
    case 'pvp':
    case 'white-list': {
      const lower = rawValue.toLowerCase();
      if (lower === 'true' || lower === 'false') {
        return lower;
      }
      return null;
    }
    default:
      return null;
  }
}

export function validateServerPropertyFields(value: unknown): ServerPropertyFieldsValidation {
  const fail: ServerPropertyFieldsValidation = {
    ok: false,
    issues: [{ field: 'port', code: 'invalid_value' }],
  };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail;
  }
  const record = value as Record<string, unknown>;
  const fieldNames = Object.keys(FIELD_TO_PROPERTY_KEY) as ServerPropertiesField[];
  const issues: Array<{ field: ServerPropertiesField; code: 'invalid_value' }> = [];
  const fields = {} as Record<ServerPropertiesField, string>;
  for (const key of Object.keys(record)) {
    if (!(key in FIELD_TO_PROPERTY_KEY)) {
      return fail;
    }
  }
  for (const field of fieldNames) {
    const raw = record[field];
    if (typeof raw !== 'string') {
      issues.push({ field, code: 'invalid_value' });
      continue;
    }
    const propertyKey = FIELD_TO_PROPERTY_KEY[field];
    const normalized = normalizeKnownPropertyValue(propertyKey, raw);
    if (normalized === null) {
      issues.push({ field, code: 'invalid_value' });
      continue;
    }
    fields[field] = field === 'motd' ? raw : normalized;
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, fields: fields as ServerPropertiesFields };
}

export function parseServerProperties(text: string): ParsedServerProperties {
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const physicalLines = text.split(/\r?\n/);
  // A trailing newline produces a final empty physical line that is not a real line.
  if (physicalLines.length > 0 && physicalLines[physicalLines.length - 1] === '') {
    physicalLines.pop();
  }
  const lines: ServerPropertiesLine[] = [];
  const rawValues: Record<string, string> = {};
  const firstLineByKey = new Map<string, number>();
  const issues: ServerPropertiesIssue[] = [];
  const seenKnown = new Set<ServerPropertiesKey>();

  physicalLines.forEach((raw, index) => {
    const lineNumber = index + 1;
    const trimmedStart = raw.replace(/^[ \t\f]+/, '');
    if (trimmedStart.length === 0) {
      lines.push({ kind: 'blank', raw, line: lineNumber });
      return;
    }
    if (trimmedStart.startsWith('#') || trimmedStart.startsWith('!')) {
      lines.push({ kind: 'comment', raw, line: lineNumber });
      return;
    }
    const split = splitPropertyLine(raw);
    if (split === null) {
      issues.push({ code: 'malformed_line', line: lineNumber, key: null });
      lines.push({ kind: 'property', raw, line: lineNumber });
      return;
    }
    const keyUnescaped = unescapePropertyValue(split.keyRaw);
    const valueUnescaped = unescapePropertyValue(split.valueRaw);
    if (!keyUnescaped.ok || !valueUnescaped.ok || keyUnescaped.value.length === 0) {
      issues.push({ code: 'malformed_line', line: lineNumber, key: null });
      lines.push({ kind: 'property', raw, line: lineNumber });
      return;
    }
    const key = keyUnescaped.value;
    lines.push({ kind: 'property', raw, key, value: valueUnescaped.value, line: lineNumber });
    if (firstLineByKey.has(key)) {
      issues.push({ code: 'duplicate_key', line: lineNumber, key });
      return;
    }
    firstLineByKey.set(key, lineNumber);
    rawValues[key] = valueUnescaped.value;
  });

  const fields: Partial<ServerPropertiesFields> = {};
  for (const key of KNOWN_PROPERTY_KEYS) {
    if (!(key in rawValues)) {
      issues.push({ code: 'missing_key', line: null, key });
      continue;
    }
    const raw = rawValues[key] as string;
    const normalized = normalizeKnownPropertyValue(key, raw);
    if (normalized === null) {
      issues.push({ code: 'invalid_value', line: firstLineByKey.get(key) ?? null, key });
      continue;
    }
    const field = PROPERTY_KEY_TO_FIELD[key];
    fields[field] = field === 'motd' ? raw : normalized;
  }

  const hasStructuralErrors = issues.some(
    (issue) => issue.code === 'malformed_line' || issue.code === 'duplicate_key',
  );
  const hasInvalidValues = issues.some(
    (issue) => issue.code === 'invalid_value' || issue.code === 'missing_key',
  );
  void newline;
  return {
    lines,
    rawValues,
    fields,
    issues,
    hasStructuralErrors,
    hasInvalidValues,
  };
}

export type UpdateServerPropertiesResult =
  | { ok: true; content: string }
  | { ok: false; error: { code: 'invalid_fields' | 'structural_error' } };

export function updateServerProperties(
  text: string,
  fieldsInput: unknown,
): UpdateServerPropertiesResult {
  const parsed = parseServerProperties(text);
  if (parsed.hasStructuralErrors) {
    return { ok: false, error: { code: 'structural_error' } };
  }
  const validated = validateServerPropertyFields(fieldsInput);
  if (!validated.ok) {
    return { ok: false, error: { code: 'invalid_fields' } };
  }
  const fields = validated.fields;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const writtenKeys = new Set<ServerPropertiesKey>();
  const outputLines: string[] = [];
  for (const line of parsed.lines) {
    if (line.kind === 'property' && line.key !== undefined) {
      const knownKey = (KNOWN_PROPERTY_KEYS as readonly string[]).includes(line.key)
        ? (line.key as ServerPropertiesKey)
        : null;
      if (knownKey === null) {
        outputLines.push(line.raw);
        continue;
      }
      const field = PROPERTY_KEY_TO_FIELD[knownKey];
      const value = field === 'motd' ? fields.motd : fields[field];
      outputLines.push(`${knownKey}=${escapePropertyValue(value)}`);
      writtenKeys.add(knownKey);
    } else {
      outputLines.push(line.raw);
    }
  }
  for (const key of KNOWN_PROPERTY_KEYS) {
    if (!writtenKeys.has(key)) {
      const field = PROPERTY_KEY_TO_FIELD[key];
      const value = field === 'motd' ? fields.motd : fields[field];
      outputLines.push(`${key}=${escapePropertyValue(value)}`);
    }
  }
  return { ok: true, content: `${outputLines.join(newline)}${newline}` };
}
