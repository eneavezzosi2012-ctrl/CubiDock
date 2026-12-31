import { useCallback, useEffect, useState } from 'react';
import type { ExternalLinkId } from '../../../shared/java';
import type { NetworkingStatusSnapshot } from '../../../shared/networking';
import { normalizeSha256Hex } from '../../../shared/networking';
import { formatBytes } from '../format';
import { t } from '../i18n';

const PROVIDER = 'playit' as const;

type BusyAction = 'start' | 'stop' | 'configure' | 'select' | 'login' | null;

function errorMessage(code: string): string {
  const key = `networking.agent.errors.${code}`;
  const message = t(key);
  return message === key ? t('networking.agent.errors.generic') : message;
}

function loginErrorMessage(code: string): string {
  const key = `networking.agent.openLoginErrors.${code}`;
  const message = t(key);
  return message === key ? t('networking.agent.openLoginErrors.failed') : message;
}

const LINK_BUTTONS: readonly { id: ExternalLinkId; labelKey: string }[] = [
  { id: 'playitTunnels', labelKey: 'networking.links.tunnels' },
  { id: 'playitDownload', labelKey: 'networking.links.download' },
  { id: 'playitReleases', labelKey: 'networking.links.releases' },
  { id: 'playitJavaGuide', labelKey: 'networking.links.javaGuide' },
  { id: 'playitBedrockGuide', labelKey: 'networking.links.bedrockGuide' },
  { id: 'playitTerms', labelKey: 'networking.links.terms' },
];

const STOP_PHASES = [
  'starting',
  'waiting_for_login',
  'invalid_secret',
  'over_limit',
  'running',
  'stopping',
];

export function NetworkingPage() {
  const [status, setStatus] = useState<NetworkingStatusSnapshot | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [expectedSha, setExpectedSha] = useState('');

  const loadStatus = useCallback(async () => {
    setLoadState('loading');
    setLoadError(null);
    let result;
    try {
      result = await window.cubidock.networking.status(PROVIDER);
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setLoadError(errorMessage(result === null ? 'generic' : result.error.code));
      setLoadState('error');
      return;
    }
    setStatus(result.status);
    setLoadState('ready');
  }, []);

  useEffect(() => {
    void loadStatus();
    const unsubscribe = window.cubidock.networking.onStatusChanged((snapshot) => {
      if (snapshot.providerId === PROVIDER) {
        setStatus(snapshot);
        setLoadState('ready');
      }
    });
    return unsubscribe;
  }, [loadStatus]);

  async function openLink(linkId: ExternalLinkId): Promise<void> {
    setActionError(null);
    try {
      const result = await window.cubidock.links.open(linkId);
      if (!result.ok) {
        setActionError(errorMessage(result.error.code));
      }
    } catch {
      setActionError(errorMessage('generic'));
    }
  }

  async function refreshStatus(): Promise<void> {
    try {
      const result = await window.cubidock.networking.status(PROVIDER);
      if (result.ok) {
        setStatus(result.status);
      }
    } catch {
      // Keep the last known status.
    }
  }

  async function runAction(action: 'start' | 'stop'): Promise<void> {
    if (busy !== null) {
      return;
    }
    setBusy(action);
    setActionError(null);
    setNotice(null);
    let result;
    try {
      result =
        action === 'start'
          ? await window.cubidock.networking.start(PROVIDER)
          : await window.cubidock.networking.stop(PROVIDER);
    } catch {
      result = null;
    }
    setBusy(null);
    if (result !== null && result.ok) {
      setStatus(result.status);
      return;
    }
    setActionError(errorMessage(result === null ? 'generic' : result.error.code));
    await refreshStatus();
  }

  async function selectBinary(): Promise<void> {
    if (busy !== null) {
      return;
    }
    setFormError(null);
    setActionError(null);
    setNotice(null);
    setBusy('select');
    let result;
    try {
      result = await window.cubidock.dialog.selectFile('playitBinary');
    } catch {
      result = null;
    }
    setBusy(null);
    if (result === null || !result.ok) {
      setFormError(t('networking.agent.selectError'));
      return;
    }
    if (result.canceled || result.path === null) {
      return;
    }
    setSelectedPath(result.path);
  }

  async function verifyBinary(): Promise<void> {
    if (busy !== null || selectedPath === null) {
      return;
    }
    let expected: string | null = null;
    if (expectedSha.trim().length > 0) {
      expected = normalizeSha256Hex(expectedSha);
      if (expected === null) {
        setFormError(t('networking.agent.invalidHash'));
        return;
      }
    }
    setBusy('configure');
    setFormError(null);
    setActionError(null);
    setNotice(null);
    let result;
    try {
      result = await window.cubidock.networking.configureBinary({
        providerId: PROVIDER,
        binaryPath: selectedPath,
        expectedSha256: expected,
      });
    } catch {
      result = null;
    }
    setBusy(null);
    if (result === null || !result.ok) {
      setFormError(errorMessage(result === null ? 'generic' : result.error.code));
      return;
    }
    setStatus(result.status);
    setSelectedPath(null);
    setExpectedSha('');
    setNotice(t('networking.agent.binarySaved'));
  }

  async function openLogin(): Promise<void> {
    if (busy !== null) {
      return;
    }
    setBusy('login');
    setActionError(null);
    let result;
    try {
      result = await window.cubidock.networking.openLogin(PROVIDER);
    } catch {
      result = null;
    }
    setBusy(null);
    if (result === null || !result.ok) {
      setActionError(loginErrorMessage(result === null ? 'failed' : result.error.code));
    }
  }

  if (loadState === 'loading') {
    return (
      <>
        <h1 className="page-title">{t('pages.networking.title')}</h1>
        <p className="page-text" role="status">
          {t('networking.loading')}
        </p>
      </>
    );
  }

  if (loadState === 'error' || status === null) {
    return (
      <>
        <h1 className="page-title">{t('pages.networking.title')}</h1>
        <div className="notice" role="alert">
          <p>{loadError ?? t('networking.loadError')}</p>
          <button type="button" onClick={() => void loadStatus()}>
            {t('networking.retry')}
          </button>
        </div>
      </>
    );
  }

  const phaseSupportsStop = STOP_PHASES.includes(status.phase);
  const phaseSupportsStart =
    status.configured && (status.phase === 'stopped' || status.phase === 'error');
  const showTunnels = status.phase === 'running';

  return (
    <div className="settings">
      <div>
        <h1 className="page-title">{t('pages.networking.title')}</h1>
        <p className="page-text">{t('networking.intro')}</p>
        <p className="help-text" data-testid="networking-no-admin-note">
          {t('networking.noAdminNote')}
        </p>
        <div className="link-row">
          {LINK_BUTTONS.map((link) => (
            <button
              key={link.id}
              type="button"
              data-testid={`networking-link-${link.id}`}
              onClick={() => void openLink(link.id)}
            >
              {t(link.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {actionError !== null && (
        <p className="field-error" role="alert" data-testid="networking-error">
          {actionError}
        </p>
      )}

      <section className="settings-section" aria-labelledby="networking-connection-title">
        <h2 id="networking-connection-title">{t('networking.connection.title')}</h2>
        <p className="page-text">{t('networking.connection.account')}</p>
        <h3>{t('networking.connection.javaTitle')}</h3>
        <p className="page-text">{t('networking.connection.javaText')}</p>
        <h3>{t('networking.connection.bedrockTitle')}</h3>
        <p className="page-text">{t('networking.connection.bedrockText')}</p>
      </section>

      <section
        className="settings-section"
        aria-labelledby="networking-agent-title"
        data-testid="networking-agent"
      >
        <h2 id="networking-agent-title">{t('networking.agent.title')}</h2>
        {!status.managedSupported ? (
          <>
            <h3>{t('networking.agent.guidedTitle')}</h3>
            <p className="page-text">{t('networking.agent.guidedText')}</p>
            <ol className="page-text">
              <li>{t('networking.agent.guidedStep1')}</li>
              <li>{t('networking.agent.guidedStep2')}</li>
              <li>{t('networking.agent.guidedStep3')}</li>
            </ol>
            <p className="help-text">{t('networking.agent.guidedBedrockNote')}</p>
          </>
        ) : (
          <>
            <h3>{t('networking.agent.binaryTitle')}</h3>
            <p className="page-text">{t('networking.agent.binaryHelp')}</p>
            {status.configured ? (
              <div data-testid="networking-binary-summary">
                <p className="help-text">
                  {t('networking.agent.binaryPath', { path: status.binaryPath ?? '' })}
                </p>
                <p className="help-text">
                  {t('networking.agent.binaryHash', { hash: status.binarySha256 ?? '' })}
                </p>
              </div>
            ) : (
              <p className="page-text" data-testid="networking-binary-none">
                {t('networking.agent.binaryNone')}
              </p>
            )}
            <div className="detail-actions">
              <button
                type="button"
                data-testid="networking-select-binary"
                disabled={busy !== null || phaseSupportsStop}
                onClick={() => void selectBinary()}
              >
                {busy === 'select' ? t('networking.agent.selecting') : t('networking.agent.select')}
              </button>
            </div>
            {selectedPath !== null && (
              <div className="wizard-section">
                <p className="help-text">
                  {t('networking.agent.binaryPath', { path: selectedPath })}
                </p>
                <div className="field">
                  <label htmlFor="playit-expected-sha">{t('networking.agent.expectedLabel')}</label>
                  <input
                    id="playit-expected-sha"
                    type="text"
                    value={expectedSha}
                    onChange={(event) => setExpectedSha(event.target.value)}
                    aria-invalid={formError !== null ? true : undefined}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <p className="help-text">{t('networking.agent.expectedHelp')}</p>
                </div>
                <button
                  type="button"
                  data-testid="networking-verify-binary"
                  disabled={busy !== null || phaseSupportsStop}
                  onClick={() => void verifyBinary()}
                >
                  {busy === 'configure'
                    ? t('networking.agent.verifying')
                    : t('networking.agent.verify')}
                </button>
              </div>
            )}
            {formError !== null && (
              <p className="field-error" role="alert" data-testid="networking-form-error">
                {formError}
              </p>
            )}
            {notice !== null && (
              <p className="saved-status" role="status" data-testid="networking-notice">
                {notice}
              </p>
            )}

            <div className="wizard-section">
              <h3>{t('networking.agent.statusTitle')}</h3>
              <p className="page-text" data-testid="networking-phase">
                {t(`networking.agent.status.${status.phase}`)}
              </p>
              {status.daemonVersion !== null && (
                <p className="help-text">
                  {t('networking.agent.version', { version: status.daemonVersion })}
                </p>
              )}
              {status.phase === 'waiting_for_login' && (
                <p className="page-text">{t('networking.agent.loginPending')}</p>
              )}
              {status.phase === 'waiting_for_login' && status.errorCode !== null && (
                <p className="field-error" role="alert" data-testid="networking-login-error">
                  {errorMessage(status.errorCode)}
                </p>
              )}
              {status.loginLink !== null && (
                <div className="detail-actions">
                  <button
                    type="button"
                    data-testid="networking-open-login"
                    disabled={busy !== null}
                    onClick={() => void openLogin()}
                  >
                    {t('networking.agent.openLogin')}
                  </button>
                </div>
              )}
              <div className="detail-actions">
                <button
                  type="button"
                  data-testid="networking-start"
                  disabled={busy !== null || !phaseSupportsStart}
                  onClick={() => void runAction('start')}
                >
                  {busy === 'start'
                    ? t('networking.agent.startingAction')
                    : t('networking.agent.start')}
                </button>
                <button
                  type="button"
                  data-testid="networking-stop"
                  disabled={busy !== null || !phaseSupportsStop}
                  onClick={() => void runAction('stop')}
                >
                  {busy === 'stop'
                    ? t('networking.agent.stoppingAction')
                    : t('networking.agent.stop')}
                </button>
              </div>
            </div>

            {showTunnels && (
              <div className="wizard-section" data-testid="networking-tunnels">
                <h3>{t('networking.agent.tunnelsTitle')}</h3>
                {status.tunnels.length === 0 ? (
                  <p className="page-text">{t('networking.agent.noTunnels')}</p>
                ) : (
                  <ul className="backup-list">
                    {status.tunnels.map((tunnel) => (
                      <li key={tunnel.id} className="backup-row">
                        <div className="backup-info">
                          <span className="backup-name">
                            {t('networking.agent.tunnelAddress', {
                              address: tunnel.displayAddress,
                            })}
                          </span>
                          <span className="help-text">
                            {t('networking.agent.tunnelDestination', {
                              destination: tunnel.destination,
                            })}
                          </span>
                          {tunnel.isDisabled && (
                            <span className="field-error">
                              {t('networking.agent.tunnelDisabled', {
                                reason: tunnel.disabledReason ?? '',
                              })}
                            </span>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {status.pendingTunnels.length > 0 && (
                  <>
                    <h4>{t('networking.agent.pendingTunnelsTitle')}</h4>
                    <ul className="page-text">
                      {status.pendingTunnels.map((pending) => (
                        <li key={pending.id}>{pending.statusMessage}</li>
                      ))}
                    </ul>
                  </>
                )}
                {status.stats !== null && (
                  <p className="help-text" data-testid="networking-stats">
                    {t('networking.agent.stats', {
                      bytesIn: formatBytes(status.stats.bytesIn),
                      bytesOut: formatBytes(status.stats.bytesOut),
                      tcp: status.stats.activeTcp,
                      udp: status.stats.activeUdp,
                    })}
                  </p>
                )}
              </div>
            )}
            <p className="help-text">{t('networking.agent.secretNote')}</p>
          </>
        )}
      </section>
    </div>
  );
}
