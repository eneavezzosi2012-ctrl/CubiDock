import { APP_VERSION } from '../../../shared/app-info';
import { t } from '../i18n';

export function AboutPage() {
  return (
    <>
      <h1 className="page-title">{t('pages.about.title')}</h1>
      <p className="page-text">{t('pages.about.version', { version: APP_VERSION })}</p>
      <p className="page-text disclaimer">{t('pages.about.disclaimer')}</p>
    </>
  );
}
