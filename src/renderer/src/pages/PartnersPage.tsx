import { t } from '../i18n';

export function PartnersPage() {
  return (
    <>
      <h1 className="page-title">{t('pages.partners.title')}</h1>
      <p className="page-text">{t('pages.partners.empty')}</p>
    </>
  );
}
