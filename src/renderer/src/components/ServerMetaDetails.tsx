import { t } from '../i18n';

export interface ServerMetaDetailsProps {
  edition: 'java' | 'bedrock';
  versionId: string;
  port: number;
  directory: string;
  variant: 'card' | 'detail';
}

export function ServerMetaDetails({
  edition,
  versionId,
  port,
  directory,
  variant,
}: ServerMetaDetailsProps) {
  return (
    <>
      <div className="meta-badges">
        <span className="meta-pill">
          {t(edition === 'bedrock' ? 'servers.editionBedrock' : 'servers.editionJava')}
        </span>
        <span className="meta-pill">{t('servers.version', { version: versionId })}</span>
      </div>
      <dl className={`meta-details meta-details-${variant}`} data-testid="server-meta-details">
        <div className="meta-row">
          <dt>{t('servers.localAddressLabel')}</dt>
          <dd className="meta-value-address" data-testid="server-meta-local-address">
            {t('servers.localAddressValue', { port })}
          </dd>
        </div>
        <div className="meta-row">
          <dt>{t('servers.directoryLabel')}</dt>
          <dd
            className="meta-value-path"
            title={directory}
            data-testid="server-meta-directory"
          >
            {directory}
          </dd>
        </div>
      </dl>
    </>
  );
}
