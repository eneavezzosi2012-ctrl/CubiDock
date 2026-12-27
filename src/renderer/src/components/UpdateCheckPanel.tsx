import { useState } from 'react';
import { getUpdatePanelMode, type UpdateCheckResult } from '../../../shared/update';
import { t } from '../i18n';

function updateErrorMessage(code: string): string {
  const key = `update.errors.${code}`;
  const message = t(key);
  return message === key ? t('update.errors.internal') : message;
}

export function UpdateCheckPanel({
  installedVersion,
  windowsStore = false,
}: {
  installedVersion: string;
  windowsStore?: boolean;
}) {
  const [checking, setChecking] = useState(false);
  const [opening, setOpening] = useState(false);
  const [result, setResult] = useState<UpdateCheckResult | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);

  async function check(): Promise<void> {
    if (checking) {
      return;
    }
    setChecking(true);
    setOpenError(null);
    let outcome: UpdateCheckResult;
    try {
      outcome = await window.cubidock.update.check();
    } catch {
      outcome = { ok: false, error: { code: 'internal' } };
    }
    setResult(outcome);
    setChecking(false);
  }

  async function openRelease(tag: string): Promise<void> {
    if (opening) {
      return;
    }
    setOpening(true);
    setOpenError(null);
    let outcome;
    try {
      outcome = await window.cubidock.update.openRelease(tag);
    } catch {
      outcome = null;
    }
    setOpening(false);
    if (outcome === null || !outcome.ok) {
      setOpenError(t('update.openError'));
    }
  }

  if (getUpdatePanelMode(windowsStore) === 'store') {
    return (
      <section className="settings-section" aria-labelledby="update-panel-title" data-testid="update-panel">
        <h2 id="update-panel-title">{t('update.title')}</h2>
        <p className="help-text" data-testid="update-installed">
          {t('update.installed', { version: installedVersion })}
        </p>
        <p className="page-text" role="status" data-testid="update-store-managed">
          {t('update.storeManaged')}
        </p>
      </section>
    );
  }

  return (
    <section className="settings-section" aria-labelledby="update-panel-title" data-testid="update-panel">
      <h2 id="update-panel-title">{t('update.title')}</h2>
      <p className="page-text">{t('update.description')}</p>
      <p className="help-text" data-testid="update-installed">
        {t('update.installed', { version: installedVersion })}
      </p>
      <div className="detail-actions">
        <button
          type="button"
          data-testid="update-check"
          disabled={checking}
          onClick={() => void check()}
        >
          {checking ? t('update.checking') : t('update.check')}
        </button>
      </div>
      {result !== null && result.ok && result.status === 'update_available' && (
        <div role="status" data-testid="update-result">
          <p className="page-text">
            {t('update.available', {
              version: result.release.version,
              installed: result.installedVersion,
            })}
          </p>
          <div className="detail-actions">
            <button
              type="button"
              data-testid="update-open-release"
              disabled={opening}
              onClick={() => void openRelease(result.release.tag)}
            >
              {opening ? t('update.opening') : t('update.openRelease')}
            </button>
          </div>
        </div>
      )}
      {result !== null && result.ok && result.status === 'up_to_date' && (
        <p className="page-text" role="status" data-testid="update-result">
          {t('update.upToDate', { version: result.release.version })}
        </p>
      )}
      {result !== null && result.ok && result.status === 'no_releases' && (
        <p className="page-text" role="status" data-testid="update-result">
          {t('update.noReleases')}
        </p>
      )}
      {result !== null && !result.ok && (
        <p className="field-error" role="alert" data-testid="update-result">
          {updateErrorMessage(result.error.code)}
        </p>
      )}
      {openError !== null && (
        <p className="field-error" role="alert">
          {openError}
        </p>
      )}
      <p className="help-text">{t('update.prereleaseNote')}</p>
    </section>
  );
}
