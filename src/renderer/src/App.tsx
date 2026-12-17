import type { ReactNode } from 'react';
import type { SettingsGetResult } from '../../shared/ipc';
import { Sidebar } from './components/Sidebar';
import { AboutPage } from './pages/AboutPage';
import { NotAvailablePage } from './pages/NotAvailablePage';
import { PartnersPage } from './pages/PartnersPage';
import { SettingsPage } from './pages/SettingsPage';
import { useHashRoute } from './router';

function renderPage(route: string, initialSettings: SettingsGetResult | null): ReactNode {
  switch (route) {
    case 'dashboard':
      return (
        <NotAvailablePage
          titleKey="pages.dashboard.title"
          messageKey="pages.dashboard.notAvailable"
        />
      );
    case 'servers':
      return (
        <NotAvailablePage titleKey="pages.servers.title" messageKey="pages.servers.notAvailable" />
      );
    case 'create-server':
      return (
        <NotAvailablePage
          titleKey="pages.createServer.title"
          messageKey="pages.createServer.notAvailable"
        />
      );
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
      return (
        <NotAvailablePage
          titleKey="pages.dashboard.title"
          messageKey="pages.dashboard.notAvailable"
        />
      );
  }
}

export function App({ initialSettings }: { initialSettings: SettingsGetResult | null }) {
  const route = useHashRoute();
  return (
    <div className="app-shell">
      <Sidebar currentRoute={route} />
      <main className="content" id="main-content">
        {renderPage(route, initialSettings)}
      </main>
    </div>
  );
}
