import { useState } from 'react';
import type { ServerRuntimeSnapshot } from '../../../shared/server-runtime';
import { ServerMetaDetails } from '../components/ServerMetaDetails';
import { ServerMetricTiles } from '../components/ServerMetricTiles';
import { formatBytes, formatDuration, formatPlayers } from '../format';
import { t } from '../i18n';
import { useMonitoring } from '../useMonitoring';
import { stoppedSnapshot, useServers } from '../useServers';

type LifecycleAction = 'start' | 'stop' | 'restart';

function actionErrorMessage(code: string): string {
  const key = `servers.errors.${code}`;
  const message = t(key);
  return message === key ? t('servers.errors.generic') : message;
}

export function ServersPage() {
  const { state, reload, applySnapshot } = useServers();
  const monitoring = useMonitoring();
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [actionErrors, setActionErrors] = useState<Record<string, string>>({});

  async function runAction(serverId: string, action: LifecycleAction): Promise<void> {
    setPending((previous) => ({ ...previous, [serverId]: true }));
    setActionErrors((previous) => {
      const next = { ...previous };
      delete next[serverId];
      return next;
    });
    let result;
    try {
      result = await window.cubidock.servers[action](serverId);
    } catch {
      result = { ok: false as const, error: { code: 'generic' as const } };
    }
    setPending((previous) => ({ ...previous, [serverId]: false }));
    if (result.ok) {
      applySnapshot(result.snapshot);
    } else {
      setActionErrors((previous) => ({
        ...previous,
        [serverId]: actionErrorMessage(result.error.code),
      }));
    }
  }

  return (
    <>
      <h1 className="page-title">{t('servers.title')}</h1>
      {state.status === 'loading' && (
        <p className="page-text" role="status">
          {t('servers.loading')}
        </p>
      )}
      {state.status === 'error' && (
        <div className="notice" role="alert">
          <p>{t('servers.loadError')}</p>
          <button type="button" onClick={() => void reload()}>
            {t('servers.retry')}
          </button>
        </div>
      )}
      {state.status === 'ready' && (
        <>
          {state.recovery !== null && (
            <section className="notice" role="status" aria-labelledby="servers-recovery-title">
              <h2 id="servers-recovery-title">{t('servers.recovery.title')}</h2>
              <p>
                {state.recovery.backupPath !== null
                  ? t('servers.recovery.message', { path: state.recovery.backupPath })
                  : t('servers.recovery.unpreserved')}
              </p>
            </section>
          )}
          {state.servers.length === 0 ? (
            <>
              <p className="page-text">{t('servers.empty')}</p>
              <a className="button-link" href="#/create-server">
                {t('servers.createFirst')}
              </a>
            </>
          ) : (
            <div className="server-list">
              {state.servers.map((server) => {
                const snapshot: ServerRuntimeSnapshot =
                  state.statuses[server.id] ?? stoppedSnapshot(server.id);
                const isPending = pending[server.id] === true;
                const canStart =
                  !isPending && (snapshot.status === 'stopped' || snapshot.status === 'crashed');
                const canStop =
                  !isPending && (snapshot.status === 'running' || snapshot.status === 'starting');
                const canRestart = !isPending && snapshot.status === 'running';
                const metrics = monitoring?.servers.find((item) => item.serverId === server.id);
                const isRunning = snapshot.status === 'running';
                const memoryValue = isRunning ? (metrics?.processMemoryBytes ?? null) : null;
                const uptimeValue = isRunning ? (metrics?.uptimeSeconds ?? null) : null;
                const playersOnline = isRunning ? (metrics?.playersOnline ?? null) : null;
                const playersMax = isRunning ? (metrics?.playersMax ?? null) : null;
                const memoryText = formatBytes(memoryValue);
                const uptimeText = formatDuration(uptimeValue);
                const playersText = formatPlayers(playersOnline, playersMax);
                return (
                  <article className="server-card" key={server.id} aria-labelledby={`server-${server.id}`}>
                    <div className="server-card-header">
                      <h2 id={`server-${server.id}`}>{server.name}</h2>
                      <span
                        className={`status-badge status-${snapshot.status}`}
                        data-testid={`server-status-${server.id}`}
                      >
                        {t(`servers.status.${snapshot.status}`)}
                      </span>
                    </div>
                    <div className="server-meta">
                      <ServerMetaDetails
                        edition={server.edition}
                        versionId={server.versionId}
                        port={server.port}
                        directory={server.directory}
                        variant="card"
                      />
                      <ServerMetricTiles
                        memoryText={memoryText}
                        uptimeText={uptimeText}
                        playersText={playersText}
                        memoryUnavailable={memoryValue === null}
                        uptimeUnavailable={uptimeValue === null}
                        playersUnavailable={playersOnline === null || playersMax === null}
                        testIds={{
                          memory: `server-memory-${server.id}`,
                          uptime: `server-uptime-${server.id}`,
                          players: `server-players-${server.id}`,
                        }}
                      />
                    </div>
                    {snapshot.status === 'crashed' && snapshot.lastError !== null && (
                      <p className="field-error" role="alert">
                        {snapshot.lastError}
                      </p>
                    )}
                    {actionErrors[server.id] !== undefined && (
                      <p className="field-error" role="alert">
                        {actionErrors[server.id]}
                      </p>
                    )}
                    <div className="server-actions">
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
                      <a className="button-link" href={`#/servers/${server.id}`}>
                        {t('serverDetail.open')}
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}
    </>
  );
}
