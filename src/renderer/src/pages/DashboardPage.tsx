import { t } from '../i18n';
import { stoppedSnapshot, useServers } from '../useServers';

export function DashboardPage() {
  const { state, reload } = useServers();

  if (state.status === 'loading') {
    return (
      <>
        <h1 className="page-title">{t('dashboard.title')}</h1>
        <p className="page-text" role="status">
          {t('dashboard.loading')}
        </p>
      </>
    );
  }

  if (state.status === 'error') {
    return (
      <>
        <h1 className="page-title">{t('dashboard.title')}</h1>
        <div className="notice" role="alert">
          <p>{t('dashboard.loadError')}</p>
          <button type="button" onClick={() => void reload()}>
            {t('dashboard.retry')}
          </button>
        </div>
      </>
    );
  }

  const total = state.servers.length;
  let running = 0;
  for (const server of state.servers) {
    const snapshot = state.statuses[server.id] ?? stoppedSnapshot(server.id);
    if (snapshot.status === 'running') {
      running += 1;
    }
  }
  const stopped = total - running;

  return (
    <>
      <h1 className="page-title">{t('dashboard.title')}</h1>
      <div className="stat-grid">
        <div className="stat-card">
          <span className="stat-label">{t('dashboard.total')}</span>
          <span className="stat-value" data-testid="dashboard-total">
            {total}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-label">{t('dashboard.running')}</span>
          <span className="stat-value" data-testid="dashboard-running">
            {running}
          </span>
        </div>
        <div className="stat-card">
          <span className="stat-label">{t('dashboard.stopped')}</span>
          <span className="stat-value" data-testid="dashboard-stopped">
            {stopped}
          </span>
        </div>
      </div>
      {total === 0 ? (
        <p className="page-text">{t('dashboard.empty')}</p>
      ) : null}
      <div className="link-row">
        <a className="button-link" href="#/create-server">
          {t('dashboard.createServer')}
        </a>
        <a className="button-link" href="#/servers">
          {t('dashboard.viewServers')}
        </a>
      </div>
    </>
  );
}
