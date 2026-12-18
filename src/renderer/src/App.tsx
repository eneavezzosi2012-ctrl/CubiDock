import type { ReactNode } from 'react';
import type { SettingsGetResult } from '../../shared/ipc';
import { Sidebar } from './components/Sidebar';
import { AboutPage } from './pages/AboutPage';
import { CreateServerPage } from './pages/CreateServerPage';
import { DashboardPage } from './pages/DashboardPage';
import { NotAvailablePage } from './pages/NotAvailablePage';
import { PartnersPage } from './pages/PartnersPage';
import { ServerDetailPage } from './pages/ServerDetailPage';
import { ServersPage } from './pages/ServersPage';
import { SettingsPage } from './pages/SettingsPage';
import type { RouteId } from './routes';
import { useHashRoute } from './router';

function renderPage(
  route: RouteId,
  serverId: string | null,
  initialSettings: SettingsGetResult | null,
): ReactNode {
  switch (route) {
    case 'dashboard':
      return <DashboardPage />;
    case 'servers':
      return serverId !== null ? <ServerDetailPage serverId={serverId} /> : <ServersPage />;
    case 'create-server':
      return <CreateServerPage />;
    case 'backups':
      return (
        <NotAvailablePage titleKey="pages.backups.title" messageKey="pages.backups.notAvailable" />
      );
    case 'networking':
      return (
        <NotAvailablePage
          titleKey="pages.networking.title"
          messageKey="pages.networking.notAvailable"
        />
      );
    case 'settings':
      return <SettingsPage initialLoad={initialSettings} />;
    case 'partners':
      return <PartnersPage />;
    case 'about':
      return <AboutPage />;
    default:
      return <DashboardPage />;
  }
}

export function App({ initialSettings }: { initialSettings: SettingsGetResult | null }) {
  const { route, serverId } = useHashRoute();
  return (
    <div className="app-shell">
      <Sidebar currentRoute={route} />
      <main className="content" id="main-content">
        {renderPage(route, serverId, initialSettings)}
      </main>
    </div>
  );
}
