import { useState, type KeyboardEvent } from 'react';
import { APP_NAME, APP_VERSION } from '../../../shared/app-info';
import type { SettingsGetResult, SettingsUpdateResult } from '../../../shared/ipc';
import {
  LANGUAGES,
  LOG_RETENTION_MAX_DAYS,
  LOG_RETENTION_MIN_DAYS,
  RAM_MAX_MB,
  RAM_MIN_MB,
  type Language,
  type SettingsPatch,
  type SettingsV1,
  type Theme,
} from '../../../shared/settings';
import { t } from '../i18n';
import { applyTheme } from '../theme';

type SaveStatus = 'idle' | 'saving' | 'saved';
type DirectoryField = 'server' | 'download';

function handleEnter(event: KeyboardEvent<HTMLInputElement>, action: () => void): void {
  if (event.key === 'Enter') {
    event.preventDefault();
    action();
  }
}

function failureMessage(result: SettingsUpdateResult): string {
  if (result.ok) {
    return '';
  }
  if (result.error.code === 'forbidden') {
    return t('settings.errors.forbidden');
  }
  return t('settings.errors.saveFailed');
}

function loadErrorMessage(load: SettingsGetResult | null): string | null {
  if (load === null) {
    return t('settings.errors.loadFailed');
  }
  if (load.ok) {
    return null;
  }
  return load.error.code === 'forbidden'
    ? t('settings.errors.forbidden')
    : t('settings.errors.loadFailed');
}

export function SettingsPage({ initialLoad }: { initialLoad: SettingsGetResult | null }) {
  const initialOk = initialLoad !== null && initialLoad.ok ? initialLoad : null;
  const initialSettings = initialOk?.settings ?? null;
  const recovery = initialOk?.recovery ?? null;
  const settingsFilePath = initialOk?.settingsFilePath ?? null;

  const [settings, setSettings] = useState<SettingsV1 | null>(initialSettings);
  const [serverDir, setServerDir] = useState(initialSettings?.defaultServerDirectory ?? '');
  const [downloadDir, setDownloadDir] = useState(initialSettings?.downloadDirectory ?? '');
  const [minRam, setMinRam] = useState(
    initialSettings !== null ? String(initialSettings.ram.minRamMb) : '',
  );
  const [maxRam, setMaxRam] = useState(
    initialSettings !== null ? String(initialSettings.ram.maxRamMb) : '',
  );
  const [retention, setRetention] = useState(
    initialSettings !== null ? String(initialSettings.logRetentionDays) : '',
  );

  const [serverDirError, setServerDirError] = useState<string | null>(null);
  const [downloadDirError, setDownloadDirError] = useState<string | null>(null);
  const [ramError, setRamError] = useState<string | null>(null);
  const [retentionError, setRetentionError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');

  async function savePatch(patch: SettingsPatch): Promise<SettingsUpdateResult> {
    setSaveStatus('saving');
    let result: SettingsUpdateResult;
    try {
      result = await window.cubidock.settings.update(patch);
    } catch {
      result = { ok: false, error: { code: 'io' } };
    }
    if (result.ok) {
      setSettings(result.settings);
      setSaveStatus('saved');
    } else {
      setSaveStatus('idle');
    }
    return result;
  }

  async function changeTheme(theme: Theme): Promise<void> {
    if (settings === null || settings.theme === theme) {
      return;
    }
    const previous = settings;
    setGeneralError(null);
    setSettings({ ...settings, theme });
    applyTheme(theme);
    const result = await savePatch({ theme });
    if (!result.ok) {
      setSettings(previous);
      applyTheme(previous.theme);
      setGeneralError(failureMessage(result));
      return;
    }
    applyTheme(result.settings.theme);
  }

  async function changeNotifications(enabled: boolean): Promise<void> {
    if (settings === null) {
      return;
    }
    const previous = settings;
    setGeneralError(null);
    setSettings({ ...settings, notifications: enabled });
    const result = await savePatch({ notifications: enabled });
    if (!result.ok) {
      setSettings(previous);
      setGeneralError(failureMessage(result));
    }
  }

  async function changeLanguage(language: Language): Promise<void> {
    if (settings === null) {
      return;
    }
    const previous = settings;
    setGeneralError(null);
    setSettings({ ...settings, language });
    const result = await savePatch({ language });
    if (!result.ok) {
      setSettings(previous);
      setGeneralError(failureMessage(result));
    }
  }

  async function commitDirectory(field: DirectoryField, explicitValue?: string): Promise<void> {
    const value = explicitValue ?? (field === 'server' ? serverDir : downloadDir);
    const patch: SettingsPatch =
      field === 'server' ? { defaultServerDirectory: value } : { downloadDirectory: value };
    if (field === 'server') {
      setServerDirError(null);
    } else {
      setDownloadDirError(null);
    }
    setGeneralError(null);
    const result = await savePatch(patch);
    if (result.ok) {
      setServerDir(result.settings.defaultServerDirectory);
      setDownloadDir(result.settings.downloadDirectory);
      return;
    }
    const message =
      result.error.code === 'validation'
        ? t('settings.errors.invalidPath')
        : failureMessage(result);
    if (field === 'server') {
      setServerDirError(message);
    } else {
      setDownloadDirError(message);
    }
  }

  async function commitRam(): Promise<void> {
    setRamError(null);
    setGeneralError(null);
    const result = await savePatch({
      ram: { minRamMb: Number(minRam), maxRamMb: Number(maxRam) },
    });
    if (result.ok) {
      setMinRam(String(result.settings.ram.minRamMb));
      setMaxRam(String(result.settings.ram.maxRamMb));
      return;
    }
    if (result.error.code === 'validation') {
      const first = result.error.issues[0];
      setRamError(
        first?.code === 'min_greater_than_max'
          ? t('settings.errors.ramOrder')
          : t('settings.errors.invalidRam', { min: RAM_MIN_MB, max: RAM_MAX_MB }),
      );
      return;
    }
    setRamError(failureMessage(result));
  }

  async function commitRetention(): Promise<void> {
    setRetentionError(null);
    setGeneralError(null);
    const result = await savePatch({ logRetentionDays: Number(retention) });
    if (result.ok) {
      setRetention(String(result.settings.logRetentionDays));
      return;
    }
    if (result.error.code === 'validation') {
      setRetentionError(
        t('settings.errors.invalidRetention', {
          min: LOG_RETENTION_MIN_DAYS,
          max: LOG_RETENTION_MAX_DAYS,
        }),
      );
      return;
    }
    setRetentionError(failureMessage(result));
  }

  async function browseDirectory(field: DirectoryField): Promise<void> {
    if (field === 'server') {
      setServerDirError(null);
    } else {
      setDownloadDirError(null);
    }
    setGeneralError(null);
    let result;
    try {
      result = await window.cubidock.dialog.selectDirectory(field);
    } catch {
      result = { ok: false as const, error: { code: 'io' as const } };
    }
    if (!result.ok) {
      const message =
        result.error.code === 'forbidden'
          ? t('settings.errors.forbidden')
          : result.error.code === 'validation'
            ? t('settings.errors.invalidPath')
            : t('settings.errors.dialogFailed');
      if (field === 'server') {
        setServerDirError(message);
      } else {
        setDownloadDirError(message);
      }
      return;
    }
    if (result.canceled || result.path === null) {
      return;
    }
    if (field === 'server') {
      setServerDir(result.path);
    } else {
      setDownloadDir(result.path);
    }
    await commitDirectory(field, result.path);
  }

  if (settings === null) {
    return (
      <>
        <h1 className="page-title">{t('settings.title')}</h1>
        <p className="field-error" role="alert">
          {loadErrorMessage(initialLoad) ?? t('settings.errors.loadFailed')}
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="page-title">{t('settings.title')}</h1>
      <div className="settings">
        {recovery !== null && (
          <section className="notice" role="status" aria-labelledby="recovery-title">
            <h2 id="recovery-title">{t('settings.recovery.title')}</h2>
            <p>
              {recovery.backupPath !== null
                ? t('settings.recovery.message', { path: recovery.backupPath })
                : t('settings.recovery.unpreserved')}
            </p>
          </section>
        )}
        {generalError !== null && (
          <p className="field-error" role="alert">
            {generalError}
          </p>
        )}
        <p className="saved-status" role="status" aria-live="polite">
          {saveStatus === 'saved' ? t('settings.saved') : ''}
        </p>

        <section className="settings-section" aria-labelledby="appearance-title">
          <h2 id="appearance-title">{t('settings.sections.appearance')}</h2>
          <fieldset>
            <legend>{t('settings.theme.legend')}</legend>
            <div className="radio-row">
              <label className="radio-option" htmlFor="theme-light">
                <input
                  id="theme-light"
                  type="radio"
                  name="theme"
                  value="light"
                  checked={settings.theme === 'light'}
                  onChange={() => void changeTheme('light')}
                />
                {t('settings.theme.light')}
              </label>
              <label className="radio-option" htmlFor="theme-dark">
                <input
                  id="theme-dark"
                  type="radio"
                  name="theme"
                  value="dark"
                  checked={settings.theme === 'dark'}
                  onChange={() => void changeTheme('dark')}
                />
                {t('settings.theme.dark')}
              </label>
            </div>
          </fieldset>
        </section>

        <section className="settings-section" aria-labelledby="directories-title">
          <h2 id="directories-title">{t('settings.sections.directories')}</h2>
          <div className="field">
            <label htmlFor="default-server-directory">
              {t('settings.defaultServerDirectory.label')}
            </label>
            <div className="field-row">
              <input
                id="default-server-directory"
                type="text"
                value={serverDir}
                aria-invalid={serverDirError !== null}
                aria-describedby={
                  serverDirError !== null ? 'default-server-directory-help default-server-directory-error' : 'default-server-directory-help'
                }
                onChange={(event) => setServerDir(event.target.value)}
                onBlur={() => void commitDirectory('server')}
                onKeyDown={(event) => handleEnter(event, () => void commitDirectory('server'))}
              />
              <button type="button" onClick={() => void browseDirectory('server')}>
                {t('settings.browse')}
              </button>
            </div>
            <p className="help-text" id="default-server-directory-help">
              {t('settings.defaultServerDirectory.help')}
            </p>
            {serverDirError !== null && (
              <p className="field-error" id="default-server-directory-error" role="alert">
                {serverDirError}
              </p>
            )}
          </div>

          <div className="field">
            <label htmlFor="download-directory">{t('settings.downloadDirectory.label')}</label>
            <div className="field-row">
              <input
                id="download-directory"
                type="text"
                value={downloadDir}
                aria-invalid={downloadDirError !== null}
                aria-describedby={
                  downloadDirError !== null ? 'download-directory-help download-directory-error' : 'download-directory-help'
                }
                onChange={(event) => setDownloadDir(event.target.value)}
                onBlur={() => void commitDirectory('download')}
                onKeyDown={(event) => handleEnter(event, () => void commitDirectory('download'))}
              />
              <button type="button" onClick={() => void browseDirectory('download')}>
                {t('settings.browse')}
              </button>
            </div>
            <p className="help-text" id="download-directory-help">
              {t('settings.downloadDirectory.help')}
            </p>
            {downloadDirError !== null && (
              <p className="field-error" id="download-directory-error" role="alert">
                {downloadDirError}
              </p>
            )}
          </div>
        </section>

        <section className="settings-section" aria-labelledby="server-defaults-title">
          <h2 id="server-defaults-title">{t('settings.sections.serverDefaults')}</h2>
          <fieldset aria-describedby={ramError !== null ? 'ram-help ram-error' : 'ram-help'}>
            <legend>{t('settings.ram.legend')}</legend>
            <div className="field">
              <label htmlFor="ram-min">{t('settings.ram.min')}</label>
              <input
                id="ram-min"
                type="number"
                min={RAM_MIN_MB}
                max={RAM_MAX_MB}
                step={1}
                value={minRam}
                aria-invalid={ramError !== null}
                onChange={(event) => setMinRam(event.target.value)}
                onBlur={() => void commitRam()}
                onKeyDown={(event) => handleEnter(event, () => void commitRam())}
              />
            </div>
            <div className="field">
              <label htmlFor="ram-max">{t('settings.ram.max')}</label>
              <input
                id="ram-max"
                type="number"
                min={RAM_MIN_MB}
                max={RAM_MAX_MB}
                step={1}
                value={maxRam}
                aria-invalid={ramError !== null}
                onChange={(event) => setMaxRam(event.target.value)}
                onBlur={() => void commitRam()}
                onKeyDown={(event) => handleEnter(event, () => void commitRam())}
              />
            </div>
            <p className="help-text" id="ram-help">
              {t('settings.ram.help')}
            </p>
            {ramError !== null && (
              <p className="field-error" id="ram-error" role="alert">
                {ramError}
              </p>
            )}
          </fieldset>
        </section>

        <section className="settings-section" aria-labelledby="notifications-title">
          <h2 id="notifications-title">{t('settings.sections.notifications')}</h2>
          <div className="field">
            <label className="checkbox-row" htmlFor="notifications-enabled">
              <input
                id="notifications-enabled"
                type="checkbox"
                checked={settings.notifications}
                onChange={(event) => void changeNotifications(event.target.checked)}
              />
              {t('settings.notifications.label')}
            </label>
            <p className="help-text">{t('settings.notifications.help')}</p>
          </div>
        </section>

        <section className="settings-section" aria-labelledby="log-management-title">
          <h2 id="log-management-title">{t('settings.sections.logManagement')}</h2>
          <div className="field">
            <label htmlFor="log-retention">{t('settings.logRetention.label')}</label>
            <input
              id="log-retention"
              type="number"
              min={LOG_RETENTION_MIN_DAYS}
              max={LOG_RETENTION_MAX_DAYS}
              step={1}
              value={retention}
              aria-invalid={retentionError !== null}
              aria-describedby={
                retentionError !== null ? 'log-retention-help log-retention-error' : 'log-retention-help'
              }
              onChange={(event) => setRetention(event.target.value)}
              onBlur={() => void commitRetention()}
              onKeyDown={(event) => handleEnter(event, () => void commitRetention())}
            />
            <p className="help-text" id="log-retention-help">
              {t('settings.logRetention.help')}
            </p>
            {retentionError !== null && (
              <p className="field-error" id="log-retention-error" role="alert">
                {retentionError}
              </p>
            )}
          </div>
        </section>

        <section className="settings-section" aria-labelledby="language-title">
          <h2 id="language-title">{t('settings.sections.language')}</h2>
          <div className="field">
            <label htmlFor="language-select">{t('settings.language.label')}</label>
            <select
              id="language-select"
              value={settings.language}
              onChange={(event) => void changeLanguage(event.target.value as Language)}
            >
              {LANGUAGES.map((language) => (
                <option key={language} value={language}>
                  {t('settings.language.english')}
                </option>
              ))}
            </select>
            <p className="help-text">{t('settings.language.help')}</p>
          </div>
        </section>

        <section className="settings-section" aria-labelledby="app-info-title">
          <h2 id="app-info-title">{t('settings.sections.appInfo')}</h2>
          <dl className="app-info-list">
            <dt>{t('settings.appInfo.name')}</dt>
            <dd>{APP_NAME}</dd>
            <dt>{t('settings.appInfo.version')}</dt>
            <dd>{APP_VERSION}</dd>
            <dt>{t('settings.appInfo.settingsFile')}</dt>
            <dd>{settingsFilePath ?? ''}</dd>
          </dl>
        </section>
      </div>
    </>
  );
}
