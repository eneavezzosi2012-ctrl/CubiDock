import { t } from '../i18n';

export interface ServerMetricTilesProps {
  memoryText: string;
  uptimeText: string;
  playersText: string;
  memoryUnavailable: boolean;
  uptimeUnavailable: boolean;
  playersUnavailable: boolean;
  testIds: {
    memory: string;
    uptime: string;
    players: string;
  };
  containerTestId?: string;
}

export function ServerMetricTiles({
  memoryText,
  uptimeText,
  playersText,
  memoryUnavailable,
  uptimeUnavailable,
  playersUnavailable,
  testIds,
  containerTestId,
}: ServerMetricTilesProps) {
  const tiles = [
    {
      key: 'memory',
      label: t('monitoring.server.memory'),
      value: memoryText,
      unavailable: memoryUnavailable,
      testId: testIds.memory,
    },
    {
      key: 'uptime',
      label: t('monitoring.server.uptime'),
      value: uptimeText,
      unavailable: uptimeUnavailable,
      testId: testIds.uptime,
    },
    {
      key: 'players',
      label: t('monitoring.server.players'),
      value: playersText,
      unavailable: playersUnavailable,
      testId: testIds.players,
    },
  ];

  return (
    <div className="metric-tiles" data-testid={containerTestId}>
      {tiles.map((tile) => (
        <div className="metric-tile" key={tile.key}>
          <span className="metric-tile-label">{tile.label}</span>
          <strong
            className={`metric-tile-value${tile.unavailable ? ' is-unavailable' : ''}`}
            data-testid={tile.testId}
          >
            {tile.value}
          </strong>
        </div>
      ))}
    </div>
  );
}
