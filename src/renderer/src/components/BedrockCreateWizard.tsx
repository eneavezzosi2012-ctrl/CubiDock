import { useEffect, useState } from 'react';
import {
  BEDROCK_DEFAULT_PORT,
  BEDROCK_DEFAULT_SERVER_NAME,
  BEDROCK_DEFAULT_WORLD_NAME,
  BEDROCK_DIFFICULTIES,
  BEDROCK_DIFFICULTY_DEFAULT,
  BEDROCK_GAME_MODES,
  BEDROCK_GAME_MODE_DEFAULT,
  BEDROCK_MAX_PLAYERS_DEFAULT,
  BEDROCK_VIEW_DISTANCE_DEFAULT,
  validateBedrockConfigInput,
  type BedrockAvailabilityResponse,
  type BedrockConfigInput,
  type BedrockDifficulty,
  type BedrockGameMode,
} from '../../../shared/bedrock';
import type { ServerRecord } from '../../../shared/server-registry';
import type { InstallProgress } from '../../../shared/server-runtime';
import { safeServerDirectoryName } from '../../../shared/servers';
import type { SettingsV1, ValidationIssue } from '../../../shared/settings';
import { t } from '../i18n';

type BedrockWizardStep = 1 | 2 | 3 | 4 | 5;

const STEP_KEYS: Record<BedrockWizardStep, string> = {
  1: 'createServer.steps.edition',
  2: 'createServer.bedrock.steps.package',
  3: 'createServer.steps.configuration',
  4: 'createServer.bedrock.steps.import',
  5: 'createServer.steps.completion',
};

interface BedrockForm {
  name: string;
  directory: string;
  port: string;
  udpPorts: string;
  maxPlayers: string;
  gameMode: BedrockGameMode;
  difficulty: BedrockDifficulty;
  worldName: string;
  serverName: string;
  onlineMode: boolean;
  allowList: boolean;
  viewDistance: string;
}

const INITIAL_FORM: BedrockForm = {
  name: 'My Bedrock Server',
  directory: '',
  port: String(BEDROCK_DEFAULT_PORT),
  udpPorts: '',
  maxPlayers: String(BEDROCK_MAX_PLAYERS_DEFAULT),
  gameMode: BEDROCK_GAME_MODE_DEFAULT,
  difficulty: BEDROCK_DIFFICULTY_DEFAULT,
  worldName: BEDROCK_DEFAULT_WORLD_NAME,
  serverName: BEDROCK_DEFAULT_SERVER_NAME,
  onlineMode: true,
  allowList: true,
  viewDistance: String(BEDROCK_VIEW_DISTANCE_DEFAULT),
};

function joinPath(base: string, name: string): string {
  const separator = base.includes('\\') ? '\\' : '/';
  const trimmed = base.replace(/[\\/]+$/, '');
  return `${trimmed}${separator}${name}`;
}

function configErrorMessage(issue: ValidationIssue): string {
  const key = `createServer.bedrock.config.errors.${issue.path}`;
  const message = t(key);
  return message === key ? t('createServer.config.errors.generic') : message;
}

function importErrorText(code: string): string {
  const key = `createServer.bedrock.importErrors.${code}`;
  const message = t(key);
  return message === key ? t('createServer.bedrock.importErrors.generic') : message;
}

function startErrorMessage(code: string): string {
  const key = `createServer.completion.startErrors.${code}`;
  const message = t(key);
  return message === key ? t('createServer.completion.startErrors.generic') : message;
}

export function BedrockCreateWizard({
  availability,
  onSelectJava,
}: {
  availability: BedrockAvailabilityResponse | null;
  onSelectJava: () => void;
}) {
  const [step, setStep] = useState<BedrockWizardStep>(1);
  const [settings, setSettings] = useState<SettingsV1 | null>(null);
  const [form, setForm] = useState<BedrockForm>(INITIAL_FORM);
  const [directoryEdited, setDirectoryEdited] = useState(false);
  const [configErrors, setConfigErrors] = useState<Record<string, string>>({});
  const [validatedConfig, setValidatedConfig] = useState<BedrockConfigInput | null>(null);
  const [zipPath, setZipPath] = useState('');
  const [licenseAccepted, setLicenseAccepted] = useState(false);
  const [expectedSha256, setExpectedSha256] = useState('');
  const [packageError, setPackageError] = useState<string | null>(null);
  const [importStatus, setImportStatus] = useState<'idle' | 'importing' | 'error' | 'done'>('idle');
  const [importProgress, setImportProgress] = useState<InstallProgress | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [createdServer, setCreatedServer] = useState<ServerRecord | null>(null);
  const [startStatus, setStartStatus] = useState<'idle' | 'starting' | 'started' | 'error'>('idle');
  const [startError, setStartError] = useState<string | null>(null);

  const supported = availability !== null && availability.ok && availability.supported;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let result;
      try {
        result = await window.cubidock.settings.get();
      } catch {
        result = null;
      }
      if (cancelled || result === null || !result.ok) {
        return;
      }
      const loaded = result.settings;
      setSettings(loaded);
      setForm((previous) => ({
        ...previous,
        directory:
          previous.directory.length > 0
            ? previous.directory
            : joinPath(loaded.defaultServerDirectory, safeServerDirectoryName(previous.name)),
      }));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  function updateName(name: string): void {
    setForm((previous) => {
      const next = { ...previous, name };
      if (!directoryEdited && settings !== null) {
        next.directory = joinPath(settings.defaultServerDirectory, safeServerDirectoryName(name));
      }
      return next;
    });
  }

  async function browseDirectory(): Promise<void> {
    let result;
    try {
      result = await window.cubidock.dialog.selectDirectory('server');
    } catch {
      result = null;
    }
    if (result === null || !result.ok || result.canceled || result.path === null) {
      return;
    }
    setDirectoryEdited(true);
    setForm((previous) => ({ ...previous, directory: result.path ?? previous.directory }));
  }

  async function browseZip(): Promise<void> {
    setPackageError(null);
    let result;
    try {
      result = await window.cubidock.dialog.selectFile('bedrockZip');
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setPackageError(t('createServer.bedrock.package.zipPickError'));
      return;
    }
    if (result.canceled || result.path === null) {
      return;
    }
    setZipPath(result.path);
  }

  function goNextFromPackage(): void {
    setPackageError(null);
    if (!licenseAccepted) {
      setPackageError(t('createServer.bedrock.package.licenseRequired'));
      return;
    }
    if (zipPath.length === 0) {
      setPackageError(t('createServer.bedrock.package.zipRequired'));
      return;
    }
    const trimmedHash = expectedSha256.trim();
    if (trimmedHash.length > 0 && !/^[0-9a-fA-F]{64}$/.test(trimmedHash)) {
      setPackageError(t('createServer.bedrock.package.hashInvalid'));
      return;
    }
    setStep(3);
  }

  function buildConfigInput(): BedrockConfigInput {
    return {
      name: form.name,
      directory: form.directory,
      port: Number(form.port),
      udpPorts: form.udpPorts.trim(),
      maxPlayers: Number(form.maxPlayers),
      gameMode: form.gameMode,
      difficulty: form.difficulty,
      worldName: form.worldName,
      serverName: form.serverName,
      onlineMode: form.onlineMode,
      allowList: form.allowList,
      viewDistance: Number(form.viewDistance),
    };
  }

  function goNextFromConfig(): void {
    const platform = (settings !== null
      ? settings.defaultServerDirectory.startsWith('/')
      : form.directory.startsWith('/'))
      ? 'posix'
      : 'win32';
    const result = validateBedrockConfigInput(buildConfigInput(), platform);
    if (!result.ok) {
      const errors: Record<string, string> = {};
      for (const issue of result.issues) {
        if (errors[issue.path] === undefined) {
          errors[issue.path] = configErrorMessage(issue);
        }
      }
      setConfigErrors(errors);
      return;
    }
    setConfigErrors({});
    setValidatedConfig(result.value);
    setStep(4);
  }

  async function startImport(): Promise<void> {
    if (
      validatedConfig === null ||
      !licenseAccepted ||
      zipPath.length === 0 ||
      importStatus === 'importing'
    ) {
      return;
    }
    setImportStatus('importing');
    setImportError(null);
    setImportProgress({ phase: 'metadata' });
    const unsubscribe = window.cubidock.servers.onInstallProgress((progress) => {
      setImportProgress(progress);
    });
    let result;
    try {
      result = await window.cubidock.bedrock.import({
        config: validatedConfig,
        zipPath,
        licenseAccepted: true,
        expectedSha256: expectedSha256.trim().length > 0 ? expectedSha256.trim() : undefined,
      });
    } catch {
      result = { ok: false as const, error: { code: 'io' as const } };
    } finally {
      unsubscribe();
    }
    if (result.ok) {
      setCreatedServer(result.server);
      setImportStatus('done');
      setImportProgress({ phase: 'done' });
      setStep(5);
    } else {
      setImportStatus('error');
      setImportError(importErrorText(result.error.code));
    }
  }

  async function startCreatedServer(): Promise<void> {
    if (createdServer === null || startStatus === 'starting') {
      return;
    }
    setStartStatus('starting');
    setStartError(null);
    let result;
    try {
      result = await window.cubidock.servers.start(createdServer.id);
    } catch {
      result = { ok: false as const, error: { code: 'generic' as const } };
    }
    if (result.ok) {
      setStartStatus('started');
    } else {
      setStartStatus('error');
      setStartError(startErrorMessage(result.error.code));
    }
  }

  return (
    <>
      <h1 className="page-title">{t('createServer.title')}</h1>
      <ol className="wizard-steps" aria-label={t('createServer.title')}>
        {([1, 2, 3, 4, 5] as const).map((item) => (
          <li
            key={item}
            className={item === step ? 'wizard-step current' : 'wizard-step'}
            aria-current={item === step ? 'step' : undefined}
          >
            {t(STEP_KEYS[item])}
          </li>
        ))}
      </ol>
      <p className="help-text">
        {t('createServer.stepLabel', {
          current: step,
          total: 5,
          name: t(STEP_KEYS[step]),
        })}
      </p>

      <section className="wizard-panel" aria-labelledby="wizard-step-title">
        {step === 1 && (
          <>
            <h2 id="wizard-step-title">{t('createServer.edition.title')}</h2>
            <div className="choice-list">
              <label className="choice-option" htmlFor="edition-java">
                <input
                  id="edition-java"
                  type="radio"
                  name="edition"
                  checked={false}
                  onChange={onSelectJava}
                />
                <span>
                  <strong>{t('createServer.edition.java')}</strong>
                  <span className="help-text">{t('createServer.edition.javaDescription')}</span>
                </span>
              </label>
              <label
                className={supported ? 'choice-option' : 'choice-option disabled'}
                htmlFor="edition-bedrock"
              >
                <input
                  id="edition-bedrock"
                  type="radio"
                  name="edition"
                  checked={supported}
                  disabled={!supported}
                  onChange={() => undefined}
                />
                <span>
                  <strong>{t('createServer.edition.bedrock')}</strong>
                  <span className="help-text">{t('createServer.edition.bedrockAvailable')}</span>
                </span>
              </label>
            </div>
            <div className="wizard-actions">
              <button type="button" disabled={!supported} onClick={() => setStep(2)}>
                {t('createServer.next')}
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2 id="wizard-step-title">{t('createServer.bedrock.package.title')}</h2>
            <p className="page-text">{t('createServer.bedrock.package.description')}</p>
            <div className="link-row">
              <button
                type="button"
                className="link-button"
                onClick={() => void window.cubidock.links.open('bedrockDownload')}
              >
                {t('createServer.bedrock.package.downloadLink')}
              </button>
              <button
                type="button"
                className="link-button"
                onClick={() => void window.cubidock.links.open('bedrockEula')}
              >
                {t('createServer.bedrock.package.eulaLink')}
              </button>
              <button
                type="button"
                className="link-button"
                onClick={() => void window.cubidock.links.open('bedrockPrivacy')}
              >
                {t('createServer.bedrock.package.privacyLink')}
              </button>
            </div>
            <div className="field">
              <label htmlFor="bedrock-zip-path">{t('createServer.bedrock.package.zipLabel')}</label>
              <div className="field-row">
                <input
                  id="bedrock-zip-path"
                  type="text"
                  readOnly
                  value={zipPath}
                  placeholder={t('createServer.bedrock.package.zipPlaceholder')}
                />
                <button type="button" onClick={() => void browseZip()}>
                  {t('createServer.bedrock.package.zipBrowse')}
                </button>
              </div>
              <p className="help-text">{t('createServer.bedrock.package.zipHelp')}</p>
            </div>
            <div className="field">
              <label htmlFor="bedrock-sha256">
                {t('createServer.bedrock.package.sha256Label')}
              </label>
              <input
                id="bedrock-sha256"
                type="text"
                value={expectedSha256}
                autoComplete="off"
                onChange={(event) => setExpectedSha256(event.target.value)}
              />
              <p className="help-text">{t('createServer.bedrock.package.sha256Help')}</p>
            </div>
            <label className="checkbox-row" htmlFor="bedrock-license-accepted">
              <input
                id="bedrock-license-accepted"
                type="checkbox"
                checked={licenseAccepted}
                onChange={(event) => setLicenseAccepted(event.target.checked)}
              />
              {t('createServer.bedrock.package.licenseCheckbox')}
            </label>
            {packageError !== null && (
              <p className="field-error" role="alert">
                {packageError}
              </p>
            )}
            <div className="wizard-actions">
              <button type="button" onClick={() => setStep(1)}>
                {t('createServer.back')}
              </button>
              <button type="button" onClick={goNextFromPackage}>
                {t('createServer.next')}
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2 id="wizard-step-title">{t('createServer.config.title')}</h2>
            <div className="field">
              <label htmlFor="bedrock-name">{t('createServer.config.name')}</label>
              <input
                id="bedrock-name"
                type="text"
                value={form.name}
                aria-invalid={configErrors.name !== undefined}
                onChange={(event) => updateName(event.target.value)}
              />
              {configErrors.name !== undefined && (
                <p className="field-error" role="alert">
                  {configErrors.name}
                </p>
              )}
            </div>
            <div className="field">
              <label htmlFor="bedrock-directory">{t('createServer.config.directory')}</label>
              <div className="field-row">
                <input
                  id="bedrock-directory"
                  type="text"
                  value={form.directory}
                  aria-invalid={configErrors.directory !== undefined}
                  onChange={(event) => {
                    setDirectoryEdited(true);
                    setForm((previous) => ({ ...previous, directory: event.target.value }));
                  }}
                />
                <button type="button" onClick={() => void browseDirectory()}>
                  {t('createServer.config.browse')}
                </button>
              </div>
              {configErrors.directory !== undefined && (
                <p className="field-error" role="alert">
                  {configErrors.directory}
                </p>
              )}
            </div>
            <div className="field-grid">
              <div className="field">
                <label htmlFor="bedrock-port">
                  {t('createServer.bedrock.config.port')}
                </label>
                <input
                  id="bedrock-port"
                  type="number"
                  min={1}
                  max={65535}
                  step={1}
                  value={form.port}
                  aria-invalid={configErrors.port !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, port: event.target.value }))
                  }
                />
                <p className="help-text">{t('createServer.bedrock.config.portHelp')}</p>
                {configErrors.port !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.port}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="bedrock-udp-ports">
                  {t('createServer.bedrock.config.udpPorts')}
                </label>
                <input
                  id="bedrock-udp-ports"
                  type="text"
                  value={form.udpPorts}
                  aria-invalid={configErrors.udpPorts !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, udpPorts: event.target.value }))
                  }
                />
                <p className="help-text">{t('createServer.bedrock.config.udpPortsHelp')}</p>
                {configErrors.udpPorts !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.udpPorts}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="bedrock-max-players">
                  {t('createServer.config.maxPlayers')}
                </label>
                <input
                  id="bedrock-max-players"
                  type="number"
                  min={1}
                  max={1000}
                  step={1}
                  value={form.maxPlayers}
                  aria-invalid={configErrors.maxPlayers !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, maxPlayers: event.target.value }))
                  }
                />
                {configErrors.maxPlayers !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.maxPlayers}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="bedrock-world-name">{t('createServer.config.worldName')}</label>
                <input
                  id="bedrock-world-name"
                  type="text"
                  value={form.worldName}
                  aria-invalid={configErrors.worldName !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, worldName: event.target.value }))
                  }
                />
                {configErrors.worldName !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.worldName}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="bedrock-server-name">
                  {t('createServer.bedrock.config.serverName')}
                </label>
                <input
                  id="bedrock-server-name"
                  type="text"
                  value={form.serverName}
                  aria-invalid={configErrors.serverName !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, serverName: event.target.value }))
                  }
                />
                {configErrors.serverName !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.serverName}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="bedrock-game-mode">{t('createServer.config.gameMode')}</label>
                <select
                  id="bedrock-game-mode"
                  value={form.gameMode}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      gameMode: event.target.value as BedrockGameMode,
                    }))
                  }
                >
                  {BEDROCK_GAME_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {t(`createServer.config.gameModes.${mode}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="bedrock-difficulty">{t('createServer.config.difficulty')}</label>
                <select
                  id="bedrock-difficulty"
                  value={form.difficulty}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      difficulty: event.target.value as BedrockDifficulty,
                    }))
                  }
                >
                  {BEDROCK_DIFFICULTIES.map((difficulty) => (
                    <option key={difficulty} value={difficulty}>
                      {t(`createServer.config.difficulties.${difficulty}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="bedrock-view-distance">
                  {t('createServer.config.viewDistance')}
                </label>
                <input
                  id="bedrock-view-distance"
                  type="number"
                  min={5}
                  max={1024}
                  step={1}
                  value={form.viewDistance}
                  aria-invalid={configErrors.viewDistance !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, viewDistance: event.target.value }))
                  }
                />
                <p className="help-text">{t('createServer.bedrock.config.viewDistanceHelp')}</p>
                {configErrors.viewDistance !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.viewDistance}
                  </p>
                )}
              </div>
            </div>
            <div className="checkbox-grid">
              <div className="checkbox-field">
                <label className="checkbox-row" htmlFor="bedrock-online-mode">
                  <input
                    id="bedrock-online-mode"
                    type="checkbox"
                    checked={form.onlineMode}
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, onlineMode: event.target.checked }))
                    }
                  />
                  {t('createServer.config.onlineMode')}
                </label>
                <p className="help-text">{t('createServer.config.onlineModeHelp')}</p>
              </div>
              <label className="checkbox-row" htmlFor="bedrock-allow-list">
                <input
                  id="bedrock-allow-list"
                  type="checkbox"
                  checked={form.allowList}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, allowList: event.target.checked }))
                  }
                />
                {t('createServer.bedrock.config.allowList')}
              </label>
            </div>
            <div className="wizard-actions">
              <button type="button" onClick={() => setStep(2)}>
                {t('createServer.back')}
              </button>
              <button type="button" onClick={goNextFromConfig}>
                {t('createServer.next')}
              </button>
            </div>
          </>
        )}

        {step === 4 && validatedConfig !== null && (
          <>
            <h2 id="wizard-step-title">{t('createServer.bedrock.steps.import')}</h2>
            <p className="page-text">{t('createServer.bedrock.import.description')}</p>
            <dl className="app-info-list">
              <dt>{t('createServer.bedrock.import.packageLabel')}</dt>
              <dd>{zipPath}</dd>
              <dt>{t('createServer.bedrock.import.locationLabel')}</dt>
              <dd>{validatedConfig.directory}</dd>
              <dt>{t('createServer.bedrock.import.portLabel')}</dt>
              <dd>{validatedConfig.port}</dd>
            </dl>
            {importStatus === 'error' && importError !== null && (
              <div className="notice" role="alert">
                <h3>{t('createServer.bedrock.import.errorTitle')}</h3>
                <p>{importError}</p>
              </div>
            )}
            {importStatus === 'importing' && importProgress !== null && (
              <div className="progress-box" role="status" aria-live="polite">
                {importProgress.phase === 'metadata' && (
                  <p>{t('createServer.bedrock.import.progressVerifying')}</p>
                )}
                {importProgress.phase === 'writing' && (
                  <p>{t('createServer.bedrock.import.progressWriting')}</p>
                )}
              </div>
            )}
            <div className="wizard-actions">
              <button
                type="button"
                disabled={importStatus === 'importing'}
                onClick={() => setStep(3)}
              >
                {t('createServer.back')}
              </button>
              <button
                type="button"
                data-testid="bedrock-import"
                disabled={importStatus === 'importing'}
                onClick={() => void startImport()}
              >
                {importStatus === 'importing'
                  ? t('createServer.bedrock.import.importing')
                  : t('createServer.bedrock.import.import')}
              </button>
            </div>
          </>
        )}

        {step === 5 && createdServer !== null && (
          <>
            <h2 id="wizard-step-title">{t('createServer.completion.title')}</h2>
            <p className="page-text">
              {t('createServer.completion.summary', { name: createdServer.name })}
            </p>
            <dl className="app-info-list">
              <dt>{t('createServer.completion.edition')}</dt>
              <dd>{t('createServer.edition.bedrock')}</dd>
              <dt>{t('createServer.completion.version', { version: createdServer.versionId })}</dt>
              <dd>{createdServer.versionId}</dd>
              <dt>{t('createServer.completion.location', { path: createdServer.directory })}</dt>
              <dd>{createdServer.directory}</dd>
              <dt>{t('createServer.completion.localAddressLabel')}</dt>
              <dd>{t('createServer.completion.localAddress', { port: createdServer.port })}</dd>
            </dl>
            <p className="page-text">{t('createServer.bedrock.completionNote')}</p>
            {startStatus === 'started' && (
              <p className="notice-ok" role="status">
                {t('createServer.completion.started')}
              </p>
            )}
            {startStatus === 'error' && startError !== null && (
              <p className="field-error" role="alert">
                {t('createServer.completion.startFailed', { reason: startError })}
              </p>
            )}
            <div className="wizard-actions">
              <button
                type="button"
                disabled={startStatus === 'starting' || startStatus === 'started'}
                onClick={() => void startCreatedServer()}
              >
                {startStatus === 'starting'
                  ? t('createServer.completion.starting')
                  : t('createServer.completion.start')}
              </button>
              <a className="button-link" href="#/servers">
                {t('createServer.completion.goToServers')}
              </a>
            </div>
          </>
        )}
      </section>
    </>
  );
}
