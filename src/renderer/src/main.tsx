import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { SettingsGetResult } from '../../shared/ipc';
import { App } from './App';
import { setLanguage } from './i18n';
import { applyTheme } from './theme';
import './styles.css';

const rootElement = document.getElementById('root');
if (rootElement === null) {
  throw new Error('Root element not found');
}

const root = createRoot(rootElement);

async function bootstrap(): Promise<void> {
  let initialSettings: SettingsGetResult | null;
  try {
    initialSettings = await window.cubidock.settings.get();
  } catch {
    initialSettings = null;
  }
  const settings =
    initialSettings !== null && initialSettings.ok ? initialSettings.settings : null;
  setLanguage(settings?.language ?? 'en');
  applyTheme(settings?.theme ?? 'light');
  root.render(
    <StrictMode>
      <App initialSettings={initialSettings} />
    </StrictMode>,
  );
}

void bootstrap();
