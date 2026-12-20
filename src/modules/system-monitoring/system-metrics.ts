import { statfs } from 'node:fs/promises';
import os from 'node:os';
import type { SystemMetrics } from '../../shared/monitoring';

export interface CpuSample {
  idle: number;
  total: number;
}

export function sampleCpuTimes(): CpuSample | null {
  try {
    const cpus = os.cpus();
    if (!Array.isArray(cpus) || cpus.length === 0) {
      return null;
    }
    let idle = 0;
    let total = 0;
    for (const cpu of cpus) {
      const times = cpu.times;
      const values = [times.user, times.nice, times.sys, times.idle, times.irq];
      for (const value of values) {
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
          return null;
        }
        total += value;
      }
      idle += times.idle;
    }
    if (total <= 0) {
      return null;
    }
    return { idle, total };
  } catch {
    return null;
  }
}

export function computeCpuPercent(
  previous: CpuSample | null,
  current: CpuSample | null,
): number | null {
  if (previous === null || current === null) {
    return null;
  }
  const totalDelta = current.total - previous.total;
  const idleDelta = current.idle - previous.idle;
  if (totalDelta <= 0 || idleDelta < 0 || idleDelta > totalDelta) {
    return null;
  }
  const percent = (1 - idleDelta / totalDelta) * 100;
  if (!Number.isFinite(percent)) {
    return null;
  }
  return Math.min(100, Math.max(0, Math.round(percent * 10) / 10));
}

export async function collectDiskUsage(
  paths: string[],
): Promise<{ totalBytes: number | null; usedBytes: number | null }> {
  for (const target of paths) {
    try {
      const stats = await statfs(target);
      const total = stats.blocks * stats.bsize;
      const free = stats.bfree * stats.bsize;
      const used = total - free;
      if (
        Number.isFinite(total) &&
        total > 0 &&
        Number.isFinite(used) &&
        used >= 0 &&
        used <= total
      ) {
        return { totalBytes: total, usedBytes: used };
      }
    } catch {
      // Try the next path.
    }
  }
  return { totalBytes: null, usedBytes: null };
}

export async function collectSystemMetrics(options: {
  diskPaths: string[];
  previousCpu: CpuSample | null;
}): Promise<{ metrics: SystemMetrics; cpuSample: CpuSample | null }> {
  const cpuSample = sampleCpuTimes();
  const cpuPercent = computeCpuPercent(options.previousCpu, cpuSample);

  let memoryTotalBytes: number | null = null;
  let memoryUsedBytes: number | null = null;
  try {
    const total = os.totalmem();
    const free = os.freemem();
    if (
      Number.isFinite(total) &&
      total > 0 &&
      Number.isFinite(free) &&
      free >= 0 &&
      free <= total
    ) {
      memoryTotalBytes = total;
      memoryUsedBytes = total - free;
    }
  } catch {
    // Report unavailable.
  }

  const disk = await collectDiskUsage(options.diskPaths);

  let systemUptimeSeconds: number | null = null;
  try {
    const uptime = os.uptime();
    if (Number.isFinite(uptime) && uptime >= 0) {
      systemUptimeSeconds = Math.floor(uptime);
    }
  } catch {
    // Report unavailable.
  }

  return {
    metrics: {
      cpuPercent,
      memoryTotalBytes,
      memoryUsedBytes,
      diskTotalBytes: disk.totalBytes,
      diskUsedBytes: disk.usedBytes,
      systemUptimeSeconds,
    },
    cpuSample,
  };
}
