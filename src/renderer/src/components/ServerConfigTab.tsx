import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  FIELD_TO_PROPERTY_KEY,
  validateServerPropertyFields,
  type ServerPropertiesField,
  type ServerPropertiesFields,
  type ServerPropertiesIssue,
} from '../../../shared/server-properties';
import type { ServerStatus } from '../../../shared/server-runtime';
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

export function ServerConfigTab({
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
      setForm({
        port: result.fields.port ?? '',
        maxPlayers: result.fields.maxPlayers ?? '',
        gameMode: result.fields.gameMode ?? '',
        difficulty: result.fields.difficulty ?? '',
        worldName: result.fields.worldName ?? '',
        motd: result.fields.motd ?? '',
        onlineMode: result.fields.onlineMode ?? '',
        pvp: result.fields.pvp ?? '',
        viewDistance: result.fields.viewDistance ?? '',
        whiteList: result.fields.whiteList ?? '',
      });
      setFileIssues(result.issues);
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
