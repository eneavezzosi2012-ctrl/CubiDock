import { readFile } from 'node:fs/promises';
import path from 'node:path';

export interface ProcessSample {
  rssBytes: number;
  cpuTicks: number;
}

// Linux /proc reader. On other platforms (including Windows) this returns null,
// so process metrics are reported as unavailable (NOT VERIFIED on Windows).
export async function readLinuxProcessSample(
  pid: number,
  procRoot = '/proc',
): Promise<ProcessSample | null> {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return null;
  }
  if (process.platform !== 'linux' && procRoot === '/proc') {
    return null;
  }
  const base = path.join(procRoot, String(pid));
  try {
    const [statusText, statText] = await Promise.all([
      readFile(path.join(base, 'status'), 'utf8'),
      readFile(path.join(base, 'stat'), 'utf8'),
    ]);
    const rssMatch = /^VmRSS:\s+(\d+)\s+kB$/m.exec(statusText);
    if (rssMatch === null) {
      return null;
    }
    const rssKb = Number(rssMatch[1]);
    if (!Number.isSafeInteger(rssKb) || rssKb < 0) {
      return null;
    }
    const closeParen = statText.lastIndexOf(')');
    if (closeParen === -1) {
      return null;
    }
    const rest = statText.slice(closeParen + 1).trim().split(/\s+/);
    // Field 3 is state at rest[0]; utime is field 14 (rest[11]) and stime field 15 (rest[12]).
    const utime = Number(rest[11]);
    const stime = Number(rest[12]);
    if (
      !Number.isSafeInteger(utime) ||
      !Number.isSafeInteger(stime) ||
      utime < 0 ||
      stime < 0
    ) {
      return null;
    }
    return { rssBytes: rssKb * 1024, cpuTicks: utime + stime };
  } catch {
    return null;
  }
}

export function computeProcessCpuPercent(
  previous: { sample: ProcessSample; timestampMs: number } | null,
  current: { sample: ProcessSample; timestampMs: number },
  clockTicksPerSecond = 100,
): number | null {
  if (previous === null || clockTicksPerSecond <= 0) {
    return null;
  }
  const deltaTicks = current.sample.cpuTicks - previous.sample.cpuTicks;
  const elapsedMs = current.timestampMs - previous.timestampMs;
  if (deltaTicks < 0 || elapsedMs <= 0) {
    return null;
  }
  const percent = (deltaTicks / clockTicksPerSecond) / (elapsedMs / 1000) * 100;
  if (!Number.isFinite(percent) || percent < 0) {
    return null;
  }
  return Math.round(percent * 10) / 10;
}
