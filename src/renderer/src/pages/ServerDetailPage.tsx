import { useState } from 'react';
import type { ServerRuntimeSnapshot } from '../../../shared/server-runtime';
import { DeleteServerDialog } from '../components/DeleteServerDialog';
import { ServerBackupsPanel } from '../components/ServerBackupsPanel';
import { ServerConfigTab } from '../components/ServerConfigTab';
import { ServerConsole } from '../components/ServerConsole';
import { ServerFilesTab } from '../components/ServerFilesTab';
import { ServerMetaDetails } from '../components/ServerMetaDetails';
import { ServerMetricTiles } from '../components/ServerMetricTiles';
import { formatBytes, formatDuration, formatPlayers } from '../format';
import { t } from '../i18n';
import { useMonitoring } from '../useMonitoring';
import { stoppedSnapshot, useServers } from '../useServers';

type DetailTab = 'console' | 'files' | 'configuration' | 'backups';
type LifecycleAction = 'start' | 'stop' | 'restart';

const TABS: readonly DetailTab[] = ['console', 'files', 'configuration', 'backups'];

function openDirectoryErrorText(code: string): string {
  const key = `serverDetail.openErrors.${code}`;
  const message = t(key);
  return message === key ? t('serverDetail.openErrors.generic') : message;
}

function actionErrorMessage(code: string): string {
  const key = `servers.errors.${code}`;
  const message = t(key);
  return message === key ? t('servers.errors.generic') : message;
}

export function ServerDetailPage({ serverId }: { serverId: string }) {
  const { state, reload, applySnapshot } = useServers();
  const monitoring = useMonitoring();
  const [tab, setTab] = useState<DetailTab>('console');
  const [openError, setOpenError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  async function runAction(id: string, action: LifecycleAction): Promise<void> {
    setPending(true);
    setActionError(null);
    let result;
    try {
      result = await window.cubidock.servers[action](id);
    } catch {
      result = { ok: false as const, error: { code: 'generic' as const } };
    }
    setPending(false);
    if (result.ok) {
      applySnapshot(result.snapshot);
    } else {
      setActionError(actionErrorMessage(result.error.code));
    }
  }

  async function openServerDirectory(id: string): Promise<void> {
    setOpenError(null);
    let result;
    try {
      result = await window.cubidock.servers.openDirectory(id);
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setOpenError(openDirectoryErrorText(result === null ? 'generic' : result.error.code));
    }
  }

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
  const serverMetrics = monitoring?.servers.find((item) => item.serverId === server.id);
  const isRunning = snapshot.status === 'running';
  const memoryValue = isRunning ? (serverMetrics?.processMemoryBytes ?? null) : null;
  const uptimeValue = isRunning ? (serverMetrics?.uptimeSeconds ?? null) : null;
  const playersOnline = isRunning ? (serverMetrics?.playersOnline ?? null) : null;
  const playersMax = isRunning ? (serverMetrics?.playersMax ?? null) : null;
  const memoryText = formatBytes(memoryValue);
  const uptimeText = formatDuration(uptimeValue);
  const playersText = formatPlayers(playersOnline, playersMax);
  const canDelete = snapshot.status === 'stopped' || snapshot.status === 'crashed';
  const canStart = !pending && (snapshot.status === 'stopped' || snapshot.status === 'crashed');
  const canStop = !pending && (snapshot.status === 'running' || snapshot.status === 'starting');
  const canRestart = !pending && snapshot.status === 'running';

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
      <div className="server-meta server-meta-detail">
        <ServerMetaDetails
          edition={server.edition}
          versionId={server.versionId}
          port={server.port}
          directory={server.directory}
          variant="detail"
        />
        <ServerMetricTiles
          memoryText={memoryText}
          uptimeText={uptimeText}
          playersText={playersText}
          memoryUnavailable={memoryValue === null}
          uptimeUnavailable={uptimeValue === null}
          playersUnavailable={playersOnline === null || playersMax === null}
          testIds={{
            memory: 'server-detail-memory',
            uptime: 'server-detail-uptime',
            players: 'server-detail-players',
          }}
          containerTestId="server-monitoring"
        />
      </div>
      {snapshot.status === 'crashed' && snapshot.lastError !== null && (
        <p className="field-error" role="alert">
          {snapshot.lastError}
        </p>
      )}
      {actionError !== null && (
        <p className="field-error" role="alert">
          {actionError}
        </p>
      )}
      <div className="detail-actions">
        <button
          type="button"
          disabled={!canStart}
          onClick={() => void runAction(server.id, 'start')}
        >
          {t('servers.actions.start')}
        </button>
        <button
          type="button"
          disabled={!canStop}
          onClick={() => void runAction(server.id, 'stop')}
        >
          {t('servers.actions.stop')}
        </button>
        <button
          type="button"
          disabled={!canRestart}
          onClick={() => void runAction(server.id, 'restart')}
        >
          {t('servers.actions.restart')}
        </button>
        <button type="button" onClick={() => void openServerDirectory(server.id)}>
          {t('serverDetail.openDirectory')}
        </button>
        <button
          type="button"
          className="danger-button"
          disabled={!canDelete}
          onClick={() => setDeleteOpen(true)}
        >
          {t('serverDetail.delete')}
        </button>
      </div>
      {openError !== null && (
        <p className="field-error" role="alert">
          {openError}
        </p>
      )}
      {!canDelete && (
        <p className="help-text">{t('serverDetail.deleteDisabledHint')}</p>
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
          <ServerConfigTab serverId={server.id} status={snapshot.status} edition={server.edition} />
        )}
        {tab === 'backups' && (
          <ServerBackupsPanel serverId={server.id} status={snapshot.status} />
        )}
      </div>
      {deleteOpen && (
        <DeleteServerDialog
          server={{ id: server.id, name: server.name, directory: server.directory }}
          onClose={() => setDeleteOpen(false)}
          onDeleted={() => {
            setDeleteOpen(false);
            window.location.hash = '#/servers';
          }}
        />
      )}
    </>
  );
}
