import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  closeApp,
  configDirFor,
  launchCubidock,
  makeConfigRoot,
  removeDir,
  settingsPathFor,
} from './helpers';

let configRoot = '';

test.beforeEach(async () => {
  configRoot = await makeConfigRoot();
});

test.afterEach(async () => {
  await removeDir(configRoot);
});

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await stat(filePath);
    return true;
  } catch {
    return false;
  }
}

test('rejects invalid IPC payloads and invalid dialog purposes without writing', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    const results = await window.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            settings: { update: (patch: unknown) => Promise<unknown> };
          };
        }
      ).cubidock;
      const payloads: unknown[] = [
        { theme: 'neon' },
        { ram: { minRamMb: 4096, maxRamMb: 2048 } },
        { ram: { minRamMb: 10, maxRamMb: 20 } },
        { defaultServerDirectory: 'relative/path' },
        { notifications: 'yes' },
        { logRetentionDays: 0 },
        { language: 'fr' },
        { unknownKey: true },
        { schemaVersion: 2 },
        JSON.parse('{"__proto__": {"polluted": true}}') as unknown,
        null,
        'text',
        [],
      ];
      const out: unknown[] = [];
      for (const payload of payloads) {
        out.push(await api.settings.update(payload));
      }
      return out;
    });

    expect(results.length).toBeGreaterThan(0);
    for (const result of results) {
      expect(result).toMatchObject({ ok: false, error: { code: 'validation' } });
      const issues = (result as { error?: { issues?: unknown[] } }).error?.issues ?? [];
      expect(issues.length).toBeGreaterThan(0);
    }
    expect(await fileExists(settingsPathFor(configRoot))).toBe(false);

    const dialogResult = await window.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          cubidock: { dialog: { selectDirectory: (purpose: unknown) => Promise<unknown> } };
        }
      ).cubidock;
      return api.dialog.selectDirectory('bad-purpose');
    });
    expect(dialogResult).toEqual({ ok: false, error: { code: 'validation' } });

    // M3 channels reject invalid payloads and never write the server registry.
    const m3Results = await window.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          cubidock: {
            dialog: { selectFile: (purpose: unknown) => Promise<unknown> };
            versions: { details: (id: unknown) => Promise<unknown> };
            java: { validate: (path: unknown) => Promise<unknown> };
            servers: {
              install: (request: unknown) => Promise<unknown>;
              start: (id: unknown) => Promise<unknown>;
            };
            links: { open: (id: unknown) => Promise<unknown> };
          };
        }
      ).cubidock;
      return {
        selectFile: await api.dialog.selectFile('bad-purpose'),
        versionDetails: await api.versions.details('../26.4.1'),
        javaValidate: await api.java.validate('relative/java'),
        installNoEula: await api.servers.install({
          config: {},
          versionId: '26.4.1',
          javaExecutablePath: '/usr/bin/java',
          eulaAccepted: false,
        }),
        installBadShape: await api.servers.install('bad'),
        startBadId: await api.servers.start('not-a-uuid'),
        linkArbitrary: await api.links.open('https://example.com/'),
        linkUnknown: await api.links.open('unknown'),
      };
    });
    expect(m3Results.selectFile).toEqual({ ok: false, error: { code: 'validation' } });
    expect(m3Results.versionDetails).toEqual({ ok: false, error: { code: 'validation' } });
    expect(m3Results.javaValidate).toEqual({ ok: false, error: { code: 'invalid_path' } });
    expect(m3Results.installNoEula).toEqual({ ok: false, error: { code: 'eula_required' } });
    expect(m3Results.installBadShape).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(m3Results.startBadId).toEqual({ ok: false, error: { code: 'validation' } });
    expect(m3Results.linkArbitrary).toEqual({ ok: false, error: { code: 'validation' } });
    expect(m3Results.linkUnknown).toEqual({ ok: false, error: { code: 'validation' } });
    expect(await fileExists(path.join(configDirFor(configRoot), 'servers.json'))).toBe(false);
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('valid IPC update works and later invalid updates leave the file unchanged', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    const saved = await window.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          cubidock: { settings: { update: (patch: unknown) => Promise<unknown> } };
        }
      ).cubidock;
      return api.settings.update({ theme: 'dark' });
    });
    expect(saved).toMatchObject({ ok: true, settings: { theme: 'dark' } });
    await expect.poll(async () => fileExists(settingsPathFor(configRoot))).toBe(true);
    const before = await readFile(settingsPathFor(configRoot), 'utf8');

    const invalid = await window.evaluate(async () => {
      const api = (
        globalThis as unknown as {
          cubidock: { settings: { update: (patch: unknown) => Promise<unknown> } };
        }
      ).cubidock;
      return api.settings.update({ ram: { minRamMb: 999999, maxRamMb: 2048 } });
    });
    expect(invalid).toMatchObject({ ok: false, error: { code: 'validation' } });
    expect(await readFile(settingsPathFor(configRoot), 'utf8')).toBe(before);
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});

test('blocks navigation to external and arbitrary file URLs and denies new windows', async () => {
  const { app, window } = await launchCubidock(configRoot);
  try {
    const beforeUrl = window.url();
    expect(beforeUrl).toContain('index.html');

    for (const target of ['https://example.com/', 'file:///etc/hosts']) {
      await window.evaluate((url) => {
        try {
          globalThis.location.href = url;
        } catch {
          // Blocked navigation may throw in some engines.
        }
      }, target);
      await expect.poll(() => window.url()).toBe(beforeUrl);
      // Electron cancels the navigation in the main process; verify both the
      // main-process URL and the still-intact renderer DOM directly.
      await expect
        .poll(() =>
          app.evaluate(
            ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.isLoading() ?? true,
          ),
        )
        .toBe(false);
      const mainUrl = await app.evaluate(
        ({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.getURL() ?? '',
      );
      expect(mainUrl).toBe(beforeUrl);
      const heading = await window.evaluate(
        () => document.querySelector('h1')?.textContent ?? null,
      );
      expect(heading).toBe('Dashboard');
      const bridgeAlive = await window.evaluate(async () => {
        const api = (
          globalThis as unknown as {
            cubidock: { settings: { get: () => Promise<{ ok: boolean }> } };
          }
        ).cubidock;
        return (await api.settings.get()).ok;
      });
      expect(bridgeAlive).toBe(true);
    }

    const openResult = await window.evaluate(
      () => globalThis.open('https://example.com/', '_blank') === null,
    );
    expect(openResult).toBe(true);
    expect(app.windows()).toHaveLength(1);
    expect(await window.evaluate(() => globalThis.location.href)).toBe(beforeUrl);

    // The main window blocks redirects too (will-redirect listener is attached).
    const redirectListeners = await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.webContents.listenerCount('will-redirect') ?? 0,
    );
    expect(redirectListeners).toBeGreaterThan(0);
    await app.close();
  } catch (error) {
    await closeApp(app);
    throw error;
  }
});
