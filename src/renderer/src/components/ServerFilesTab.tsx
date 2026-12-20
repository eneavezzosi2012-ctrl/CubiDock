import { useCallback, useEffect, useState } from 'react';
import type { FileEntry } from '../../../shared/file-manager';
import { t } from '../i18n';

function joinPath(current: string, name: string): string {
  return current === '' ? name : `${current}/${name}`;
}

function formatSize(size: number | null): string {
  if (size === null) {
    return '';
  }
  if (size < 1024) {
    return `${String(size)} B`;
  }
  return `${(size / 1024).toFixed(1)} KB`;
}

function fileErrorMessage(code: string): string {
  const key = `serverDetail.files.errors.${code}`;
  const message = t(key);
  return message === key ? t('serverDetail.files.errors.generic') : message;
}

interface OpenFile {
  path: string;
  content: string;
  savedContent: string;
}

interface DeleteTarget {
  path: string;
  name: string;
  kind: FileEntry['kind'];
}

export function ServerFilesTab({ serverId }: { serverId: string }) {
  const [currentPath, setCurrentPath] = useState('');
  const [entries, setEntries] = useState<FileEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadErrorCode, setLoadErrorCode] = useState('generic');
  const [openFile, setOpenFile] = useState<OpenFile | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadDirectory = useCallback(
    async (relativePath: string) => {
      setLoadStatus('loading');
      let result;
      try {
        result = await window.cubidock.files.list(serverId, relativePath);
      } catch {
        result = null;
      }
      if (result === null || !result.ok) {
        setLoadErrorCode(result === null ? 'generic' : result.error.code);
        setLoadStatus('error');
        return;
      }
      setCurrentPath(result.path);
      setEntries(result.entries);
      setTruncated(result.truncated);
      setLoadStatus('ready');
    },
    [serverId],
  );

  useEffect(() => {
    void loadDirectory('');
  }, [loadDirectory]);

  async function openFileForEdit(entry: FileEntry): Promise<void> {
    setFileError(null);
    setSaveNotice(null);
    const targetPath = joinPath(currentPath, entry.name);
    let result;
    try {
      result = await window.cubidock.files.read(serverId, targetPath);
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setOpenFile(null);
      setFileError(fileErrorMessage(result === null ? 'generic' : result.error.code));
      return;
    }
    setOpenFile({ path: result.path, content: result.content, savedContent: result.content });
  }

  async function saveOpenFile(): Promise<void> {
    if (openFile === null || saving) {
      return;
    }
    setSaving(true);
    setFileError(null);
    setSaveNotice(null);
    let result;
    try {
      result = await window.cubidock.files.save(serverId, openFile.path, openFile.content);
    } catch {
      result = null;
    }
    setSaving(false);
    if (result === null || !result.ok) {
      setFileError(fileErrorMessage(result === null ? 'generic' : result.error.code));
      return;
    }
    setOpenFile({ ...openFile, savedContent: openFile.content });
    setSaveNotice(t('serverDetail.files.saved'));
    await loadDirectory(currentPath);
  }

  async function confirmDelete(): Promise<void> {
    if (deleteTarget === null || deleting) {
      return;
    }
    setDeleting(true);
    setDeleteError(null);
    let result;
    try {
      result = await window.cubidock.files.delete(serverId, deleteTarget.path, true);
    } catch {
      result = null;
    }
    setDeleting(false);
    if (result === null || !result.ok) {
      setDeleteError(fileErrorMessage(result === null ? 'generic' : result.error.code));
      return;
    }
    setDeleteTarget(null);
    await loadDirectory(currentPath);
  }

  const segments = currentPath === '' ? [] : currentPath.split('/');

  return (
    <section className="files-panel" aria-label={t('serverDetail.files.title')}>
      <div className="files-toolbar">
        <h2>{t('serverDetail.files.title')}</h2>
        {openFile === null && (
          <button
            type="button"
            onClick={() => {
              setOpenFile(null);
              setFileError(null);
              setSaveNotice(null);
              void loadDirectory(currentPath);
            }}
          >
            {t('serverDetail.files.refresh')}
          </button>
        )}
      </div>

      {openFile !== null ? (
        <div className="file-editor">
          <h3>{t('serverDetail.files.editing', { path: openFile.path })}</h3>
          <textarea
            className="file-editor-textarea"
            aria-label={t('serverDetail.files.editorLabel')}
            value={openFile.content}
            onChange={(event) =>
              setOpenFile({ ...openFile, content: event.target.value })
            }
            spellCheck={false}
          />
          {fileError !== null && (
            <p className="field-error" role="alert">
              {fileError}
            </p>
          )}
          {saveNotice !== null && (
            <p className="saved-status" role="status">
              {saveNotice}
            </p>
          )}
          <div className="detail-actions">
            <button
              type="button"
              disabled={saving || openFile.content === openFile.savedContent}
              onClick={() => void saveOpenFile()}
            >
              {saving ? t('serverDetail.files.saving') : t('serverDetail.files.save')}
            </button>
            <button
              type="button"
              onClick={() => {
                setOpenFile(null);
                setFileError(null);
                setSaveNotice(null);
              }}
            >
              {t('serverDetail.files.close')}
            </button>
          </div>
        </div>
      ) : (
        <>
          <nav className="file-breadcrumbs" aria-label={t('serverDetail.files.breadcrumbLabel')}>
            <button
              type="button"
              className="breadcrumb-button"
              onClick={() => void loadDirectory('')}
              disabled={currentPath === ''}
            >
              {t('serverDetail.files.root')}
            </button>
            {segments.map((segment, index) => {
              const targetPath = segments.slice(0, index + 1).join('/');
              const isLast = index === segments.length - 1;
              return (
                <span key={targetPath} className="breadcrumb-segment">
                  <span aria-hidden="true">/</span>{' '}
                  <button
                    type="button"
                    className="breadcrumb-button"
                    onClick={() => void loadDirectory(targetPath)}
                    disabled={isLast}
                  >
                    {segment}
                  </button>
                </span>
              );
            })}
          </nav>

          {fileError !== null && (
            <p className="field-error" role="alert">
              {fileError}
            </p>
          )}

          {loadStatus === 'loading' && (
            <p className="page-text" role="status">
              {t('serverDetail.files.loading')}
            </p>
          )}
          {loadStatus === 'error' && (
            <div className="notice" role="alert">
              <p>{fileErrorMessage(loadErrorCode)}</p>
              <button type="button" onClick={() => void loadDirectory(currentPath)}>
                {t('serverDetail.files.retry')}
              </button>
            </div>
          )}
          {loadStatus === 'ready' && (
            <>
              {truncated && <p className="notice">{t('serverDetail.files.truncated')}</p>}
              {entries.length === 0 ? (
                <p className="page-text">{t('serverDetail.files.empty')}</p>
              ) : (
                <ul className="file-list" aria-label={t('serverDetail.files.listLabel')}>
                  {entries.map((entry) => {
                    const entryPath = joinPath(currentPath, entry.name);
                    const sizeText = formatSize(entry.size);
                    const typeLabel = t(`serverDetail.files.types.${entry.kind}`);
                    const canDelete =
                      entry.kind !== 'symlink' &&
                      entry.kind !== 'other' &&
                      !entry.protected;
                    return (
                      <li
                        key={entry.name}
                        className="file-row"
                        data-testid={`file-entry-${entry.name}`}
                      >
                        <div className="file-row-main">
                          <div>
                            {entry.kind === 'directory' ? (
                              <button
                                type="button"
                                className="file-name-button"
                                onClick={() => void loadDirectory(entryPath)}
                              >
                                {entry.name}
                              </button>
                            ) : (
                              <span className="file-name">{entry.name}</span>
                            )}
                            <span className="file-meta">
                              {' '}
                              · {typeLabel}
                              {sizeText !== '' ? ` · ${sizeText}` : ''}
                              {entry.protected ? ` · ${t('serverDetail.files.protected')}` : ''}
                            </span>
                          </div>
                          {entry.protected && (
                            <p className="help-text">
                              {entry.name === 'server.properties'
                                ? t('serverDetail.files.protectedConfigHint')
                                : entry.name.toLowerCase() === 'backups'
                                  ? t('serverDetail.files.protectedBackupsHint')
                                  : t('serverDetail.files.protectedFileHint')}
                            </p>
                          )}
                          {entry.kind === 'symlink' && (
                            <p className="help-text">{t('serverDetail.files.symlinkHint')}</p>
                          )}
                        </div>
                        <div className="file-row-actions">
                          {entry.kind === 'file' && entry.editable && (
                            <button
                              type="button"
                              onClick={() => void openFileForEdit(entry)}
                            >
                              {t('serverDetail.files.open')}
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteError(null);
                                setDeleteTarget({
                                  path: entryPath,
                                  name: entry.name,
                                  kind: entry.kind,
                                });
                              }}
                            >
                              {t('serverDetail.files.delete')}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </>
      )}

      {deleteTarget !== null && (
        <div className="modal-backdrop">
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-entry-title"
          >
            <h2 id="delete-entry-title">
              {t('serverDetail.files.deleteTitle', { name: deleteTarget.name })}
            </h2>
            <p>
              {deleteTarget.kind === 'directory'
                ? t('serverDetail.files.deleteFolderText')
                : t('serverDetail.files.deleteFileText')}
            </p>
            {deleteError !== null && (
              <p className="field-error" role="alert">
                {deleteError}
              </p>
            )}
            <div className="detail-actions">
              <button
                type="button"
                autoFocus
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError(null);
                }}
              >
                {t('serverDetail.files.cancel')}
              </button>
              <button
                type="button"
                className="danger-button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
              >
                {deleting
                  ? t('serverDetail.files.deleting')
                  : t('serverDetail.files.confirmDelete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
