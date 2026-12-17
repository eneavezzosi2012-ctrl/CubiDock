export const ROUTE_IDS = [
  'dashboard',
  'servers',
  'create-server',
  'backups',
  'networking',
  'settings',
  'partners',
  'about',
] as const;

export type RouteId = (typeof ROUTE_IDS)[number];

export interface RouteDefinition {
  id: RouteId;
  path: string;
  labelKey: string;
}

export const ROUTES: readonly RouteDefinition[] = [
  { id: 'dashboard', path: '/dashboard', labelKey: 'nav.dashboard' },
  { id: 'servers', path: '/servers', labelKey: 'nav.servers' },
  { id: 'create-server', path: '/create-server', labelKey: 'nav.createServer' },
  { id: 'backups', path: '/backups', labelKey: 'nav.backups' },
  { id: 'networking', path: '/networking', labelKey: 'nav.networking' },
  { id: 'settings', path: '/settings', labelKey: 'nav.settings' },
  { id: 'partners', path: '/partners', labelKey: 'nav.partners' },
  { id: 'about', path: '/about', labelKey: 'nav.about' },
];

export const DEFAULT_ROUTE: RouteId = 'dashboard';

export function routeFromHash(hash: string): RouteId {
  const normalized = hash.startsWith('#') ? hash.slice(1) : hash;
  const match = ROUTES.find((route) => route.path === normalized);
  return match?.id ?? DEFAULT_ROUTE;
}

export function hashForRoute(id: RouteId): string {
  const route = ROUTES.find((item) => item.id === id);
  return `#${route?.path ?? '/dashboard'}`;
}
