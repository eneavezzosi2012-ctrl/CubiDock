import { describe, expect, it } from 'vitest';
import { forceKillDaemonProcess } from '../../src/modules/networking/playit-provider';

function makeChild(pid: number | null): {
  pid: number | null;
  signals: Array<NodeJS.Signals | undefined>;
  kill(signal?: NodeJS.Signals): boolean;
} {
  const signals: Array<NodeJS.Signals | undefined> = [];
  return {
    pid,
    signals,
    kill(signal?: NodeJS.Signals): boolean {
      signals.push(signal);
      return true;
    },
  };
}

describe('Playit daemon forced kill', () => {
  it('uses the Windows process-tree kill on win32 instead of a single pid kill', async () => {
    const child = makeChild(4242);
    const treeKills: number[] = [];
    await forceKillDaemonProcess(child, 'win32', async (pid) => {
      treeKills.push(pid);
    });
    expect(treeKills).toEqual([4242]);
    expect(child.signals).toEqual([]);
  });

  it('does not call the Windows tree kill when the pid is missing', async () => {
    const child = makeChild(null);
    const treeKills: number[] = [];
    await forceKillDaemonProcess(child, 'win32', async (pid) => {
      treeKills.push(pid);
    });
    expect(treeKills).toEqual([]);
    expect(child.signals).toEqual(['SIGKILL']);
  });

  it('uses SIGKILL on POSIX', async () => {
    const child = makeChild(4242);
    const treeKills: number[] = [];
    await forceKillDaemonProcess(child, 'posix', async (pid) => {
      treeKills.push(pid);
    });
    expect(treeKills).toEqual([]);
    expect(child.signals).toEqual(['SIGKILL']);
  });
});
