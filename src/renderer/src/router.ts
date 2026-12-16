import { useEffect, useState } from 'react';
import { routeFromHash, type RouteId } from './routes';

export function useHashRoute(): RouteId {
  const [routeId, setRouteId] = useState<RouteId>(() => routeFromHash(window.location.hash));

  useEffect(() => {
    const onHashChange = (): void => {
      setRouteId(routeFromHash(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  return routeId;
}
