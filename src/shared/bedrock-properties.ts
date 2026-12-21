import {
  validateBedrockDifficulty,
  validateBedrockGameMode,
  validateBedrockMaxPlayers,
  validateBedrockPort,
  validateBedrockServerName,
  validateBedrockUdpPorts,
  validateBedrockViewDistance,
  validateBedrockWorldName,
  type BedrockDifficulty,
  type BedrockGameMode,
} from './bedrock';
import type { ValidationIssue } from './settings';

export const BEDROCK_PROPERTY_KEYS = [
  'server-name',
  'gamemode',
  'difficulty',
  'max-players',
  'online-mode',
  'allow-list',
  'server-port',
  'server-udp-ports',
  'server-portv6',
  'level-name',
  'view-distance',
] as const;

export type BedrockPropertiesKey = (typeof BEDROCK_PROPERTY_KEYS)[number];

export const REQUIRED_BEDROCK_PROPERTY_KEYS: readonly BedrockPropertiesKey[] = [
  'server-name',
  'gamemode',
  'difficulty',
  'max-players',
  'online-mode',
  'allow-list',
  'server-port',
  'level-name',
  'view-distance',
];

export const BEDROCK_PROPERTY_FIELD_NAMES = [
  'serverName',
  'gameMode',
  'difficulty',
  'maxPlayers',
  'onlineMode',
  'allowList',
  'port',
  'udpPorts',
  'portV6',
  'worldName',
  'viewDistance',
] as const;

export type BedrockPropertiesField = (typeof BEDROCK_PROPERTY_FIELD_NAMES)[number];

export interface BedrockPropertiesFields {
  serverName: string;
  gameMode: string;
  difficulty: string;
  maxPlayers: string;
  onlineMode: string;
  allowList: string;
  port: string;
  udpPorts: string;
  portV6: string;
  worldName: string;
  viewDistance: string;
}

export const BEDROCK_FIELD_TO_PROPERTY_KEY: Record<BedrockPropertiesField, BedrockPropertiesKey> = {
  serverName: 'server-name',
  gameMode: 'gamemode',
  difficulty: 'difficulty',
  maxPlayers: 'max-players',
  onlineMode: 'online-mode',
  allowList: 'allow-list',
  port: 'server-port',
  udpPorts: 'server-udp-ports',
  portV6: 'server-portv6',
  worldName: 'level-name',
  viewDistance: 'view-distance',
};

export const BEDROCK_PROPERTY_KEY_TO_FIELD: Record<BedrockPropertiesKey, BedrockPropertiesField> = {
  'server-name': 'serverName',
  gamemode: 'gameMode',
  difficulty: 'difficulty',
  'max-players': 'maxPlayers',
  'online-mode': 'onlineMode',
  'allow-list': 'allowList',
  'server-port': 'port',
  'server-udp-ports': 'udpPorts',
  'server-portv6': 'portV6',
  'level-name': 'worldName',
  'view-distance': 'viewDistance',
};

export type BedrockPropertiesIssueCode =
  | 'malformed_line'
  | 'duplicate_key'
  | 'invalid_value'
  | 'missing_key';

export interface BedrockPropertiesIssue {
  code: BedrockPropertiesIssueCode;
  line: number | null;
  key: string | null;
}

export interface BedrockPropertiesWarning {
  code: 'port_below_1024';
  line: number | null;
  key: string | null;
}

export interface BedrockPropertiesLine {
  kind: 'blank' | 'comment' | 'property';
  raw: string;
  key?: string;
  value?: string;
  line: number;
}

export interface ParsedBedrockProperties {
  lines: BedrockPropertiesLine[];
  rawValues: Record<string, string>;
  fields: Partial<BedrockPropertiesFields>;
  issues: BedrockPropertiesIssue[];
  warnings: BedrockPropertiesWarning[];
  hasStructuralErrors: boolean;
  hasInvalidValues: boolean;
}

export type BedrockConfigErrorCode =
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
  | 'busy'
  | 'io';

export type BedrockPropertiesReadResult =
  | {
      ok: true;
      fields: Partial<BedrockPropertiesFields>;
      issues: BedrockPropertiesIssue[];
      warnings: BedrockPropertiesWarning[];
      hasStructuralErrors: boolean;
      hasInvalidValues: boolean;
    }
  | { ok: false; error: { code: BedrockConfigErrorCode } };

export type BedrockPropertiesSaveResult =
  | { ok: true }
  | { ok: false; error: { code: BedrockConfigErrorCode } };

export type BedrockPropertyFieldsValidation =
  | { ok: true; fields: BedrockPropertiesFields }
  | { ok: false; issues: Array<{ field: BedrockPropertiesField; code: 'invalid_value' }> };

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

export function normalizeBedrockPropertyValue(
  key: BedrockPropertiesKey,
  rawValue: string,
): string | null {
  const issues: ValidationIssue[] = [];
  const trimmed = rawValue.trim();
  switch (key) {
    case 'server-name': {
      return validateBedrockServerName(trimmed, 'serverName', issues);
    }
    case 'gamemode': {
      return validateBedrockGameMode(trimmed, 'gameMode', issues) as BedrockGameMode | null;
    }
    case 'difficulty': {
      return validateBedrockDifficulty(trimmed, 'difficulty', issues) as BedrockDifficulty | null;
    }
    case 'max-players': {
      const value = parseIntegerString(trimmed, 1, 1000);
      if (value === null) {
        return null;
      }
      const validated = validateBedrockMaxPlayers(value, 'maxPlayers', issues);
      return validated === null ? null : String(validated);
    }
    case 'online-mode':
    case 'allow-list': {
      const lower = trimmed.toLowerCase();
      if (lower === 'true' || lower === 'false') {
        return lower;
      }
      return null;
    }
    case 'server-port': {
      const value = parseIntegerString(trimmed, 1, 65535);
      return value === null ? null : String(validateBedrockPort(value, 'port', issues));
    }
    case 'server-udp-ports': {
      return validateBedrockUdpPorts(trimmed, 'udpPorts', issues);
    }
    case 'server-portv6': {
      if (trimmed === '') {
        return '';
      }
      const value = parseIntegerString(trimmed, 1, 65535);
      return value === null ? null : String(validateBedrockPort(value, 'portV6', issues));
    }
    case 'level-name': {
      return validateBedrockWorldName(rawValue, 'level-name', issues);
    }
    case 'view-distance': {
      const value = parseIntegerString(trimmed, 5, 1024);
      return value === null
        ? null
        : String(validateBedrockViewDistance(value, 'viewDistance', issues));
    }
    default:
      return null;
  }
}

export function validateBedrockPropertyFields(
  value: unknown,
): BedrockPropertyFieldsValidation {
  const fail: BedrockPropertyFieldsValidation = {
    ok: false,
    issues: [{ field: 'port', code: 'invalid_value' }],
  };
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return fail;
  }
  const record = value as Record<string, unknown>;
  const fieldNames = BEDROCK_PROPERTY_FIELD_NAMES;
  const issues: Array<{ field: BedrockPropertiesField; code: 'invalid_value' }> = [];
  const fields = {} as Record<BedrockPropertiesField, string>;
  for (const key of Object.keys(record)) {
    if (!(key in BEDROCK_FIELD_TO_PROPERTY_KEY)) {
      return fail;
    }
  }
  for (const field of fieldNames) {
    const raw = record[field];
    if (typeof raw !== 'string') {
      issues.push({ field, code: 'invalid_value' });
      continue;
    }
    const propertyKey = BEDROCK_FIELD_TO_PROPERTY_KEY[field];
    const normalized = normalizeBedrockPropertyValue(propertyKey, raw);
    if (normalized === null) {
      issues.push({ field, code: 'invalid_value' });
      continue;
    }
    fields[field] = field === 'serverName' ? normalized : normalized;
  }
  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, fields: fields as BedrockPropertiesFields };
}

export function parseBedrockProperties(text: string): ParsedBedrockProperties {
  const physicalLines = text.split(/\r?\n/);
  if (physicalLines.length > 0 && physicalLines[physicalLines.length - 1] === '') {
    physicalLines.pop();
  }
  const lines: BedrockPropertiesLine[] = [];
  const rawValues: Record<string, string> = {};
  const firstLineByKey = new Map<string, number>();
  const issues: BedrockPropertiesIssue[] = [];
  const warnings: BedrockPropertiesWarning[] = [];

  physicalLines.forEach((raw, index) => {
    const lineNumber = index + 1;
    const trimmedStart = raw.trimStart();
    if (trimmedStart.length === 0) {
      lines.push({ kind: 'blank', raw, line: lineNumber });
      return;
    }
    if (trimmedStart.startsWith('#') || trimmedStart.startsWith('!')) {
      lines.push({ kind: 'comment', raw, line: lineNumber });
      return;
    }
    const equalsIndex = raw.indexOf('=');
    if (equalsIndex <= 0) {
      issues.push({ code: 'malformed_line', line: lineNumber, key: null });
      lines.push({ kind: 'property', raw, line: lineNumber });
      return;
    }
    const key = raw.slice(0, equalsIndex).trim();
    const value = raw.slice(equalsIndex + 1).trim();
    if (key.length === 0 || !/^[A-Za-z0-9_.-]+$/.test(key)) {
      issues.push({ code: 'malformed_line', line: lineNumber, key: null });
      lines.push({ kind: 'property', raw, line: lineNumber });
      return;
    }
    lines.push({ kind: 'property', raw, key, value, line: lineNumber });
    if (firstLineByKey.has(key)) {
      issues.push({ code: 'duplicate_key', line: lineNumber, key });
      return;
    }
    firstLineByKey.set(key, lineNumber);
    rawValues[key] = value;
  });

  const fields: Partial<BedrockPropertiesFields> = {};
  for (const key of BEDROCK_PROPERTY_KEYS) {
    if (!(key in rawValues)) {
      if (REQUIRED_BEDROCK_PROPERTY_KEYS.includes(key)) {
        issues.push({ code: 'missing_key', line: null, key });
      }
      continue;
    }
    const raw = rawValues[key] as string;
    const normalized = normalizeBedrockPropertyValue(key, raw);
    if (normalized === null && !(key === 'server-udp-ports' || key === 'server-portv6')) {
      issues.push({ code: 'invalid_value', line: firstLineByKey.get(key) ?? null, key });
      continue;
    }
    if (normalized === null) {
      issues.push({ code: 'invalid_value', line: firstLineByKey.get(key) ?? null, key });
      continue;
    }
    const field = BEDROCK_PROPERTY_KEY_TO_FIELD[key];
    fields[field] = normalized;
    if ((key === 'server-port' || key === 'server-portv6') && normalized !== '') {
      const portValue = Number(normalized);
      if (Number.isInteger(portValue) && portValue < 1024) {
        warnings.push({
          code: 'port_below_1024',
          line: firstLineByKey.get(key) ?? null,
          key,
        });
      }
    }
  }

  const hasStructuralErrors = issues.some(
    (issue) => issue.code === 'malformed_line' || issue.code === 'duplicate_key',
  );
  const hasInvalidValues = issues.some(
    (issue) => issue.code === 'invalid_value' || issue.code === 'missing_key',
  );
  return {
    lines,
    rawValues,
    fields,
    issues,
    warnings,
    hasStructuralErrors,
    hasInvalidValues,
  };
}

export type UpdateBedrockPropertiesResult =
  | { ok: true; content: string }
  | { ok: false; error: { code: 'invalid_fields' | 'structural_error' } };

export function updateBedrockProperties(
  text: string,
  fieldsInput: unknown,
): UpdateBedrockPropertiesResult {
  const parsed = parseBedrockProperties(text);
  if (parsed.hasStructuralErrors) {
    return { ok: false, error: { code: 'structural_error' } };
  }
  const validated = validateBedrockPropertyFields(fieldsInput);
  if (!validated.ok) {
    return { ok: false, error: { code: 'invalid_fields' } };
  }
  const fields = validated.fields;
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const writtenKeys = new Set<BedrockPropertiesKey>();
  const outputLines: string[] = [];
  for (const line of parsed.lines) {
    if (line.kind === 'property' && line.key !== undefined) {
      const knownKey = (BEDROCK_PROPERTY_KEYS as readonly string[]).includes(line.key)
        ? (line.key as BedrockPropertiesKey)
        : null;
      if (knownKey === null) {
        outputLines.push(line.raw);
        continue;
      }
      const field = BEDROCK_PROPERTY_KEY_TO_FIELD[knownKey];
      const value = fields[field];
      const optional = knownKey === 'server-udp-ports' || knownKey === 'server-portv6';
      if (optional && value === '') {
        outputLines.push(`# ${knownKey}=`);
      } else {
        outputLines.push(`${knownKey}=${value}`);
      }
      writtenKeys.add(knownKey);
    } else {
      outputLines.push(line.raw);
    }
  }
  for (const key of BEDROCK_PROPERTY_KEYS) {
    if (!writtenKeys.has(key)) {
      const field = BEDROCK_PROPERTY_KEY_TO_FIELD[key];
      const value = fields[field];
      if ((key === 'server-udp-ports' || key === 'server-portv6') && value === '') {
        continue;
      }
      outputLines.push(`${key}=${value}`);
    }
  }
  return { ok: true, content: `${outputLines.join(newline)}${newline}` };
}
