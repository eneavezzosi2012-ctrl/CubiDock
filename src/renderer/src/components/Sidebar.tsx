import { APP_NAME } from '../../../shared/app-info';
import { t } from '../i18n';
import { hashForRoute, ROUTES, type RouteId } from '../routes';

export function Sidebar({ currentRoute }: { currentRoute: RouteId }) {
  return (
    <aside className="sidebar">
      <div className="brand">{APP_NAME}</div>
      <nav aria-label={t('nav.mainNavigation')}>
        <ul className="nav-list">
          {ROUTES.map((route) => (
            <li key={route.id}>
              <a
                className="nav-link"
                href={hashForRoute(route.id)}
                aria-current={currentRoute === route.id ? 'page' : undefined}
              >
                {t(route.labelKey)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}
