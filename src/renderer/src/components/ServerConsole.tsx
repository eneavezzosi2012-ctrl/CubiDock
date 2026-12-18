import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { formatConsoleTime, type ConsoleLine } from '../../../shared/server-console';
import type { ServerStatus } from '../../../shared/server-runtime';
import { t } from '../i18n';

export function ServerConsole({
  serverId,
  status,
}: {
  serverId: string;
  status: ServerStatus;
}) {
  const [lines, setLines] = useState<ConsoleLine[]>([]);
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [command, setCommand] = useState('');
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const lastSeqRef = useRef(0);
  const containerRef = useRef<HTMLOListElement | null>(null);
  const autoScrollRef = useRef(true);

  const loadHistory = useCallback(async () => {
    setLoadStatus('loading');
    let result;
    try {
      result = await window.cubidock.servers.consoleHistory(serverId);
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setLoadStatus('error');
      return;
    }
    const sorted = [...result.lines].sort((left, right) => left.seq - right.seq);
    const last = sorted[sorted.length - 1];
    lastSeqRef.current = last === undefined ? 0 : last.seq;
    setLines(sorted);
    setLoadStatus('ready');
  }, [serverId]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    const unsubscribe = window.cubidock.servers.onConsoleLine((line) => {
      if (line.serverId !== serverId) {
        return;
      }
      if (line.seq <= lastSeqRef.current) {
        return;
      }
      lastSeqRef.current = line.seq;
      setLines((previous) => [...previous, line]);
    });
    return unsubscribe;
  }, [serverId]);

  useEffect(() => {
    const container = containerRef.current;
    if (container !== null && autoScrollRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [lines]);

  function handleScroll(): void {
    const container = containerRef.current;
    if (container === null) {
      return;
    }
    autoScrollRef.current =
      container.scrollHeight - container.scrollTop - container.clientHeight < 24;
  }

  async function sendCommand(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (sending) {
      return;
    }
    setSendError(null);
    setSending(true);
    let result;
    try {
      result = await window.cubidock.servers.sendCommand(serverId, command);
    } catch {
      result = null;
    }
    setSending(false);
    if (result !== null && result.ok) {
      setCommand('');
      return;
    }
    const code = result === null ? 'generic' : result.error.code;
    const key = `serverDetail.console.sendErrors.${code}`;
    const message = t(key);
    setSendError(message === key ? t('serverDetail.console.sendErrors.generic') : message);
  }

  async function exportLog(): Promise<void> {
    setNotice(null);
    let result;
    try {
      result = await window.cubidock.servers.exportConsole(serverId);
    } catch {
      result = null;
    }
    if (result === null || !result.ok) {
      setNotice(t('serverDetail.console.exportError'));
      return;
    }
    if (result.canceled) {
      return;
    }
    setNotice(t('serverDetail.console.exported', { path: result.path ?? '' }));
  }

  const canSend = status === 'running' && !sending;

  return (
    <section className="console-panel" aria-label={t('serverDetail.console.title')}>
      <div className="console-toolbar">
        <h2>{t('serverDetail.console.title')}</h2>
        <div className="console-toolbar-actions">
          <button
            type="button"
            onClick={() => {
              setLines([]);
              setNotice(null);
            }}
          >
            {t('serverDetail.console.clear')}
          </button>
          <button type="button" onClick={() => void exportLog()}>
            {t('serverDetail.console.export')}
          </button>
        </div>
      </div>
      {notice !== null && (
        <p className="saved-status" role="status">
          {notice}
        </p>
      )}
      {loadStatus === 'loading' && (
        <p className="page-text" role="status">
          {t('serverDetail.console.loading')}
        </p>
      )}
      {loadStatus === 'error' && (
        <div className="notice" role="alert">
          <p>{t('serverDetail.console.loadError')}</p>
          <button type="button" onClick={() => void loadHistory()}>
            {t('serverDetail.retry')}
          </button>
        </div>
      )}
      {loadStatus === 'ready' && (
        <>
          <ol
            className="console-lines"
            ref={containerRef}
            onScroll={handleScroll}
            tabIndex={0}
            aria-label={t('serverDetail.console.outputLabel')}
            data-testid="console-lines"
          >
            {lines.length === 0 ? (
              <li className="console-empty">{t('serverDetail.console.empty')}</li>
            ) : (
              lines.map((line) => (
                <li
                  key={line.seq}
                  className={`console-line console-${line.stream}`}
                  data-stream={line.stream}
                  data-testid="console-line"
                >
                  <span className="console-time">[{formatConsoleTime(line.timestamp)}]</span>{' '}
                  <span className="console-text">{line.text}</span>
                </li>
              ))
            )}
          </ol>
          <form className="console-form" onSubmit={(event) => void sendCommand(event)}>
            <label className="help-text" htmlFor="console-command">
              {t('serverDetail.console.commandLabel')}
            </label>
            <div className="console-input-row">
              <input
                id="console-command"
                type="text"
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                placeholder={t('serverDetail.console.commandPlaceholder')}
                disabled={!canSend}
                autoComplete="off"
                maxLength={512}
                aria-invalid={sendError !== null}
              />
              <button type="submit" disabled={!canSend || command.trim().length === 0}>
                {t('serverDetail.console.send')}
              </button>
            </div>
            {status !== 'running' && (
              <p className="help-text">{t('serverDetail.console.disabledHint')}</p>
            )}
            {sendError !== null && (
              <p className="field-error" role="alert">
                {sendError}
              </p>
            )}
          </form>
        </>
      )}
    </section>
  );
}
