import { useEffect, useState } from 'react';
import { parseHashRoute, type ParsedRoute } from './routes';

export function useHashRoute(): ParsedRoute {
  const [parsed, setParsed] = useState<ParsedRoute>(() => parseHashRoute(window.location.hash));

  useEffect(() => {
    const onHashChange = (): void => {
      setParsed(parseHashRoute(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  return parsed;
}
