import { useState } from 'react';
import type { ServerDeleteMode } from '../../../shared/server-delete';
import { t } from '../i18n';

function deleteErrorMessage(code: string): string {
  const key = `serverDetail.deleteDialog.errors.${code}`;
  const message = t(key);
  return message === key ? t('serverDetail.deleteDialog.errors.generic') : message;
}

export function DeleteServerDialog({
  server,
  onClose,
  onDeleted,
}: {
  server: { id: string; name: string; directory: string };
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [mode, setMode] = useState<ServerDeleteMode | null>(null);
  const [typedName, setTypedName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [directoryMissing, setDirectoryMissing] = useState(false);

  const canConfirm =
    !submitting &&
    mode !== null &&
    (mode === 'remove_only' || typedName === server.name);

  async function confirm(): Promise<void> {
    if (!canConfirm || mode === null) {
      return;
    }
    setSubmitting(true);
    setError(null);
    let result;
    try {
      result = await window.cubidock.servers.delete({
        serverId: server.id,
        mode,
        confirmed: true,
        ...(mode === 'delete_files' ? { confirmName: typedName } : {}),
      });
    } catch {
      result = null;
    }
    setSubmitting(false);
    if (result === null || !result.ok) {
      setError(deleteErrorMessage(result === null ? 'generic' : result.error.code));
      return;
    }
    if (result.directoryMissing) {
      setDirectoryMissing(true);
      return;
    }
    onDeleted();
  }

  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-server-title"
      >
        <h2 id="delete-server-title">{t('serverDetail.deleteDialog.title', { name: server.name })}</h2>
        {directoryMissing ? (
          <>
            <p className="notice" role="status" data-testid="delete-missing-notice">
              {t('serverDetail.deleteDialog.directoryMissingNotice', {
                name: server.name,
                path: server.directory,
              })}
            </p>
            <div className="detail-actions">
              <button type="button" autoFocus onClick={onDeleted}>
                {t('serverDetail.deleteDialog.backToServers')}
              </button>
            </div>
          </>
        ) : (
          <>
            <p>{t('serverDetail.deleteDialog.intro')}</p>
            <fieldset className="delete-mode-fieldset">
              <legend>{t('serverDetail.deleteDialog.modeLegend')}</legend>
              <div className="choice-list">
                <label className="choice-option">
                  <input
                    type="radio"
                    name="delete-mode"
                    value="remove_only"
                    checked={mode === 'remove_only'}
                    disabled={submitting}
                    onChange={() => {
                      setMode('remove_only');
                      setError(null);
                    }}
                  />
                  <span>
                    <strong>{t('serverDetail.deleteDialog.removeOnly')}</strong>
                    <span className="help-text">
                      {t('serverDetail.deleteDialog.removeOnlyHelp')}
                    </span>
                  </span>
                </label>
                <label className="choice-option">
                  <input
                    type="radio"
                    name="delete-mode"
                    value="delete_files"
                    checked={mode === 'delete_files'}
                    disabled={submitting}
                    onChange={() => {
                      setMode('delete_files');
                      setError(null);
                    }}
                  />
                  <span>
                    <strong>{t('serverDetail.deleteDialog.deleteFiles')}</strong>
                    <span className="help-text">
                      {t('serverDetail.deleteDialog.deleteFilesHelp')}
                    </span>
                    <span className="help-text delete-path">
                      {t('serverDetail.deleteDialog.directory', { path: server.directory })}
                    </span>
                  </span>
                </label>
              </div>
            </fieldset>
            {mode === 'delete_files' && (
              <div className="field">
                <label htmlFor="delete-confirm-name">
                  {t('serverDetail.deleteDialog.typeNameLabel')}
                </label>
                <input
                  id="delete-confirm-name"
                  type="text"
                  value={typedName}
                  disabled={submitting}
                  autoComplete="off"
                  onChange={(event) => setTypedName(event.target.value)}
                />
                <p className="help-text">
                  {t('serverDetail.deleteDialog.typeNameHelp', { name: server.name })}
                </p>
              </div>
            )}
            {error !== null && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <div className="detail-actions">
              <button type="button" autoFocus disabled={submitting} onClick={onClose}>
                {t('serverDetail.deleteDialog.cancel')}
              </button>
              <button
                type="button"
                className="danger-button"
                data-testid="delete-confirm"
                disabled={!canConfirm}
                onClick={() => void confirm()}
              >
                {submitting
                  ? t('serverDetail.deleteDialog.working')
                  : mode === 'delete_files'
                    ? t('serverDetail.deleteDialog.confirmDelete')
                    : t('serverDetail.deleteDialog.confirmRemove')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
