import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  FIELD_TO_PROPERTY_KEY,
  validateServerPropertyFields,
  type ServerPropertiesField,
  type ServerPropertiesFields,
  type ServerPropertiesIssue,
} from '../../../shared/server-properties';
import type { ServerStatus } from '../../../shared/server-runtime';
import {
  BEDROCK_DIFFICULTIES,
  BEDROCK_GAME_MODES,
} from '../../../shared/bedrock';
import {
  validateBedrockPropertyFields,
  type BedrockPropertiesField,
  type BedrockPropertiesFields,
  type BedrockPropertiesIssue,
  type BedrockPropertiesWarning,
} from '../../../shared/bedrock-properties';
import { t } from '../i18n';

const EMPTY_FORM: ServerPropertiesFields = {
  port: '',
  maxPlayers: '',
  gameMode: '',
  difficulty: '',
  worldName: '',
  motd: '',
  onlineMode: '',
  pvp: '',
  viewDistance: '',
  whiteList: '',
};

interface FieldConfig {
  field: ServerPropertiesField;
  labelKey: string;
  kind: 'text' | 'select';
  options?: string[];
}

const FIELD_CONFIG: readonly FieldConfig[] = [
  { field: 'port', labelKey: 'serverDetail.config.fields.port', kind: 'text' },
  { field: 'maxPlayers', labelKey: 'serverDetail.config.fields.maxPlayers', kind: 'text' },
  {
    field: 'gameMode',
    labelKey: 'serverDetail.config.fields.gameMode',
    kind: 'select',
    options: ['survival', 'creative', 'adventure', 'spectator'],
  },
  {
    field: 'difficulty',
    labelKey: 'serverDetail.config.fields.difficulty',
    kind: 'select',
    options: ['peaceful', 'easy', 'normal', 'hard'],
  },
  { field: 'worldName', labelKey: 'serverDetail.config.fields.worldName', kind: 'text' },
  { field: 'motd', labelKey: 'serverDetail.config.fields.motd', kind: 'text' },
  {
    field: 'onlineMode',
    labelKey: 'serverDetail.config.fields.onlineMode',
    kind: 'select',
    options: ['true', 'false'],
  },
  { field: 'pvp', labelKey: 'serverDetail.config.fields.pvp', kind: 'select', options: ['true', 'false'] },
  { field: 'viewDistance', labelKey: 'serverDetail.config.fields.viewDistance', kind: 'text' },
  {
    field: 'whiteList',
    labelKey: 'serverDetail.config.fields.whiteList',
    kind: 'select',
    options: ['true', 'false'],
  },
];

const LOAD_ERROR_KEYS: Record<string, string> = {
  missing: 'serverDetail.config.missing',
  symlink: 'serverDetail.config.symlink',
  too_large: 'serverDetail.config.tooLarge',
  invalid_encoding: 'serverDetail.config.invalidEncoding',
};

function configLoadErrorText(code: string): string {
  const key = LOAD_ERROR_KEYS[code];
  return key === undefined ? t('serverDetail.config.loadError') : t(key);
}

function configSaveErrorText(code: string): string {
  if (code === 'server_active') {
    return t('serverDetail.config.errors.server_active');
  }
  if (code === 'structural_error') {
    return t('serverDetail.config.structuralError');
  }
  if (code === 'invalid_fields') {
    return t('serverDetail.config.invalidForm');
  }
  const key = `serverDetail.config.saveErrors.${code}`;
  const message = t(key);
  return message === key ? t('serverDetail.config.saveErrors.generic') : message;
}

function issueText(issue: ServerPropertiesIssue): string {
  switch (issue.code) {
    case 'malformed_line':
      return t('serverDetail.config.malformedLine', { line: String(issue.line ?? 0) });
    case 'duplicate_key':
      return t('serverDetail.config.duplicateKey', {
        line: String(issue.line ?? 0),
        key: issue.key ?? '',
      });
    case 'invalid_value':
      return t('serverDetail.config.invalidValueIssue', {
        line: String(issue.line ?? 0),
        key: issue.key ?? '',
      });
    case 'missing_key':
      return t('serverDetail.config.missingKey', { key: issue.key ?? '' });
    default:
      return '';
  }
}

function JavaConfigTab({
  serverId,
  status,
}: {
  serverId: string;
  status: ServerStatus;
}) {
  const [form, setForm] = useState<ServerPropertiesFields>(EMPTY_FORM);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadErrorCode, setLoadErrorCode] = useState('generic');
  const [fileIssues, setFileIssues] = useState<ServerPropertiesIssue[]>([]);
  const [structuralErrors, setStructuralErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(
    async (keepNotice: boolean) => {
      setLoadStatus('loading');
      if (!keepNotice) {
        setSaveNotice(null);
      }
      setSaveError(null);
      let result;
      try {
        result = await window.cubidock.config.get(serverId);
      } catch {
        result = null;
      }
      if (result === null || !result.ok) {
        const code = result === null ? 'generic' : result.error.code;
        setLoadErrorCode(code);
        setFileIssues([]);
        setStructuralErrors(false);
        setLoadStatus('error');
        return;
      }
      const fields = result.fields as Partial<ServerPropertiesFields>;
      setForm({
        port: fields.port ?? '',
        maxPlayers: fields.maxPlayers ?? '',
        gameMode: fields.gameMode ?? '',
        difficulty: fields.difficulty ?? '',
        worldName: fields.worldName ?? '',
        motd: fields.motd ?? '',
        onlineMode: fields.onlineMode ?? '',
        pvp: fields.pvp ?? '',
        viewDistance: fields.viewDistance ?? '',
        whiteList: fields.whiteList ?? '',
      });
      setFileIssues(result.issues as ServerPropertiesIssue[]);
      setStructuralErrors(result.hasStructuralErrors);
      setLoadStatus('ready');
    },
    [serverId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const validation = validateServerPropertyFields(form);
  const fieldErrorSet = new Set<ServerPropertiesField>(
    validation.ok ? [] : validation.issues.map((issue) => issue.field),
  );
  const serverEditable = status === 'stopped' || status === 'crashed';
  const canSave =
    loadStatus === 'ready' &&
    !structuralErrors &&
    validation.ok &&
    serverEditable &&
    !saving;

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!canSave) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    let result;
    try {
      result = await window.cubidock.config.save(serverId, form);
    } catch {
      result = null;
    }
    setSaving(false);
    if (result === null || !result.ok) {
      setSaveError(configSaveErrorText(result === null ? 'generic' : result.error.code));
      return;
    }
    await load(true);
    setSaveNotice(t('serverDetail.config.saved'));
  }

  if (loadStatus === 'loading') {
    return (
      <section aria-label={t('serverDetail.config.title')}>
        <h2>{t('serverDetail.config.title')}</h2>
        <p className="page-text" role="status">
          {t('serverDetail.config.loading')}
        </p>
      </section>
    );
  }

  if (loadStatus === 'error') {
    return (
      <section aria-label={t('serverDetail.config.title')}>
        <h2>{t('serverDetail.config.title')}</h2>
        <div className="notice" role="alert">
          <p>{configLoadErrorText(loadErrorCode)}</p>
          <button type="button" onClick={() => void load(false)}>
            {t('serverDetail.config.retry')}
          </button>
        </div>
      </section>
    );
  }

  const issueItems = fileIssues.map((issue, index) => (
    <li key={`${issue.code}-${issue.key ?? ''}-${String(issue.line ?? '')}-${String(index)}`}>
      {issueText(issue)}
    </li>
  ));

  return (
    <section aria-label={t('serverDetail.config.title')}>
      <h2>{t('serverDetail.config.title')}</h2>
      {fileIssues.length > 0 && (
        <div className="notice config-issues-box" role="alert" aria-labelledby="config-issues-title">
          <h3 id="config-issues-title">{t('serverDetail.config.invalidBannerTitle')}</h3>
          <p>
            {structuralErrors
              ? t('serverDetail.config.structuralBannerHint')
              : t('serverDetail.config.invalidBannerHint')}
          </p>
          <ul className="config-issues">{issueItems}</ul>
        </div>
      )}
      <form className="config-form" onSubmit={(event) => void save(event)}>
        <div className="field-grid">
          {FIELD_CONFIG.map((item) => {
            const field = item.field;
            const propertyKey = FIELD_TO_PROPERTY_KEY[field];
            const inputId = `config-${field}`;
            const invalid = fieldErrorSet.has(field);
            return (
              <div className="field" key={field} data-field={propertyKey}>
                <label htmlFor={inputId}>{t(item.labelKey)}</label>
                {item.kind === 'select' ? (
                  <select
                    id={inputId}
                    value={form[field]}
                    disabled={saving}
                    aria-invalid={invalid}
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, [field]: event.target.value }))
                    }
                  >
                    <option value="">--</option>
                    {(item.options ?? []).map((option) => (
                      <option key={option} value={option}>
                        {t(`serverDetail.config.options.${option}`)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={inputId}
                    type="text"
                    value={form[field]}
                    disabled={saving}
                    aria-invalid={invalid}
                    autoComplete="off"
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, [field]: event.target.value }))
                    }
                  />
                )}
                {invalid && (
                  <p className="field-error">{t(`serverDetail.config.errors.${field}`)}</p>
                )}
              </div>
            );
          })}
        </div>
        <p className="help-text">{t('serverDetail.config.unknownKeysHint')}</p>
        {!serverEditable && (
          <p className="help-text" role="status">
            {t('serverDetail.config.runningHint')}
          </p>
        )}
        {structuralErrors && <p className="help-text">{t('serverDetail.config.structuralError')}</p>}
        {saveError !== null && (
          <p className="field-error" role="alert">
            {saveError}
          </p>
        )}
        <div className="detail-actions">
          <button type="submit" data-testid="config-save" disabled={!canSave}>
            {saving ? t('serverDetail.config.saving') : t('serverDetail.config.save')}
          </button>
          {saveNotice !== null && (
            <p className="saved-status" role="status">
              {saveNotice}
            </p>
          )}
        </div>
      </form>
    </section>
  );
}

const EMPTY_BEDROCK_FORM: BedrockPropertiesFields = {
  serverName: '',
  gameMode: '',
  difficulty: '',
  maxPlayers: '',
  onlineMode: '',
  allowList: '',
  port: '',
  udpPorts: '',
  portV6: '',
  worldName: '',
  viewDistance: '',
};

const BEDROCK_FIELD_CONFIG: ReadonlyArray<{
  field: BedrockPropertiesField;
  labelKey: string;
  kind: 'text' | 'select';
  options?: readonly string[];
}> = [
  { field: 'serverName', labelKey: 'serverDetail.config.fields.serverName', kind: 'text' },
  {
    field: 'gameMode',
    labelKey: 'serverDetail.config.fields.gameMode',
    kind: 'select',
    options: BEDROCK_GAME_MODES,
  },
  {
    field: 'difficulty',
    labelKey: 'serverDetail.config.fields.difficulty',
    kind: 'select',
    options: BEDROCK_DIFFICULTIES,
  },
  { field: 'maxPlayers', labelKey: 'serverDetail.config.fields.maxPlayers', kind: 'text' },
  {
    field: 'onlineMode',
    labelKey: 'serverDetail.config.fields.onlineMode',
    kind: 'select',
    options: ['true', 'false'],
  },
  {
    field: 'allowList',
    labelKey: 'serverDetail.config.fields.allowList',
    kind: 'select',
    options: ['true', 'false'],
  },
  { field: 'port', labelKey: 'serverDetail.config.fields.port', kind: 'text' },
  { field: 'udpPorts', labelKey: 'serverDetail.config.fields.udpPorts', kind: 'text' },
  { field: 'portV6', labelKey: 'serverDetail.config.fields.portV6', kind: 'text' },
  { field: 'worldName', labelKey: 'serverDetail.config.fields.worldName', kind: 'text' },
  { field: 'viewDistance', labelKey: 'serverDetail.config.fields.viewDistance', kind: 'text' },
];

function bedrockIssueText(issue: BedrockPropertiesIssue): string {
  switch (issue.code) {
    case 'malformed_line':
      return t('serverDetail.config.malformedLine', { line: String(issue.line ?? 0) });
    case 'duplicate_key':
      return t('serverDetail.config.duplicateKey', {
        line: String(issue.line ?? 0),
        key: issue.key ?? '',
      });
    case 'invalid_value':
      return t('serverDetail.config.invalidValueIssue', {
        line: String(issue.line ?? 0),
        key: issue.key ?? '',
      });
    case 'missing_key':
      return t('serverDetail.config.missingKey', { key: issue.key ?? '' });
    default:
      return '';
  }
}

function bedrockWarningText(warning: BedrockPropertiesWarning): string {
  if (warning.key === 'server-portv6') {
    return t('serverDetail.config.warnings.portV6Below1024');
  }
  return t('serverDetail.config.warnings.portBelow1024');
}

function BedrockConfigTab({
  serverId,
  status,
}: {
  serverId: string;
  status: ServerStatus;
}) {
  const [form, setForm] = useState<BedrockPropertiesFields>(EMPTY_BEDROCK_FORM);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadErrorCode, setLoadErrorCode] = useState('generic');
  const [fileIssues, setFileIssues] = useState<BedrockPropertiesIssue[]>([]);
  const [warnings, setWarnings] = useState<BedrockPropertiesWarning[]>([]);
  const [structuralErrors, setStructuralErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(
    async (keepNotice: boolean) => {
      setLoadStatus('loading');
      if (!keepNotice) {
        setSaveNotice(null);
      }
      setSaveError(null);
      let result;
      try {
        result = await window.cubidock.config.get(serverId);
      } catch {
        result = null;
      }
      if (result === null || !result.ok) {
        setLoadErrorCode(result === null ? 'generic' : result.error.code);
        setFileIssues([]);
        setWarnings([]);
        setStructuralErrors(false);
        setLoadStatus('error');
        return;
      }
      const fields = result.fields as Partial<BedrockPropertiesFields>;
      setForm({
        serverName: fields.serverName ?? '',
        gameMode: fields.gameMode ?? '',
        difficulty: fields.difficulty ?? '',
        maxPlayers: fields.maxPlayers ?? '',
        onlineMode: fields.onlineMode ?? '',
        allowList: fields.allowList ?? '',
        port: fields.port ?? '',
        udpPorts: fields.udpPorts ?? '',
        portV6: fields.portV6 ?? '',
        worldName: fields.worldName ?? '',
        viewDistance: fields.viewDistance ?? '',
      });
      setFileIssues(result.issues as BedrockPropertiesIssue[]);
      setWarnings((result as { warnings?: BedrockPropertiesWarning[] }).warnings ?? []);
      setStructuralErrors(result.hasStructuralErrors);
      setLoadStatus('ready');
    },
    [serverId],
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const validation = validateBedrockPropertyFields(form);
  const fieldErrorSet = new Set<BedrockPropertiesField>(
    validation.ok ? [] : validation.issues.map((issue) => issue.field),
  );
  const serverEditable = status === 'stopped' || status === 'crashed';
  const canSave =
    loadStatus === 'ready' &&
    !structuralErrors &&
    validation.ok &&
    serverEditable &&
    !saving;

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (!canSave) {
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveNotice(null);
    let result;
    try {
      result = await window.cubidock.config.save(serverId, form);
    } catch {
      result = null;
    }
    setSaving(false);
    if (result === null || !result.ok) {
      setSaveError(configSaveErrorText(result === null ? 'generic' : result.error.code));
      return;
    }
    await load(true);
    setSaveNotice(t('serverDetail.config.saved'));
  }

  if (loadStatus === 'loading') {
    return (
      <section aria-label={t('serverDetail.config.title')}>
        <h2>{t('serverDetail.config.title')}</h2>
        <p className="page-text" role="status">
          {t('serverDetail.config.loading')}
        </p>
      </section>
    );
  }

  if (loadStatus === 'error') {
    return (
      <section aria-label={t('serverDetail.config.title')}>
        <h2>{t('serverDetail.config.title')}</h2>
        <div className="notice" role="alert">
          <p>{configLoadErrorText(loadErrorCode)}</p>
          <button type="button" onClick={() => void load(false)}>
            {t('serverDetail.config.retry')}
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label={t('serverDetail.config.title')}>
      <h2>{t('serverDetail.config.title')}</h2>
      {fileIssues.length > 0 && (
        <div className="notice config-issues-box" role="alert" aria-labelledby="config-issues-title">
          <h3 id="config-issues-title">{t('serverDetail.config.invalidBannerTitle')}</h3>
          <p>
            {structuralErrors
              ? t('serverDetail.config.structuralBannerHint')
              : t('serverDetail.config.invalidBannerHint')}
          </p>
          <ul className="config-issues">
            {fileIssues.map((issue, index) => (
              <li key={`${issue.code}-${issue.key ?? ''}-${String(issue.line ?? '')}-${String(index)}`}>
                {bedrockIssueText(issue)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {warnings.length > 0 && (
        <div className="notice" role="status" aria-labelledby="bedrock-config-warnings-title">
          <h3 id="bedrock-config-warnings-title">{t('serverDetail.config.warningsTitle')}</h3>
          <ul>
            {warnings.map((warning, index) => (
              <li key={`${warning.code}-${warning.key ?? ''}-${String(index)}`}>
                {bedrockWarningText(warning)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <form className="config-form" onSubmit={(event) => void save(event)}>
        <div className="field-grid">
          {BEDROCK_FIELD_CONFIG.map((item) => {
            const field = item.field;
            const inputId = `bedrock-config-${field}`;
            const invalid = fieldErrorSet.has(field);
            return (
              <div className="field" key={field} data-field={field}>
                <label htmlFor={inputId}>{t(item.labelKey)}</label>
                {item.kind === 'select' ? (
                  <select
                    id={inputId}
                    value={form[field]}
                    disabled={saving}
                    aria-invalid={invalid}
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, [field]: event.target.value }))
                    }
                  >
                    <option value="">--</option>
                    {(item.options ?? []).map((option) => (
                      <option key={option} value={option}>
                        {t(`serverDetail.config.options.${option}`)}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={inputId}
                    type="text"
                    value={form[field]}
                    disabled={saving}
                    aria-invalid={invalid}
                    autoComplete="off"
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, [field]: event.target.value }))
                    }
                  />
                )}
                {invalid && (
                  <p className="field-error">{t(`serverDetail.config.bedrockErrors.${field}`)}</p>
                )}
              </div>
            );
          })}
        </div>
        <p className="help-text">{t('serverDetail.config.bedrockUnknownKeysHint')}</p>
        {!serverEditable && (
          <p className="help-text" role="status">
            {t('serverDetail.config.runningHint')}
          </p>
        )}
        {structuralErrors && <p className="help-text">{t('serverDetail.config.structuralError')}</p>}
        {saveError !== null && (
          <p className="field-error" role="alert">
            {saveError}
          </p>
        )}
        <div className="detail-actions">
          <button type="submit" data-testid="config-save" disabled={!canSave}>
            {saving ? t('serverDetail.config.saving') : t('serverDetail.config.save')}
          </button>
          {saveNotice !== null && (
            <p className="saved-status" role="status">
              {saveNotice}
            </p>
          )}
        </div>
      </form>
    </section>
  );
}

export function ServerConfigTab({
  serverId,
  status,
  edition,
}: {
  serverId: string;
  status: ServerStatus;
  edition: 'java' | 'bedrock';
}) {
  if (edition === 'bedrock') {
    return <BedrockConfigTab serverId={serverId} status={status} />;
  }
  return <JavaConfigTab serverId={serverId} status={status} />;
}
