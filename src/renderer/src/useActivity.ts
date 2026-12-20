import { useEffect, useState } from 'react';
import type { ActivityEvent } from '../../shared/activity';

export function useActivity(): ActivityEvent[] | null {
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);

  useEffect(() => {
    let active = true;
    const unsubscribe = window.cubidock.activity.onChanged((next) => {
      if (active) {
        setEvents(next);
      }
    });
    void (async () => {
      try {
        const result = await window.cubidock.activity.list();
        if (!active) {
          return;
        }
        setEvents(result.ok ? result.events : []);
      } catch {
        if (active) {
          setEvents([]);
        }
      }
    })();
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  return events;
}
