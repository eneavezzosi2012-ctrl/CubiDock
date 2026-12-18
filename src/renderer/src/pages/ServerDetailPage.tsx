import { useState } from 'react';
import type { ServerRuntimeSnapshot } from '../../../shared/server-runtime';
import { ServerConfigTab } from '../components/ServerConfigTab';
import { ServerConsole } from '../components/ServerConsole';
import { ServerFilesTab } from '../components/ServerFilesTab';
import { t } from '../i18n';
import { stoppedSnapshot, useServers } from '../useServers';

type DetailTab = 'console' | 'files' | 'configuration';

const TABS: readonly DetailTab[] = ['console', 'files', 'configuration'];

export function ServerDetailPage({ serverId }: { serverId: string }) {
  const { state, reload } = useServers();
  const [tab, setTab] = useState<DetailTab>('console');

  if (state.status === 'loading') {
    return (
      <>
        <a className="button-link" href="#/servers">
          {t('serverDetail.back')}
        </a>
        <p className="page-text" role="status">
          {t('serverDetail.loading')}
        </p>
      </>
    );
  }

  if (state.status === 'error') {
    return (
      <>
        <a className="button-link" href="#/servers">
          {t('serverDetail.back')}
        </a>
        <div className="notice" role="alert">
          <p>{t('serverDetail.loadError')}</p>
          <button type="button" onClick={() => void reload()}>
            {t('serverDetail.retry')}
          </button>
        </div>
      </>
    );
  }

  const server = state.servers.find((item) => item.id === serverId);
  if (server === undefined) {
    return (
      <>
        <a className="button-link" href="#/servers">
          {t('serverDetail.back')}
        </a>
        <h1 className="page-title">{t('serverDetail.title')}</h1>
        <div className="notice" role="alert">
          <p>{t('serverDetail.notFound')}</p>
        </div>
      </>
    );
  }

  const snapshot: ServerRuntimeSnapshot =
    state.statuses[server.id] ?? stoppedSnapshot(server.id);

  return (
    <>
      <a className="button-link" href="#/servers">
        {t('serverDetail.back')}
      </a>
      <div className="detail-header">
        <h1 className="page-title">{server.name}</h1>
        <span
          className={`status-badge status-${snapshot.status}`}
          data-testid="server-detail-status"
        >
          {t(`servers.status.${snapshot.status}`)}
        </span>
      </div>
      <p className="help-text detail-summary">
        {t('servers.editionJava')} · {t('servers.version', { version: server.versionId })} ·{' '}
        {t('servers.localAddress', { port: server.port })}
      </p>
      <p className="help-text detail-summary">{t('servers.directory', { path: server.directory })}</p>
      {snapshot.status === 'crashed' && snapshot.lastError !== null && (
        <p className="field-error" role="alert">
          {snapshot.lastError}
        </p>
      )}
      <div className="tabs" role="tablist" aria-label={t('serverDetail.tabsLabel')}>
        {TABS.map((tabId) => (
          <button
            key={tabId}
            type="button"
            role="tab"
            id={`server-tab-${tabId}`}
            aria-selected={tab === tabId}
            aria-controls={`server-panel-${tabId}`}
            className="tab"
            onClick={() => setTab(tabId)}
          >
            {t(`serverDetail.tabs.${tabId}`)}
          </button>
        ))}
      </div>
      <div
        className="tab-panel"
        role="tabpanel"
        id={`server-panel-${tab}`}
        aria-labelledby={`server-tab-${tab}`}
      >
        {tab === 'console' && <ServerConsole serverId={server.id} status={snapshot.status} />}
        {tab === 'files' && <ServerFilesTab serverId={server.id} />}
        {tab === 'configuration' && (
          <ServerConfigTab serverId={server.id} status={snapshot.status} />
        )}
      </div>
    </>
  );
}
