import { NextResponse } from 'next/server';
import { getDb } from '@/db';
import { cloudflareTunnels } from '@/db/schema';
import { getFailoverStatus } from '@/lib/failover';

export const dynamic = 'force-dynamic';

export interface OriginProbeResult {
  origin: string;
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  error: string | null;
  tunnelMissing?: boolean;
  payload?: {
    status?: string;
    node?: string;
    database?: string;
    latencyMs?: number;
  } | null;
}

export interface PublicRouteProbe {
  url: string;
  ok: boolean;
  httpStatus: number | null;
  latencyMs: number;
  cfProxied: boolean;
  workerOrigin: string | null;
  workerFailover: string | null;
  error: string | null;
}

export interface SiteFailoverDiagnostic {
  id: string;
  label: string;
  domain: string;
  primary: OriginProbeResult;
  failover: OriginProbeResult;
  publicRoute: PublicRouteProbe;
  activeOrigin: 'vps-primary' | 'mac-mini-failover' | 'unavailable';
  haReady: boolean;
  edgeFailoverActive: boolean;
}

export interface FailoverDiagnosticsResponse {
  checkedAt: string;
  currentNode: string;
  clusterMode: string;
  tunnels: Array<{
    id: string;
    name: string;
    status: string;
    connectionsCount: number;
  }>;
  sites: SiteFailoverDiagnostic[];
}

const HA_SITES: ReadonlyArray<{
  id: string;
  label: string;
  domain: string;
  primary: string;
  failover: string;
  healthPath: string;
}> = [
  {
    id: 'pulse',
    label: 'Pulse Dashboard',
    domain: 'pulse.scheuber.dev',
    primary: 'https://pulse-vps.scheuber.dev',
    failover: 'https://pulse-mac.scheuber.dev',
    healthPath: '/api/health',
  },
  {
    id: 'scheuberit',
    label: 'Scheuber IT',
    domain: 'scheuber-it.ch',
    primary: 'https://scheuberit-vps.scheuber.dev',
    failover: 'https://scheuberit-mac.scheuber.dev',
    healthPath: '/',
  },
  {
    id: 'alkevanleeuwen',
    label: 'Physiotherapie Alke van Leeuwen',
    domain: 'physiotherapie-alkevanleeuwen.ch',
    primary: 'https://alkevanleeuwen-vps.scheuber.dev',
    failover: 'https://alkevanleeuwen-mac.scheuber.dev',
    healthPath: '/',
  },
  {
    id: 'volleymutschellen',
    label: 'Volley Mutschellen',
    domain: 'volleymutschellen.ch',
    primary: 'https://volleymutschellen-vps.scheuber.dev',
    failover: 'https://volleymutschellen-mac.scheuber.dev',
    healthPath: '/',
  },
  {
    id: 'bridgy',
    label: 'Bridgy Plugin',
    domain: 'bridgy-plugin.ch',
    primary: 'https://bridgy-vps.scheuber.dev',
    failover: 'https://bridgy-mac.scheuber.dev',
    healthPath: '/',
  },
];

async function probeOrigin(
  origin: string,
  healthPath: string
): Promise<OriginProbeResult> {
  const started = Date.now();
  try {
    const url = new URL(healthPath, origin);
    url.searchParams.set('_cb', String(Date.now()));
    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'application/json, text/html;q=0.9',
        'Cache-Control': 'no-cache',
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(3500),
    });
    const latencyMs = Date.now() - started;
    const ct = res.headers.get('content-type') || '';
    let payload: OriginProbeResult['payload'] = null;
    let empty404 = false;
    if (ct.includes('application/json')) {
      payload = (await res.json().catch(() => null)) as OriginProbeResult['payload'];
    } else if (res.status === 404) {
      const txt = await res.text().catch(() => '');
      empty404 = txt.trim().length === 0 && res.headers.get('server') === 'cloudflare';
    } else {
      await res.body?.cancel().catch(() => {});
    }

    const ok =
      res.status >= 200 &&
      res.status < 400 &&
      (!payload || payload.status === undefined || payload.status === 'ok');

    return {
      origin,
      ok,
      httpStatus: res.status,
      latencyMs,
      error: ok
        ? null
        : empty404
          ? 'Tunnel public hostname not configured yet (CF 404)'
          : `HTTP ${res.status}`,
      tunnelMissing: empty404,
      payload,
    };
  } catch (err) {
    return {
      origin,
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Unreachable',
    };
  }
}

async function probePublicRoute(
  domain: string,
  healthPath: string
): Promise<PublicRouteProbe> {
  const started = Date.now();
  const baseUrl = `https://${domain}`;
  try {
    const url = new URL(healthPath, baseUrl);
    const res = await fetch(url.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: { 'Cache-Control': 'no-cache' },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    const latencyMs = Date.now() - started;
    await res.body?.cancel().catch(() => {});
    const workerOrigin = res.headers.get('x-pulse-origin');
    const workerFailover =
      res.headers.get('x-pulse-failover') ??
      res.headers.get('x-pulse-failover-active');
    const cfProxied = Boolean(res.headers.get('cf-ray'));
    return {
      url: baseUrl,
      ok: res.status >= 200 && res.status < 400,
      httpStatus: res.status,
      latencyMs,
      cfProxied,
      workerOrigin,
      workerFailover,
      error: res.status >= 400 ? `HTTP ${res.status}` : null,
    };
  } catch (err) {
    return {
      url: baseUrl,
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - started,
      cfProxied: false,
      workerOrigin: null,
      workerFailover: null,
      error: err instanceof Error ? err.message : 'Unreachable',
    };
  }
}

export async function runFailoverDiagnostics(): Promise<FailoverDiagnosticsResponse> {
  const db = getDb();
  const [failover, sites] = await Promise.all([
    getFailoverStatus(),
    Promise.all(
      HA_SITES.map(async (site): Promise<SiteFailoverDiagnostic> => {
        const [primary, failoverRes, publicRoute] = await Promise.all([
          probeOrigin(site.primary, site.healthPath),
          probeOrigin(site.failover, site.healthPath),
          probePublicRoute(site.domain, site.healthPath),
        ]);
        const edgeFailoverActive = Boolean(publicRoute.workerOrigin);
        const activeOrigin =
          publicRoute.workerOrigin === 'mac-mini-failover'
            ? 'mac-mini-failover'
            : primary.ok
              ? 'vps-primary'
              : failoverRes.ok
                ? 'mac-mini-failover'
                : 'unavailable';

        return {
          id: site.id,
          label: site.label,
          domain: site.domain,
          primary,
          failover: failoverRes,
          publicRoute,
          activeOrigin,
          haReady: primary.ok && failoverRes.ok && edgeFailoverActive,
          edgeFailoverActive,
        };
      })
    ),
  ]);

  const tunnels = db
    .select()
    .from(cloudflareTunnels)
    .all()
    .map((t) => ({
      id: t.id,
      name: t.name,
      status: t.status,
      connectionsCount: t.connectionsCount,
    }));

  return {
    checkedAt: new Date().toISOString(),
    currentNode: failover.currentNode,
    clusterMode: failover.mode,
    tunnels,
    sites,
  };
}

export async function GET() {
  const data = await runFailoverDiagnostics();
  return NextResponse.json(data, {
    headers: {
      'Cache-Control': 'no-store, no-cache, max-age=0',
      'CDN-Cache-Control': 'no-store',
    },
  });
}
