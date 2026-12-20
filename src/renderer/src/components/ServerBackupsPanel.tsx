import { useCallback, useEffect, useState } from 'react';
import type { BackupListItem } from '../../../shared/backups';
import type { ServerStatus } from '../../../shared/server-runtime';
import { formatBytes, formatLocalDateTime } from '../format';
import { t } from '../i18n';

function backupErrorMessage(code: string): string {
  const key = `backups.errors.${code}`;
  const message = t(key);
  return message === key ? t('backups.errors.generic') : message;
}

export function ServerBackupsPanel({
  serverId,
  status,
}: {
  serverId: string;
  status: ServerStatus;
}) {
  const [backups, setBackups] = useState<BackupListItem[] | null>(null);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<BackupListItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackupListItem | null>(null);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadBackups = useCallback(async () => {
    setLoadStatus('loading');
    setLoadError(null);
    let result;
    try {
      result = await window.cubidock.backups.list(serverId);
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setLoadError(backupErrorMessage(result === null ? 'generic' : result.error.code));
      setLoadStatus('error');
      return;
    }
    setBackups(result.backups);
    setLoadStatus('ready');
  }, [serverId]);

  useEffect(() => {
    setBackups(null);
    setActionError(null);
    setNotice(null);
    setRestoreTarget(null);
    setDeleteTarget(null);
    void loadBackups();
  }, [loadBackups]);

  const canModify = status === 'stopped' || status === 'crashed';

  async function createBackup(): Promise<void> {
    if (creating || !canModify) {
      return;
    }
    setCreating(true);
    setActionError(null);
    setNotice(null);
    let result;
    try {
      result = await window.cubidock.backups.create(serverId);
    } catch {
      result = null;
    }
    setCreating(false);
    if (result === null || !result.ok) {
      setActionError(backupErrorMessage(result === null ? 'generic' : result.error.code));
      return;
    }
    setNotice(t('backups.created', { fileName: result.backup.fileName }));
    await loadBackups();
  }

  async function confirmRestore(): Promise<void> {
    if (restoreTarget === null || busy) {
      return;
    }
    setBusy(true);
    setDialogError(null);
    setActionError(null);
    setNotice(null);
    let result;
    try {
      result = await window.cubidock.backups.restore({
        serverId,
        fileName: restoreTarget.fileName,
        confirmed: true,
      });
    } catch {
      result = null;
    }
    setBusy(false);
    if (result === null || !result.ok) {
      setDialogError(backupErrorMessage(result === null ? 'generic' : result.error.code));
      void loadBackups();
      return;
    }
    setRestoreTarget(null);
    setNotice(t('backups.restored', { fileName: result.safetyBackup.fileName }));
    await loadBackups();
  }

  async function confirmDelete(): Promise<void> {
    if (deleteTarget === null || busy) {
      return;
    }
    setBusy(true);
    setDialogError(null);
    setActionError(null);
    setNotice(null);
    let result;
    try {
      result = await window.cubidock.backups.delete({
        serverId,
        fileName: deleteTarget.fileName,
        confirmed: true,
      });
    } catch {
      result = null;
    }
    setBusy(false);
    if (result === null || !result.ok) {
      setDialogError(backupErrorMessage(result === null ? 'generic' : result.error.code));
      return;
    }
    const deletedName = deleteTarget.fileName;
    setDeleteTarget(null);
    setNotice(t('backups.deleted', { fileName: deletedName }));
    await loadBackups();
  }

  return (
    <section className="backups-panel" data-testid="backups-panel" aria-label={t('backups.panelTitle')}>
      <div className="files-toolbar">
        <h2>{t('backups.panelTitle')}</h2>
        <div className="detail-actions">
          <button
            type="button"
            data-testid="backup-create"
            disabled={!canModify || creating || loadStatus !== 'ready'}
            onClick={() => void createBackup()}
          >
            {creating ? t('backups.creating') : t('backups.create')}
          </button>
        </div>
      </div>
      {!canModify && <p className="help-text">{t('backups.runningHint')}</p>}
      {actionError !== null && (
        <p className="field-error" role="alert">
          {actionError}
        </p>
      )}
      {notice !== null && (
        <p className="saved-status" role="status" data-testid="backup-notice">
          {notice}
        </p>
      )}
      {loadStatus === 'loading' && (
        <p className="page-text" role="status">
          {t('backups.loading')}
        </p>
      )}
      {loadStatus === 'error' && (
        <div className="notice" role="alert">
          <p>{loadError ?? t('backups.loadError')}</p>
          <button type="button" onClick={() => void loadBackups()}>
            {t('backups.retry')}
          </button>
        </div>
      )}
      {loadStatus === 'ready' && backups !== null && (
        <>
          {backups.length === 0 ? (
            <p className="page-text">{t('backups.empty')}</p>
          ) : (
            <ul className="backup-list" data-testid="backup-list" aria-label={t('backups.panelTitle')}>
              {backups.map((backup) => (
                <li
                  key={backup.fileName}
                  className="backup-row"
                  data-testid={`backup-item-${backup.fileName}`}
                >
                  <div className="backup-info">
                    <span className="backup-name">{backup.fileName}</span>
                    <span className="help-text">
                      {t('backups.createdAt', { date: formatLocalDateTime(backup.createdAt) })} ·{' '}
                      {t('backups.size', { size: formatBytes(backup.sizeBytes) })}
                    </span>
                    {!backup.readable && (
                      <span className="field-error" role="alert">
                        {t('backups.damaged')}
                      </span>
                    )}
                  </div>
                  <div className="backup-actions">
                    <button
                      type="button"
                      data-testid={`backup-restore-${backup.fileName}`}
                      disabled={!canModify || busy || !backup.readable}
                      onClick={() => {
                        setDialogError(null);
                        setRestoreTarget(backup);
                      }}
                    >
                      {t('backups.restore')}
                    </button>
                    <button
                      type="button"
                      className="danger-button"
                      data-testid={`backup-delete-${backup.fileName}`}
                      disabled={busy}
                      onClick={() => {
                        setDialogError(null);
                        setDeleteTarget(backup);
                      }}
                    >
                      {t('backups.delete')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {restoreTarget !== null && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="restore-backup-title"
          >
            <h2 id="restore-backup-title">{t('backups.restoreTitle')}</h2>
            <p>{t('backups.restoreText', { fileName: restoreTarget.fileName })}</p>
            {dialogError !== null && (
              <p className="field-error" role="alert" data-testid="restore-error">
                {dialogError}
              </p>
            )}
            <div className="detail-actions">
              <button
                type="button"
                autoFocus
                disabled={busy}
                onClick={() => {
                  setRestoreTarget(null);
                  setDialogError(null);
                  void loadBackups();
                }}
              >
                {t('backups.restoreCancel')}
              </button>
              <button
                type="button"
                className="danger-button"
                data-testid="restore-confirm"
                disabled={busy}
                onClick={() => void confirmRestore()}
              >
                {busy ? t('backups.restoring') : t('backups.restoreConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget !== null && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-backup-title"
          >
            <h2 id="delete-backup-title">{t('backups.deleteTitle')}</h2>
            <p>{t('backups.deleteText', { fileName: deleteTarget.fileName })}</p>
            {dialogError !== null && (
              <p className="field-error" role="alert" data-testid="delete-error">
                {dialogError}
              </p>
            )}
            <div className="detail-actions">
              <button
                type="button"
                autoFocus
                disabled={busy}
                onClick={() => {
                  setDeleteTarget(null);
                  setDialogError(null);
                }}
              >
                {t('backups.deleteCancel')}
              </button>
              <button
                type="button"
                className="danger-button"
                data-testid="delete-backup-confirm"
                disabled={busy}
                onClick={() => void confirmDelete()}
              >
                {busy ? t('backups.deleting') : t('backups.deleteConfirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
