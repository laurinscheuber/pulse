import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createPeerMetricsToken } from '@/lib/auth';
import { resolveDatabasePath } from '@/db';

export interface HostMetricsSnapshot {
  nodeName: string;
  platform: string;
  arch: string;
  cpus: number;
  load1m: number;
  cpuLoadPct: number;
  memTotalBytes: number;
  memUsedBytes: number;
  memUsedPct: number;
  diskTotalBytes: number | null;
  diskUsedBytes: number | null;
  diskUsedPct: number | null;
  uptimeSec: number;
  collectedAt: string;
}

export interface ClusterHostMetrics {
  primary: HostMetricsSnapshot | null;
  failover: HostMetricsSnapshot | null;
}

function readLinuxMemInfo(): { total: number; available: number } | null {
  if (os.platform() !== 'linux') return null;
  try {
    const raw = fs.readFileSync('/proc/meminfo', 'utf8');
    const totalMatch = raw.match(/^MemTotal:\s+(\d+)\s+kB/m);
    const availMatch = raw.match(/^MemAvailable:\s+(\d+)\s+kB/m);
    if (!totalMatch || !availMatch) return null;
    const total = Number.parseInt(totalMatch[1], 10) * 1024;
    const available = Number.parseInt(availMatch[1], 10) * 1024;
    if (total > 0 && available >= 0) {
      return { total, available };
    }
  } catch {
    // Fallback to os.totalmem() / os.freemem()
  }
  return null;
}

function readDiskUsage(): {
  total: number | null;
  used: number | null;
  usedPct: number | null;
} {
  const candidates = [path.dirname(resolveDatabasePath()), '/'];
  for (const target of candidates) {
    try {
      const stat = fs.statfsSync(target);
      const total = stat.blocks * stat.bsize;
      const avail = stat.bavail * stat.bsize;
      if (total > 0) {
        const used = Math.max(0, total - avail);
        const usedPct = Math.round((used / total) * 1000) / 10;
        return { total, used, usedPct };
      }
    } catch {
      // Try next path
    }
  }
  return { total: null, used: null, usedPct: null };
}

export function collectLocalHostMetrics(): HostMetricsSnapshot {
  const nodeName = process.env.NODE_NAME?.trim() || 'local-dev';
  const cpus = Math.max(1, os.cpus().length);
  const load1m = Math.round((os.loadavg()[0] ?? 0) * 100) / 100;
  const cpuLoadPct = Math.min(100, Math.round((load1m / cpus) * 1000) / 10);

  const linuxMem = readLinuxMemInfo();
  const memTotalBytes = linuxMem ? linuxMem.total : os.totalmem();
  const memAvailBytes = linuxMem ? linuxMem.available : os.freemem();
  const memUsedBytes = Math.max(0, memTotalBytes - memAvailBytes);
  const memUsedPct =
    memTotalBytes > 0
      ? Math.round((memUsedBytes / memTotalBytes) * 1000) / 10
      : 0;

  const disk = readDiskUsage();

  return {
    nodeName,
    platform: os.platform(),
    arch: os.arch(),
    cpus,
    load1m,
    cpuLoadPct,
    memTotalBytes,
    memUsedBytes,
    memUsedPct,
    diskTotalBytes: disk.total,
    diskUsedBytes: disk.used,
    diskUsedPct: disk.usedPct,
    uptimeSec: Math.floor(os.uptime()),
    collectedAt: new Date().toISOString(),
  };
}

function metricsUrlFromHealthUrl(healthUrl?: string | null): string | null {
  if (!healthUrl?.trim()) return null;
  try {
    const parsed = new URL(healthUrl.trim());
    return `${parsed.origin}/api/host-metrics`;
  } catch {
    return null;
  }
}

async function fetchPeerHostMetrics(
  healthUrl?: string | null
): Promise<HostMetricsSnapshot | null> {
  const url = metricsUrlFromHealthUrl(healthUrl);
  if (!url) return null;
  const peerToken = await createPeerMetricsToken();
  if (!peerToken) return null;

  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'x-pulse-peer-token': peerToken,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(2200),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as HostMetricsSnapshot;
    if (typeof data?.memUsedPct !== 'number') return null;
    return data;
  } catch {
    return null;
  }
}

export async function getClusterHostMetrics(): Promise<ClusterHostMetrics> {
  const local = collectLocalHostMetrics();
  const isFailoverNode = /failover|mac|secondary/i.test(local.nodeName);

  if (!isFailoverNode) {
    const failover = await fetchPeerHostMetrics(process.env.FAILOVER_HEALTH_URL);
    return { primary: local, failover };
  }

  const primary = await fetchPeerHostMetrics(process.env.PRIMARY_HEALTH_URL);
  return { primary, failover: local };
}
