import { t } from './i18n';

export function formatBytes(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) {
    return t('monitoring.unavailable');
  }
  const units = ['b', 'kb', 'mb', 'gb', 'tb'] as const;
  let scaled = value;
  let index = 0;
  while (scaled >= 1024 && index < units.length - 1) {
    scaled /= 1024;
    index += 1;
  }
  const formatted =
    index === 0
      ? String(Math.round(scaled))
      : scaled >= 100
        ? scaled.toFixed(0)
        : scaled.toFixed(1);
  return `${formatted} ${t(`monitoring.units.${units[index] as string}`)}`;
}

export function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) {
    return t('monitoring.unavailable');
  }
  return t('monitoring.percentValue', { value: value.toFixed(1) });
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return t('monitoring.unavailable');
  }
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (days > 0) {
    return t('monitoring.duration.days', { days, hours });
  }
  if (hours > 0) {
    return t('monitoring.duration.hours', { hours, minutes });
  }
  if (minutes > 0) {
    return t('monitoring.duration.minutes', { minutes, seconds: secs });
  }
  return t('monitoring.duration.seconds', { seconds: secs });
}

export function formatUsage(used: number | null, total: number | null): string {
  if (used === null || total === null) {
    return t('monitoring.unavailable');
  }
  return t('monitoring.usageValue', { used: formatBytes(used), total: formatBytes(total) });
}

export function formatPlayers(online: number | null, max: number | null): string {
  if (online === null || max === null) {
    return t('monitoring.unavailable');
  }
  return t('monitoring.playersValue', { online, max });
}

export function formatLocalDateTime(iso: string): string {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) {
    return iso;
  }
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}
