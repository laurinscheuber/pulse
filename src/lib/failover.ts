export type FailoverMode =
  | 'normal'
  | 'degraded_standby'
  | 'failover_active'
  | 'failover_standby_direct'
  | 'standalone';

export interface NodeHealthProbe {
  role: 'primary' | 'failover';
  label: string;
  url: string | null;
  ok: boolean;
  isCurrent: boolean;
  latencyMs: number | null;
  nodeName: string | null;
  error: string | null;
}

export interface FailoverStatusSummary {
  mode: FailoverMode;
  currentNode: string;
  isFailoverNode: boolean;
  primary: NodeHealthProbe;
  failover: NodeHealthProbe;
  checkedAt: string;
}

async function probeRemoteHealth(
  url: string
): Promise<{ ok: boolean; latencyMs: number; nodeName: string | null; error: string | null }> {
  const started = performance.now();
  try {
    const bustUrl = new URL(url);
    bustUrl.searchParams.set('_cb', String(Date.now()));
    const res = await fetch(bustUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache',
        'User-Agent': 'pulse-peer-check/1.0',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
    });
    const latencyMs = Math.round(performance.now() - started);
    if (!res.ok) {
      return { ok: false, latencyMs, nodeName: null, error: `HTTP ${res.status}` };
    }
    const json = (await res.json().catch(() => null)) as {
      status?: string;
      node?: string;
    } | null;
    const ok = json?.status === 'ok';
    return {
      ok,
      latencyMs,
      nodeName: json?.node ?? null,
      error: ok ? null : 'Unhealthy payload',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - started),
      nodeName: null,
      error: err instanceof Error ? err.message : 'Unreachable',
    };
  }
}

export async function getFailoverStatus(options?: {
  workerFailoverActive?: boolean;
}): Promise<FailoverStatusSummary> {
  const currentNode = process.env.NODE_NAME?.trim() || 'local-dev';
  const primaryUrl = process.env.PRIMARY_HEALTH_URL?.trim() || null;
  const failoverUrl = process.env.FAILOVER_HEALTH_URL?.trim() || null;
  const isFailoverNode =
    Boolean(options?.workerFailoverActive) ||
    /failover|mac|secondary/i.test(currentNode);
  const checkedAt = new Date().toISOString();

  // If Cloudflare Failover Worker explicitly signaled active failover, surface immediately
  if (options?.workerFailoverActive && !primaryUrl) {
    return {
      mode: 'failover_active',
      currentNode,
      isFailoverNode: true,
      primary: {
        role: 'primary',
        label: 'Cloud VPS',
        url: null,
        ok: false,
        isCurrent: false,
        latencyMs: null,
        nodeName: 'vps-primary',
        error: 'Unavailable (switched by Cloudflare Failover Worker)',
      },
      failover: {
        role: 'failover',
        label: 'Mac mini',
        url: failoverUrl,
        ok: true,
        isCurrent: true,
        latencyMs: 0,
        nodeName: currentNode,
        error: null,
      },
      checkedAt,
    };
  }

  // Single-node / local dev mode when no peer URLs are configured
  if (!primaryUrl && !failoverUrl) {
    return {
      mode: 'standalone',
      currentNode,
      isFailoverNode,
      primary: {
        role: 'primary',
        label: 'Cloud VPS',
        url: null,
        ok: true,
        isCurrent: !isFailoverNode,
        latencyMs: 0,
        nodeName: currentNode,
        error: null,
      },
      failover: {
        role: 'failover',
        label: 'Mac mini',
        url: null,
        ok: false,
        isCurrent: isFailoverNode,
        latencyMs: null,
        nodeName: null,
        error: 'Not configured',
      },
      checkedAt,
    };
  }

  let primaryProbe: NodeHealthProbe;
  let failoverProbe: NodeHealthProbe;

  if (!isFailoverNode) {
    // We ARE Primary — probe only Failover peer to avoid self-call latency
    primaryProbe = {
      role: 'primary',
      label: 'Cloud VPS',
      url: primaryUrl,
      ok: true,
      isCurrent: true,
      latencyMs: 0,
      nodeName: currentNode,
      error: null,
    };

    if (failoverUrl) {
      const res = await probeRemoteHealth(failoverUrl);
      failoverProbe = {
        role: 'failover',
        label: 'Mac mini',
        url: failoverUrl,
        ok: res.ok,
        isCurrent: false,
        latencyMs: res.latencyMs,
        nodeName: res.nodeName,
        error: res.error,
      };
    } else {
      failoverProbe = {
        role: 'failover',
        label: 'Mac mini',
        url: null,
        ok: false,
        isCurrent: false,
        latencyMs: null,
        nodeName: null,
        error: 'Not configured',
      };
    }
  } else {
    // We ARE Failover (Mac mini) — probe Primary to determine whether true failover is active!
    failoverProbe = {
      role: 'failover',
      label: 'Mac mini',
      url: failoverUrl,
      ok: true,
      isCurrent: true,
      latencyMs: 0,
      nodeName: currentNode,
      error: null,
    };

    if (primaryUrl) {
      const res = await probeRemoteHealth(primaryUrl);
      primaryProbe = {
        role: 'primary',
        label: 'Cloud VPS',
        url: primaryUrl,
        ok: res.ok,
        isCurrent: false,
        latencyMs: res.latencyMs,
        nodeName: res.nodeName,
        error: res.error,
      };
    } else {
      primaryProbe = {
        role: 'primary',
        label: 'Cloud VPS',
        url: null,
        ok: false,
        isCurrent: false,
        latencyMs: null,
        nodeName: null,
        error: 'Primary URL not set',
      };
    }
  }

  let mode: FailoverMode;
  if (!isFailoverNode) {
    mode = failoverProbe.ok ? 'normal' : 'degraded_standby';
  } else {
    mode =
      options?.workerFailoverActive || !primaryProbe.ok
        ? 'failover_active'
        : 'failover_standby_direct';
  }

  return {
    mode,
    currentNode,
    isFailoverNode,
    primary: primaryProbe,
    failover: failoverProbe,
    checkedAt,
  };
}
