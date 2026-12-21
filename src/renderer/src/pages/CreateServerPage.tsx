import { useCallback, useEffect, useRef, useState } from 'react';
import {
  checkJavaCompatibility,
  chooseJavaRuntime,
  type JavaRuntimeCandidate,
} from '../../../shared/java';
import type { MinecraftVersionDetails, MinecraftVersionSummary } from '../../../shared/minecraft';
import type { BedrockAvailabilityResponse } from '../../../shared/bedrock';
import type { ServerRecord } from '../../../shared/server-registry';
import type { InstallError, InstallProgress } from '../../../shared/server-runtime';
import {
  DIFFICULTIES,
  GAME_MODES,
  MAX_PLAYERS_DEFAULT,
  MOTD_DEFAULT,
  PORT_DEFAULT,
  SERVER_RAM_DEFAULT_MB,
  VIEW_DISTANCE_DEFAULT,
  WORLD_NAME_DEFAULT,
  safeServerDirectoryName,
  validateServerConfigInput,
  type Difficulty,
  type GameMode,
  type ServerConfigInput,
} from '../../../shared/servers';
import type { SettingsV1, ValidationIssue } from '../../../shared/settings';
import { BedrockCreateWizard } from '../components/BedrockCreateWizard';
import { t } from '../i18n';

type WizardStep = 1 | 2 | 3 | 4 | 5;

const STEP_KEYS: Record<WizardStep, string> = {
  1: 'createServer.steps.edition',
  2: 'createServer.steps.version',
  3: 'createServer.steps.configuration',
  4: 'createServer.steps.installation',
  5: 'createServer.steps.completion',
};

interface ConfigForm {
  name: string;
  directory: string;
  ramMaxMb: string;
  maxPlayers: string;
  gameMode: GameMode;
  difficulty: Difficulty;
  worldName: string;
  port: string;
  motd: string;
  onlineMode: boolean;
  pvp: boolean;
  viewDistance: string;
  whiteList: boolean;
}

const INITIAL_FORM: ConfigForm = {
  name: 'My Server',
  directory: '',
  ramMaxMb: String(SERVER_RAM_DEFAULT_MB),
  maxPlayers: String(MAX_PLAYERS_DEFAULT),
  gameMode: 'survival',
  difficulty: 'easy',
  worldName: WORLD_NAME_DEFAULT,
  port: String(PORT_DEFAULT),
  motd: MOTD_DEFAULT,
  onlineMode: true,
  pvp: true,
  viewDistance: String(VIEW_DISTANCE_DEFAULT),
  whiteList: false,
};

function joinPath(base: string, name: string): string {
  const separator = base.includes('\\') ? '\\' : '/';
  const trimmed = base.replace(/[\\/]+$/, '');
  return `${trimmed}${separator}${name}`;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function configErrorMessage(issue: ValidationIssue): string {
  const key = `createServer.config.errors.${issue.path}`;
  const message = t(key);
  return message === key ? t('createServer.config.errors.generic') : message;
}

function installErrorMessage(error: InstallError | { code: string; downloadCode?: string }): string {
  if (error.code === 'download' && 'downloadCode' in error && error.downloadCode !== undefined) {
    const key = `createServer.installation.errors.download_${error.downloadCode}`;
    const message = t(key);
    if (message !== key) {
      return message;
    }
  }
  const key = `createServer.installation.errors.${error.code}`;
  const message = t(key);
  return message === key ? t('createServer.installation.errors.io') : message;
}

function detailsErrorMessage(code: string | null): string {
  switch (code) {
    case 'no_server_download':
      return t('createServer.installation.loadErrorNoServerDownload');
    case 'unsupported_host':
      return t('createServer.installation.loadErrorUnsupportedHost');
    case 'invalid_data':
      return t('createServer.installation.loadErrorInvalidData');
    case 'hash_mismatch':
      return t('createServer.installation.loadErrorHashMismatch');
    default:
      return t('createServer.installation.loadError');
  }
}

function startErrorMessage(code: string): string {
  const key = `createServer.completion.startErrors.${code}`;
  const message = t(key);
  return message === key ? t('createServer.completion.startErrors.generic') : message;
}

export function CreateServerPage() {
  const [step, setStep] = useState<WizardStep>(1);
  const [settings, setSettings] = useState<SettingsV1 | null>(null);
  const [form, setForm] = useState<ConfigForm>(INITIAL_FORM);
  const [directoryEdited, setDirectoryEdited] = useState(false);
  const [configErrors, setConfigErrors] = useState<Record<string, string>>({});
  const [validatedConfig, setValidatedConfig] = useState<ServerConfigInput | null>(null);

  const [versionsStatus, setVersionsStatus] = useState<'idle' | 'loading' | 'error' | 'ready'>('idle');
  const [versions, setVersions] = useState<MinecraftVersionSummary[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);

  const [detailsStatus, setDetailsStatus] = useState<'idle' | 'loading' | 'error' | 'ready'>('idle');
  const [detailsErrorCode, setDetailsErrorCode] = useState<string | null>(null);
  const [details, setDetails] = useState<MinecraftVersionDetails | null>(null);
  const [javaStatus, setJavaStatus] = useState<'idle' | 'loading' | 'error' | 'ready'>('idle');
  const [runtimes, setRuntimes] = useState<JavaRuntimeCandidate[]>([]);
  const [selectedJavaPath, setSelectedJavaPath] = useState<string | null>(null);
  const [javaMessage, setJavaMessage] = useState<string | null>(null);
  const [javaValidating, setJavaValidating] = useState(false);
  const [eulaAccepted, setEulaAccepted] = useState(false);
  const [installStatus, setInstallStatus] = useState<'idle' | 'installing' | 'error' | 'done'>('idle');
  const [installProgress, setInstallProgress] = useState<InstallProgress | null>(null);
  const [installError, setInstallError] = useState<InstallError | { code: string; downloadCode?: string } | null>(null);
  const [createdServer, setCreatedServer] = useState<ServerRecord | null>(null);
  const [startStatus, setStartStatus] = useState<'idle' | 'starting' | 'started' | 'error'>('idle');
  const [startError, setStartError] = useState<string | null>(null);
  const [edition, setEdition] = useState<'java' | 'bedrock'>('java');
  const [bedrockAvailability, setBedrockAvailability] =
    useState<BedrockAvailabilityResponse | null>(null);
  const installationRequestRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let result: BedrockAvailabilityResponse | null;
      try {
        result = await window.cubidock.bedrock.availability();
      } catch {
        result = null;
      }
      if (!cancelled) {
        setBedrockAvailability(result);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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
        ramMaxMb: String(loaded.ram.maxRamMb),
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

  const loadVersions = useCallback(async () => {
    setVersionsStatus('loading');
    let result;
    try {
      result = await window.cubidock.versions.list();
    } catch {
      result = { ok: false as const, error: { code: 'network' as const } };
    }
    if (result.ok) {
      setVersions(result.versions);
      setVersionsStatus('ready');
      setSelectedVersionId((previous) => previous ?? result.latestRelease);
    } else {
      setVersionsStatus('error');
    }
  }, []);

  useEffect(() => {
    if (step === 2 && versionsStatus === 'idle') {
      void loadVersions();
    }
  }, [step, versionsStatus, loadVersions]);

  const selectedVersion = versions.find((version) => version.id === selectedVersionId) ?? null;

  const loadInstallation = useCallback(async () => {
    if (selectedVersionId === null) {
      return;
    }
    const requestId = installationRequestRef.current + 1;
    installationRequestRef.current = requestId;
    setDetailsStatus('loading');
    setDetailsErrorCode(null);
    setJavaStatus('loading');
    setJavaMessage(null);
    let detailsResult;
    let javaResult;
    try {
      [detailsResult, javaResult] = await Promise.all([
        window.cubidock.versions.details(selectedVersionId),
        window.cubidock.java.detect(),
      ]);
    } catch {
      detailsResult = { ok: false as const, error: { code: 'network' as const } };
      javaResult = { ok: false as const, error: { code: 'forbidden' as const } };
    }
    if (installationRequestRef.current !== requestId) {
      return;
    }
    if (detailsResult.ok) {
      setDetails(detailsResult.details);
      setDetailsStatus('ready');
      setDetailsErrorCode(null);
    } else {
      setDetails(null);
      setDetailsStatus('error');
      setDetailsErrorCode(detailsResult.error.code);
    }
    if (javaResult.ok) {
      setRuntimes(javaResult.runtimes);
      setJavaStatus('ready');
      const required = detailsResult.ok ? detailsResult.details.requiredJavaMajor : null;
      const chosen =
        required !== null
          ? chooseJavaRuntime(javaResult.runtimes, required)
          : (javaResult.runtimes[0] ?? null);
      setSelectedJavaPath((previous) => {
        if (previous !== null && javaResult.runtimes.some((runtime) => runtime.path === previous)) {
          return previous;
        }
        return chosen?.path ?? null;
      });
    } else {
      setRuntimes([]);
      setJavaStatus('error');
    }
  }, [selectedVersionId]);

  useEffect(() => {
    if (step === 4 && detailsStatus === 'idle' && javaStatus === 'idle') {
      void loadInstallation();
    }
  }, [step, detailsStatus, javaStatus, loadInstallation]);

  function invalidateInstallationState(): void {
    installationRequestRef.current += 1;
    setDetails(null);
    setDetailsStatus('idle');
    setDetailsErrorCode(null);
    setJavaStatus('idle');
    setRuntimes([]);
    setSelectedJavaPath(null);
    setJavaMessage(null);
    setInstallStatus('idle');
    setInstallError(null);
    setInstallProgress(null);
  }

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
      result = { ok: false as const, error: { code: 'io' as const } };
    }
    if (!result.ok || result.canceled || result.path === null) {
      return;
    }
    setDirectoryEdited(true);
    setForm((previous) => ({ ...previous, directory: result.path ?? previous.directory }));
  }

  function buildConfigInput(): ServerConfigInput {
    return {
      name: form.name,
      directory: form.directory,
      ramMaxMb: Number(form.ramMaxMb),
      maxPlayers: Number(form.maxPlayers),
      gameMode: form.gameMode,
      difficulty: form.difficulty,
      worldName: form.worldName,
      port: Number(form.port),
      motd: form.motd,
      onlineMode: form.onlineMode,
      pvp: form.pvp,
      viewDistance: Number(form.viewDistance),
      whiteList: form.whiteList,
    };
  }

  function goNextFromConfig(): void {
    const platform =
      (settings !== null
        ? settings.defaultServerDirectory.startsWith('/')
        : form.directory.startsWith('/'))
        ? 'posix'
        : 'win32';
    const result = validateServerConfigInput(buildConfigInput(), platform);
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
    if (detailsStatus === 'error' || (details !== null && details.id !== selectedVersionId)) {
      invalidateInstallationState();
    }
    setStep(4);
  }

  async function browseJava(): Promise<void> {
    setJavaMessage(null);
    let result;
    try {
      result = await window.cubidock.dialog.selectFile('java');
    } catch {
      result = { ok: false as const, error: { code: 'io' as const } };
    }
    if (!result.ok) {
      setJavaMessage(t('createServer.installation.javaFailed'));
      return;
    }
    if (result.canceled || result.path === null) {
      return;
    }
    setJavaValidating(true);
    let validated;
    try {
      validated = await window.cubidock.java.validate(result.path);
    } catch {
      validated = { ok: false as const, error: { code: 'failed' as const } };
    }
    setJavaValidating(false);
    if (!validated.ok) {
      if (validated.error.code === 'invalid_path') {
        setJavaMessage(t('createServer.installation.javaInvalidPath'));
      } else if (validated.error.code === 'not_java') {
        setJavaMessage(t('createServer.installation.javaNotJava'));
      } else {
        setJavaMessage(t('createServer.installation.javaFailed'));
      }
      return;
    }
    const runtime = validated.runtime;
    setRuntimes((previous) =>
      previous.some((item) => item.path === runtime.path) ? previous : [...previous, runtime],
    );
    setSelectedJavaPath(runtime.path);
  }

  async function startInstall(): Promise<void> {
    if (
      validatedConfig === null ||
      selectedVersionId === null ||
      selectedJavaPath === null ||
      !eulaAccepted ||
      installStatus === 'installing'
    ) {
      return;
    }
    setInstallStatus('installing');
    setInstallError(null);
    setInstallProgress({ phase: 'metadata' });
    const unsubscribe = window.cubidock.servers.onInstallProgress((progress) => {
      setInstallProgress(progress);
    });
    let result;
    try {
      result = await window.cubidock.servers.install({
        config: validatedConfig,
        versionId: selectedVersionId,
        javaExecutablePath: selectedJavaPath,
        eulaAccepted: true,
      });
    } catch {
      result = { ok: false as const, error: { code: 'io' as const } };
    } finally {
      unsubscribe();
    }
    if (result.ok) {
      setCreatedServer(result.server);
      setInstallStatus('done');
      setInstallProgress({ phase: 'done' });
      setStep(5);
    } else {
      setInstallStatus('error');
      setInstallError(result.error);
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

  const requiredMajor = details?.requiredJavaMajor ?? null;
  const selectedRuntime = runtimes.find((runtime) => runtime.path === selectedJavaPath) ?? null;
  const compatibility =
    selectedRuntime === null
      ? null
      : requiredMajor === null
        ? 'compatible'
        : checkJavaCompatibility(selectedRuntime.major, requiredMajor);
  const canInstall =
    detailsStatus === 'ready' &&
    javaStatus === 'ready' &&
    selectedRuntime !== null &&
    compatibility !== 'incompatible' &&
    eulaAccepted &&
    installStatus !== 'installing';

  const minRam = settings !== null ? Math.min(settings.ram.minRamMb, Number(form.ramMaxMb) || 0) : 0;
  const bedrockSupported =
    bedrockAvailability !== null && bedrockAvailability.ok && bedrockAvailability.supported;
  const bedrockDescriptionKey = !bedrockSupported
    ? bedrockAvailability !== null &&
      bedrockAvailability.ok &&
      !bedrockAvailability.supported &&
      bedrockAvailability.reason === 'linux_p2'
      ? 'createServer.edition.bedrockLinuxP2'
      : bedrockAvailability !== null &&
          bedrockAvailability.ok &&
          !bedrockAvailability.supported &&
          bedrockAvailability.reason === 'macos_unsupported'
        ? 'createServer.edition.bedrockMacosUnsupported'
        : 'createServer.edition.bedrockDisabled'
    : 'createServer.edition.bedrockAvailable';

  if (edition === 'bedrock' && bedrockSupported) {
    return (
      <BedrockCreateWizard
        availability={bedrockAvailability}
        onSelectJava={() => setEdition('java')}
      />
    );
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
                  checked={edition === 'java'}
                  onChange={() => setEdition('java')}
                />
                <span>
                  <strong>{t('createServer.edition.java')}</strong>
                  <span className="help-text">{t('createServer.edition.javaDescription')}</span>
                </span>
              </label>
              <label
                className={bedrockSupported ? 'choice-option' : 'choice-option disabled'}
                htmlFor="edition-bedrock"
              >
                <input
                  id="edition-bedrock"
                  type="radio"
                  name="edition"
                  disabled={!bedrockSupported}
                  checked={edition === 'bedrock'}
                  onChange={() => setEdition('bedrock')}
                />
                <span>
                  <strong>{t('createServer.edition.bedrock')}</strong>
                  <span className="help-text">{t(bedrockDescriptionKey)}</span>
                </span>
              </label>
            </div>
            <div className="wizard-actions">
              <button type="button" onClick={() => setStep(2)}>
                {t('createServer.next')}
              </button>
            </div>
          </>
        )}

        {step === 2 && (
          <>
            <h2 id="wizard-step-title">{t('createServer.version.title')}</h2>
            {versionsStatus === 'loading' && (
              <p className="page-text" role="status">
                {t('createServer.version.loading')}
              </p>
            )}
            {versionsStatus === 'error' && (
              <div className="notice" role="alert">
                <p>{t('createServer.version.loadError')}</p>
                <button type="button" onClick={() => void loadVersions()}>
                  {t('createServer.version.retry')}
                </button>
              </div>
            )}
            {versionsStatus === 'ready' && (
              <div className="field">
                <label htmlFor="version-select">{t('createServer.version.selectLabel')}</label>
                <select
                  id="version-select"
                  value={selectedVersionId ?? ''}
                  onChange={(event) => {
                    const nextVersionId = event.target.value;
                    if (nextVersionId !== selectedVersionId) {
                      setSelectedVersionId(nextVersionId);
                      invalidateInstallationState();
                    }
                  }}
                >
                  {versions.map((version) => (
                    <option key={version.id} value={version.id}>
                      {version.id}
                      {version.isLatestRelease ? ` — ${t('createServer.version.latest')}` : ''}
                    </option>
                  ))}
                </select>
                {selectedVersion?.isLatestRelease === true && (
                  <p className="badge" data-testid="latest-version-badge">
                    {t('createServer.version.latest')}: {selectedVersion.id}
                  </p>
                )}
              </div>
            )}
            <div className="wizard-actions">
              <button type="button" onClick={() => setStep(1)}>
                {t('createServer.back')}
              </button>
              <button
                type="button"
                disabled={versionsStatus !== 'ready' || selectedVersion === null}
                onClick={() => setStep(3)}
              >
                {t('createServer.next')}
              </button>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <h2 id="wizard-step-title">{t('createServer.config.title')}</h2>
            <div className="field">
              <label htmlFor="server-name">{t('createServer.config.name')}</label>
              <input
                id="server-name"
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
              <label htmlFor="server-directory">{t('createServer.config.directory')}</label>
              <div className="field-row">
                <input
                  id="server-directory"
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
                <label htmlFor="server-ram">{t('createServer.config.ramMax')}</label>
                <input
                  id="server-ram"
                  type="number"
                  min={256}
                  max={65536}
                  step={1}
                  value={form.ramMaxMb}
                  aria-invalid={configErrors.ramMaxMb !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, ramMaxMb: event.target.value }))
                  }
                />
                <p className="help-text">
                  {t('createServer.config.ramHelp', { min: minRam })}
                </p>
                {configErrors.ramMaxMb !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.ramMaxMb}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="server-max-players">{t('createServer.config.maxPlayers')}</label>
                <input
                  id="server-max-players"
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
                <label htmlFor="server-port">{t('createServer.config.port')}</label>
                <input
                  id="server-port"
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
                {configErrors.port !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.port}
                  </p>
                )}
              </div>
              <div className="field">
                <label htmlFor="server-world-name">{t('createServer.config.worldName')}</label>
                <input
                  id="server-world-name"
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
                <label htmlFor="server-game-mode">{t('createServer.config.gameMode')}</label>
                <select
                  id="server-game-mode"
                  value={form.gameMode}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      gameMode: event.target.value as GameMode,
                    }))
                  }
                >
                  {GAME_MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {t(`createServer.config.gameModes.${mode}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="server-difficulty">{t('createServer.config.difficulty')}</label>
                <select
                  id="server-difficulty"
                  value={form.difficulty}
                  onChange={(event) =>
                    setForm((previous) => ({
                      ...previous,
                      difficulty: event.target.value as Difficulty,
                    }))
                  }
                >
                  {DIFFICULTIES.map((difficulty) => (
                    <option key={difficulty} value={difficulty}>
                      {t(`createServer.config.difficulties.${difficulty}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="server-view-distance">{t('createServer.config.viewDistance')}</label>
                <input
                  id="server-view-distance"
                  type="number"
                  min={3}
                  max={32}
                  step={1}
                  value={form.viewDistance}
                  aria-invalid={configErrors.viewDistance !== undefined}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, viewDistance: event.target.value }))
                  }
                />
                {configErrors.viewDistance !== undefined && (
                  <p className="field-error" role="alert">
                    {configErrors.viewDistance}
                  </p>
                )}
              </div>
            </div>
            <div className="field">
              <label htmlFor="server-motd">{t('createServer.config.motd')}</label>
              <input
                id="server-motd"
                type="text"
                value={form.motd}
                aria-invalid={configErrors.motd !== undefined}
                onChange={(event) =>
                  setForm((previous) => ({ ...previous, motd: event.target.value }))
                }
              />
              {configErrors.motd !== undefined && (
                <p className="field-error" role="alert">
                  {configErrors.motd}
                </p>
              )}
            </div>
            <div className="checkbox-grid">
              <div className="checkbox-field">
                <label className="checkbox-row" htmlFor="server-online-mode">
                  <input
                    id="server-online-mode"
                    type="checkbox"
                    aria-describedby="server-online-mode-help"
                    checked={form.onlineMode}
                    onChange={(event) =>
                      setForm((previous) => ({ ...previous, onlineMode: event.target.checked }))
                    }
                  />
                  {t('createServer.config.onlineMode')}
                </label>
                <p className="help-text" id="server-online-mode-help">
                  {t('createServer.config.onlineModeHelp')}
                </p>
              </div>
              <label className="checkbox-row" htmlFor="server-pvp">
                <input
                  id="server-pvp"
                  type="checkbox"
                  checked={form.pvp}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, pvp: event.target.checked }))
                  }
                />
                {t('createServer.config.pvp')}
              </label>
              <label className="checkbox-row" htmlFor="server-white-list">
                <input
                  id="server-white-list"
                  type="checkbox"
                  checked={form.whiteList}
                  onChange={(event) =>
                    setForm((previous) => ({ ...previous, whiteList: event.target.checked }))
                  }
                />
                {t('createServer.config.whiteList')}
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

        {step === 4 && (
          <>
            <h2 id="wizard-step-title">{t('createServer.installation.title')}</h2>
            {(detailsStatus === 'loading' || javaStatus === 'loading') && (
              <p className="page-text" role="status">
                {t('createServer.installation.loading')}
              </p>
            )}
            {detailsStatus === 'error' && (
              <div className="notice" role="alert">
                <p>{detailsErrorMessage(detailsErrorCode)}</p>
                <button type="button" onClick={() => void loadInstallation()}>
                  {t('createServer.installation.retry')}
                </button>
              </div>
            )}
            {detailsStatus === 'ready' && javaStatus === 'error' && (
              <div className="notice" role="alert">
                <p>{t('createServer.installation.javaDetectFailed')}</p>
                <button type="button" onClick={() => void loadInstallation()}>
                  {t('createServer.installation.retry')}
                </button>
              </div>
            )}
            {detailsStatus === 'ready' && javaStatus === 'ready' && (
              <>
                <section className="wizard-section" aria-labelledby="java-title">
                  <h3 id="java-title">{t('createServer.installation.javaTitle')}</h3>
                  <p className="help-text">
                    {requiredMajor !== null
                      ? t('createServer.installation.javaRequired', { major: requiredMajor })
                      : t('createServer.installation.javaNoRequirement')}
                  </p>
                  {runtimes.length === 0 ? (
                    <p className="field-error" role="alert">
                      {requiredMajor !== null
                        ? t('createServer.installation.javaNone', { major: requiredMajor })
                        : t('createServer.installation.javaNoneNoRequirement')}
                    </p>
                  ) : (
                    <fieldset>
                      <legend>{t('createServer.installation.javaDetected')}</legend>
                      <div className="choice-list">
                        {runtimes.map((runtime) => (
                          <label className="choice-option" key={runtime.path} htmlFor={`java-${runtime.path}`}>
                            <input
                              id={`java-${runtime.path}`}
                              type="radio"
                              name="java-runtime"
                              checked={selectedJavaPath === runtime.path}
                              onChange={() => {
                                setSelectedJavaPath(runtime.path);
                                setJavaMessage(null);
                              }}
                            />
                            <span>
                              <strong>Java {runtime.major}</strong> ({runtime.versionString})
                              <span className="help-text">{runtime.path}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  )}
                  {selectedRuntime !== null && compatibility === 'compatible' && (
                    <p className="notice-ok" role="status">
                      {t('createServer.installation.javaCompatible', { major: selectedRuntime.major })}
                    </p>
                  )}
                  {selectedRuntime !== null && compatibility === 'newer' && (
                    <p className="notice" role="status">
                      {t('createServer.installation.javaNewer')}
                    </p>
                  )}
                  {selectedRuntime !== null && compatibility === 'incompatible' && (
                    <p className="field-error" role="alert">
                      {t('createServer.installation.javaIncompatible', {
                        detected: selectedRuntime.major,
                        required: requiredMajor ?? 0,
                      })}
                    </p>
                  )}
                  {javaMessage !== null && (
                    <p className="field-error" role="alert">
                      {javaMessage}
                    </p>
                  )}
                  {javaValidating && (
                    <p className="help-text" role="status">
                      {t('createServer.installation.javaValidating')}
                    </p>
                  )}
                  <div className="link-row">
                    <button type="button" onClick={() => void browseJava()}>
                      {t('createServer.installation.javaBrowse')}
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void window.cubidock.links.open('adoptium')}
                    >
                      {t('createServer.installation.links.adoptium')}
                    </button>
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => void window.cubidock.links.open('java')}
                    >
                      {t('createServer.installation.links.java')}
                    </button>
                  </div>
                </section>

                <section className="wizard-section" aria-labelledby="eula-title">
                  <h3 id="eula-title">{t('createServer.installation.eulaTitle')}</h3>
                  <p className="help-text">{t('createServer.installation.eulaText')}</p>
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => void window.cubidock.links.open('eula')}
                  >
                    {t('createServer.installation.eulaLink')}
                  </button>
                  <label className="checkbox-row" htmlFor="eula-accepted">
                    <input
                      id="eula-accepted"
                      type="checkbox"
                      checked={eulaAccepted}
                      onChange={(event) => setEulaAccepted(event.target.checked)}
                    />
                    {t('createServer.installation.eulaCheckbox')}
                  </label>
                </section>

                {installStatus === 'error' && installError !== null && (
                  <div className="notice" role="alert">
                    <h3>{t('createServer.installation.errorTitle')}</h3>
                    <p>{installErrorMessage(installError)}</p>
                  </div>
                )}
                {installStatus === 'installing' && installProgress !== null && (
                  <div className="progress-box" role="status" aria-live="polite">
                    {installProgress.phase === 'metadata' && (
                      <p>{t('createServer.installation.progressMetadata')}</p>
                    )}
                    {installProgress.phase === 'writing' && (
                      <p>{t('createServer.installation.progressWriting')}</p>
                    )}
                    {installProgress.phase === 'download' && (
                      <>
                        <p>
                          {t('createServer.installation.progressDownload', {
                            received: formatMb(installProgress.receivedBytes),
                            total: formatMb(installProgress.totalBytes),
                            percent:
                              installProgress.totalBytes > 0
                                ? Math.floor(
                                    (installProgress.receivedBytes / installProgress.totalBytes) * 100,
                                  )
                                : 0,
                          })}
                        </p>
                        <progress
                          max={installProgress.totalBytes}
                          value={installProgress.receivedBytes}
                        />
                      </>
                    )}
                  </div>
                )}
                <div className="wizard-actions">
                  <button
                    type="button"
                    disabled={installStatus === 'installing'}
                    onClick={() => setStep(3)}
                  >
                    {t('createServer.back')}
                  </button>
                  <button type="button" disabled={!canInstall} onClick={() => void startInstall()}>
                    {installStatus === 'installing'
                      ? t('createServer.installation.installing')
                      : t('createServer.installation.install')}
                  </button>
                </div>
              </>
            )}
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
              <dd>{t('createServer.edition.java')}</dd>
              <dt>{t('createServer.completion.version', { version: createdServer.versionId })}</dt>
              <dd>{createdServer.versionId}</dd>
              <dt>{t('createServer.completion.location', { path: createdServer.directory })}</dt>
              <dd>{createdServer.directory}</dd>
              <dt>{t('createServer.completion.localAddressLabel')}</dt>
              <dd>{t('createServer.completion.localAddress', { port: createdServer.port })}</dd>
            </dl>
            <p className="page-text">{t('createServer.completion.firstStart')}</p>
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
