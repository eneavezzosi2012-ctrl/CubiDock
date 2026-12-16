import { t } from '../i18n';

export function NotAvailablePage({
  titleKey,
  messageKey,
}: {
  titleKey: string;
  messageKey: string;
}) {
  return (
    <>
      <h1 className="page-title">{t(titleKey)}</h1>
      <p className="page-text">{t(messageKey)}</p>
    </>
  );
}
