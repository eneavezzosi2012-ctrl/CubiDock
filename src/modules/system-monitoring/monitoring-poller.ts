import { MONITORING_POLL_INTERVAL_MS, type MonitoringSnapshot } from '../../shared/monitoring';

export interface MonitoringPollerOptions {
  collect: () => Promise<MonitoringSnapshot>;
  onSnapshot: (snapshot: MonitoringSnapshot) => void;
  intervalMs?: number;
  setIntervalFn?: (callback: () => void, ms: number) => unknown;
  clearIntervalFn?: (handle: unknown) => void;
}

export interface MonitoringPoller {
  start(): void;
  pause(): void;
  resume(): void;
  stop(): void;
  isActive(): boolean;
  getLatest(): MonitoringSnapshot | null;
  collectNow(): Promise<MonitoringSnapshot | null>;
}

export function createMonitoringPoller(options: MonitoringPollerOptions): MonitoringPoller {
  const intervalMs = options.intervalMs ?? MONITORING_POLL_INTERVAL_MS;
  const setIntervalFn =
    options.setIntervalFn ?? ((callback: () => void, ms: number): unknown => setInterval(callback, ms));
  const clearIntervalFn =
    options.clearIntervalFn ??
    ((handle: unknown): void => {
      clearInterval(handle as NodeJS.Timeout);
    });

  let active = false;
  let timer: unknown = null;
  let inFlight: Promise<MonitoringSnapshot | null> | null = null;
  let latest: MonitoringSnapshot | null = null;

  function schedule(): void {
    if (timer !== null) {
      return;
    }
    timer = setIntervalFn(() => {
      void collectNow();
    }, intervalMs);
  }

  function unschedule(): void {
    if (timer !== null) {
      clearIntervalFn(timer);
      timer = null;
    }
  }

  async function runCollect(): Promise<MonitoringSnapshot | null> {
    try {
      const snapshot = await options.collect();
      latest = snapshot;
      try {
        options.onSnapshot(snapshot);
      } catch {
        // Listener failures must not stop monitoring.
      }
      return snapshot;
    } catch {
      return null;
    }
  }

  function collectNow(): Promise<MonitoringSnapshot | null> {
    if (inFlight !== null) {
      return inFlight;
    }
    const run = runCollect().finally(() => {
      inFlight = null;
    });
    inFlight = run;
    return run;
  }

  return {
    start(): void {
      if (active) {
        return;
      }
      active = true;
      void collectNow();
      schedule();
    },
    pause(): void {
      active = false;
      unschedule();
    },
    resume(): void {
      const wasActive = active;
      active = true;
      void collectNow();
      if (!wasActive) {
        schedule();
      }
    },
    stop(): void {
      active = false;
      unschedule();
    },
    isActive: () => active,
    getLatest: () => latest,
    collectNow,
  };
}

export interface MonitoringWindowLike {
  on(event: string, listener: () => void): unknown;
}

export function attachWindowVisibility(
  window: MonitoringWindowLike,
  poller: Pick<MonitoringPoller, 'pause' | 'resume'>,
): void {
  for (const event of ['hide', 'minimize', 'closed'] as const) {
    window.on(event, () => {
      poller.pause();
    });
  }
  for (const event of ['show', 'restore'] as const) {
    window.on(event, () => {
      poller.resume();
    });
  }
}
