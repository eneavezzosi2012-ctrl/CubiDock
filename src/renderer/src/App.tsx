import {
  APP_DISCLAIMER,
  APP_NAME,
  APP_VERSION,
  M1_STATUS_MESSAGE,
} from '../../shared/app-info';

export function App() {
  return (
    <main className="app">
      <h1>{APP_NAME}</h1>
      <p className="version">Version {APP_VERSION}</p>
      <p>{M1_STATUS_MESSAGE}</p>
      <p className="disclaimer">{APP_DISCLAIMER}</p>
    </main>
  );
}
