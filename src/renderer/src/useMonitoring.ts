import { useEffect, useState } from 'react';
import type { MonitoringSnapshot } from '../../shared/monitoring';

export function useMonitoring(): MonitoringSnapshot | null {
  const [snapshot, setSnapshot] = useState<MonitoringSnapshot | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = window.cubidock.monitoring.onSnapshot((next) => {
      if (active) {
        setSnapshot(next);
      }
    });
    void (async () => {
      try {
        const result = await window.cubidock.monitoring.get();
        if (active && result.ok) {
          setSnapshot(result.snapshot);
        }
      } catch {
        // Keep unavailable state.
      }
    })();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return snapshot;
}
