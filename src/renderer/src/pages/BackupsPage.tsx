import { useEffect, useState } from 'react';
import type { ServerRuntimeSnapshot } from '../../../shared/server-runtime';
import { ServerBackupsPanel } from '../components/ServerBackupsPanel';
import { t } from '../i18n';
import { stoppedSnapshot, useServers } from '../useServers';

export function BackupsPage() {
  const { state, reload } = useServers();
  const [selectedId, setSelectedId] = useState('');

  useEffect(() => {
    if (state.status !== 'ready') {
      return;
    }
    if (state.servers.length === 0) {
      setSelectedId('');
      return;
    }
    setSelectedId((current) => {
      if (state.servers.some((server) => server.id === current)) {
        return current;
      }
      return state.servers[0]?.id ?? '';
    });
  }, [state]);

  if (state.status === 'loading') {
    return (
      <>
        <h1 className="page-title">{t('backups.title')}</h1>
        <p className="page-text" role="status">
          {t('backups.loading')}
        </p>
      </>
    );
  }

  if (state.status === 'error') {
    return (
      <>
        <h1 className="page-title">{t('backups.title')}</h1>
        <div className="notice" role="alert">
          <p>{t('backups.loadError')}</p>
          <button type="button" onClick={() => void reload()}>
            {t('backups.retry')}
          </button>
        </div>
      </>
    );
  }

  const selected = state.servers.find((server) => server.id === selectedId) ?? null;
  const snapshot: ServerRuntimeSnapshot | null =
    selected !== null
      ? (state.statuses[selected.id] ?? stoppedSnapshot(selected.id))
      : null;

  return (
    <>
      <h1 className="page-title">{t('backups.title')}</h1>
      {state.servers.length === 0 ? (
        <>
          <p className="page-text">{t('backups.noServers')}</p>
          <div className="link-row">
            <a className="button-link" href="#/create-server">
              {t('backups.createServer')}
            </a>
          </div>
        </>
      ) : (
        <>
          <div className="field backups-server-field">
            <label htmlFor="backups-server-select">{t('backups.serverLabel')}</label>
            <select
              id="backups-server-select"
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {state.servers.map((server) => (
                <option key={server.id} value={server.id}>
                  {server.name}
                </option>
              ))}
            </select>
          </div>
          {selected !== null && snapshot !== null && (
            <ServerBackupsPanel serverId={selected.id} status={snapshot.status} />
          )}
        </>
      )}
    </>
  );
}
