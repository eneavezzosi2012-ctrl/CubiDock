import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { _electron as electron, type ElectronApplication, type Page } from '@playwright/test';

export const appRoot = path.resolve(__dirname, '../..');

export const REQUIRED_DISCLAIMER =
  'CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.';

export const STRICT_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";

export async function makeConfigRoot(): Promise<string> {
  return mkdtemp(path.join(os.tmpdir(), 'cubidock-e2e-'));
}

export async function removeDir(dir: string): Promise<void> {
  await rm(dir, { recursive: true, force: true });
}

export function configDirFor(configRoot: string): string {
  return path.join(configRoot, 'CubiDock');
}

export function settingsPathFor(configRoot: string): string {
  return path.join(configDirFor(configRoot), 'settings.json');
}

export interface LaunchedApp {
  app: ElectronApplication;
  window: Page;
}

export async function launchCubidock(configRoot: string): Promise<LaunchedApp> {
  const app = await electron.launch({
    args: ['.'],
    cwd: appRoot,
    chromiumSandbox: true,
    env: {
      ...process.env,
      XDG_CONFIG_HOME: configRoot,
      APPDATA: configRoot,
    },
  });
  const window = await app.firstWindow();
  await window.getByRole('heading', { level: 1, name: 'Dashboard' }).waitFor();
  return { app, window };
}

export async function closeApp(app: ElectronApplication): Promise<void> {
  await app.close().catch(() => undefined);
}

export async function openSettingsPage(window: Page): Promise<void> {
  await window
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('link', { name: 'Settings', exact: true })
    .click();
  await window.getByRole('heading', { level: 1, name: 'Settings' }).waitFor();
}

export async function getTheme(window: Page): Promise<string> {
  return window.evaluate(() => document.documentElement.dataset.theme ?? '');
}
