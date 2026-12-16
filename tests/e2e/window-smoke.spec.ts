import path from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';

const appRoot = path.resolve(__dirname, '../..');

test('opens and closes the minimal CubiDock window', async () => {
  const electronApp = await electron.launch({
    args: ['.'],
    cwd: appRoot,
    chromiumSandbox: true,
  });

  try {
    const window = await electronApp.firstWindow();
    await expect(window).toHaveTitle('CubiDock');
    await expect(window.getByRole('heading', { name: 'CubiDock' })).toBeVisible();
    await expect(
      window.getByText('Milestone 1 project skeleton. No features are built yet.'),
    ).toBeVisible();
    await expect(
      window.getByText(
        'CubiDock is an independent project. It is not an official Minecraft product and is not approved by or associated with Mojang or Microsoft.',
      ),
    ).toBeVisible();

    const exposedGlobals = await window.evaluate(() => {
      const probe = window as unknown as { require?: unknown; process?: unknown; cubidock?: unknown };
      return {
        requireType: typeof probe.require,
        processType: typeof probe.process,
        cubidockType: typeof probe.cubidock,
      };
    });
    expect(exposedGlobals.requireType).toBe('undefined');
    expect(exposedGlobals.processType).toBe('undefined');
    expect(exposedGlobals.cubidockType).toBe('undefined');

    const windowClosed = window.waitForEvent('close');
    await window.close();
    await windowClosed;
    await electronApp.close();
  } catch (error) {
    await electronApp.close().catch(() => undefined);
    throw error;
  }
});
