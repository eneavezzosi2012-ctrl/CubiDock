import { APP_VERSION } from '../../../shared/app-info';
import { formatDuration, formatLocalDateTime, formatPercent, formatUsage } from '../format';
import { t } from '../i18n';
import { useActivity } from '../useActivity';
import { useMonitoring } from '../useMonitoring';
import { stoppedSnapshot, useServers } from '../useServers';

export function DashboardPage() {
  const { state, reload } = useServers();
  const monitoring = useMonitoring();
  const activity = useActivity();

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
  let stopped = 0;
  let crashed = 0;
  for (const server of state.servers) {
    const snapshot = state.statuses[server.id] ?? stoppedSnapshot(server.id);
    if (snapshot.status === 'running') {
      running += 1;
    } else if (snapshot.status === 'stopped') {
      stopped += 1;
    } else if (snapshot.status === 'crashed') {
      crashed += 1;
    }
  }
  const system = monitoring?.system ?? null;

  return (
    <>
      <h1 className="page-title">{t('dashboard.title')}</h1>
      <p className="dashboard-version" data-testid="dashboard-version">
        {t('pages.about.version', { version: APP_VERSION })}
      </p>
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
        {crashed > 0 && (
          <div className="stat-card">
            <span className="stat-label">{t('dashboard.crashed')}</span>
            <span className="stat-value" data-testid="dashboard-crashed">
              {crashed}
            </span>
          </div>
        )}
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

      <section className="dashboard-section" aria-labelledby="dashboard-monitoring-heading">
        <h2 id="dashboard-monitoring-heading">{t('monitoring.system.title')}</h2>
        <div className="stat-grid">
          <div className="stat-card">
            <span className="stat-label">{t('monitoring.system.cpu')}</span>
            <span className="stat-value stat-value-small" data-testid="dashboard-cpu">
              {formatPercent(system?.cpuPercent ?? null)}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{t('monitoring.system.memory')}</span>
            <span className="stat-value stat-value-small" data-testid="dashboard-memory">
              {formatUsage(system?.memoryUsedBytes ?? null, system?.memoryTotalBytes ?? null)}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{t('monitoring.system.disk')}</span>
            <span className="stat-value stat-value-small" data-testid="dashboard-disk">
              {formatUsage(system?.diskUsedBytes ?? null, system?.diskTotalBytes ?? null)}
            </span>
          </div>
          <div className="stat-card">
            <span className="stat-label">{t('monitoring.system.uptime')}</span>
            <span className="stat-value stat-value-small" data-testid="dashboard-uptime">
              {formatDuration(system?.systemUptimeSeconds ?? null)}
            </span>
          </div>
        </div>
      </section>

      <section className="dashboard-section" aria-labelledby="dashboard-activity-heading">
        <h2 id="dashboard-activity-heading">{t('activity.title')}</h2>
        {activity === null && (
          <p className="page-text" role="status">
            {t('activity.loading')}
          </p>
        )}
        {activity !== null && activity.length === 0 && (
          <p className="page-text">{t('activity.empty')}</p>
        )}
        {activity !== null && activity.length > 0 && (
          <ul className="activity-list" data-testid="activity-list">
            {activity.map((event) => (
              <li key={event.id} className="activity-item" data-testid="activity-item">
                <span className="activity-time">{formatLocalDateTime(event.timestamp)}</span>
                <span>
                  {t(`activity.events.${event.type}`, {
                    server: event.serverName,
                    detail: event.detail ?? '',
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
