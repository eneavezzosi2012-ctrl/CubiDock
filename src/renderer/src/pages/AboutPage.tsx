import { useEffect, useState } from 'react';
import { APP_VERSION } from '../../../shared/app-info';
import { UpdateCheckPanel } from '../components/UpdateCheckPanel';
import { t } from '../i18n';

export function AboutPage() {
  const [windowsStore, setWindowsStore] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.cubidock.environment
      .get()
      .then((result) => {
        if (!cancelled) {
          setWindowsStore(result.ok ? result.windowsStore : false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWindowsStore(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="settings">
      <div>
        <h1 className="page-title">{t('pages.about.title')}</h1>
        <p className="page-text">{t('pages.about.version', { version: APP_VERSION })}</p>
        <p className="page-text disclaimer">{t('pages.about.disclaimer')}</p>
      </div>
      {windowsStore !== null && (
        <UpdateCheckPanel installedVersion={APP_VERSION} windowsStore={windowsStore} />
      )}
    </div>
  );
}
