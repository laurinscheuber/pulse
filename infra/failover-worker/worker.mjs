/**
 * Multi-Domain Active-Passive Cloudflare Failover Worker
 *
 * Routes public traffic to Primary Cloud VPS origin and transparently fails over
 * to the Mac mini standby origin (via Cloudflare Tunnel) when Primary returns a
 * network error, timeout, or 502/503/504/52x origin failure.
 *
 * Diagnostics endpoint on every routed host: GET /_failover/status
 */

const FAILOVER_STATUS_CODES = new Set([
  502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530,
]);
const PRIMARY_TIMEOUT_MS = 4500;
const HEALTH_TIMEOUT_MS = 2500;

/**
 * Hostname -> Primary (Cloud VPS) & Failover (Mac mini Tunnel) origin map.
 * Add or remove domains here without deploying separate Workers.
 */
const ROUTES = {
  'pulse.scheuber.dev': {
    primary: 'https://pulse-vps.scheuber.dev',
    failover: 'https://pulse-mac.scheuber.dev',
    healthPath: '/api/health',
    noCache: true,
  },
  'privattools.ch': {
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
  },
  'www.privattools.ch': {
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
  },
  'privattools.com': {
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
  },
  'www.privattools.com': {
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
  },
  'physiotherapie-alkevanleeuwen.ch': {
    primary: 'https://alkevanleeuwen-vps.scheuber.dev',
    failover: 'https://alkevanleeuwen-mac.scheuber.dev',
    healthPath: '/',
  },
  'www.physiotherapie-alkevanleeuwen.ch': {
    primary: 'https://alkevanleeuwen-vps.scheuber.dev',
    failover: 'https://alkevanleeuwen-mac.scheuber.dev',
    healthPath: '/',
  },
  'feuerwerkszauber.ch': {
    primary: 'https://feuerwerkszauber-vps.scheuber.dev',
    failover: 'https://feuerwerkszauber-mac.scheuber.dev',
    healthPath: '/',
  },
  'www.feuerwerkszauber.ch': {
    primary: 'https://feuerwerkszauber-vps.scheuber.dev',
    failover: 'https://feuerwerkszauber-mac.scheuber.dev',
    healthPath: '/',
  },
  'scheuber-it.ch': {
    primary: 'https://scheuberit-vps.scheuber.dev',
    failover: 'https://scheuberit-mac.scheuber.dev',
    healthPath: '/',
  },
  'www.scheuber-it.ch': {
    primary: 'https://scheuberit-vps.scheuber.dev',
    failover: 'https://scheuberit-mac.scheuber.dev',
    healthPath: '/',
  },
  'volleymutschellen.ch': {
    primary: 'https://volleymutschellen-vps.scheuber.dev',
    failover: 'https://volleymutschellen-mac.scheuber.dev',
    healthPath: '/',
  },
  'www.volleymutschellen.ch': {
    primary: 'https://volleymutschellen-vps.scheuber.dev',
    failover: 'https://volleymutschellen-mac.scheuber.dev',
    healthPath: '/',
  },
  'bridgy-plugin.ch': {
    primary: 'https://bridgy-vps.scheuber.dev',
    failover: 'https://bridgy-mac.scheuber.dev',
    healthPath: '/',
  },
  'www.bridgy-plugin.ch': {
    primary: 'https://bridgy-vps.scheuber.dev',
    failover: 'https://bridgy-mac.scheuber.dev',
    healthPath: '/',
  },
};

async function probeOrigin(origin, healthPath, label) {
  const started = Date.now();
  try {
    const probeUrl = new URL(healthPath, origin);
    probeUrl.searchParams.set('_cb', String(Date.now()));
    const res = await fetch(probeUrl.toString(), {
      method: 'GET',
      headers: {
        Accept: 'application/json, text/html;q=0.9',
        'Cache-Control': 'no-cache',
        'User-Agent': 'pulse-failover-probe/2.1',
      },
      cf: { cacheTtl: 0, cacheEverything: false },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    let payload = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      payload = await res.json().catch(() => null);
    }
    const ok =
      res.status >= 200 &&
      res.status < 400 &&
      (!payload || payload.status === undefined || payload.status === 'ok');
    return {
      origin,
      label,
      ok,
      httpStatus: res.status,
      latencyMs,
      payload,
    };
  } catch (err) {
    return {
      origin,
      label,
      ok: false,
      httpStatus: null,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'Unreachable',
    };
  }
}

async function proxyToOrigin(
  request,
  targetOrigin,
  originalHost,
  failoverActive,
  noCache
) {
  const incomingUrl = new URL(request.url);
  const targetUrl = new URL(
    incomingUrl.pathname + incomingUrl.search,
    targetOrigin
  );

  const headers = new Headers(request.headers);
  headers.set('X-Forwarded-Host', originalHost);
  headers.set('X-Forwarded-Proto', 'https');
  headers.set('X-Pulse-Failover-Active', failoverActive ? 'true' : 'false');
  headers.delete('host');
  headers.delete('cf-connecting-ip');

  const bypassCache =
    Boolean(noCache) ||
    request.method !== 'GET' ||
    incomingUrl.pathname.startsWith('/api/');

  const init = {
    method: request.method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(failoverActive ? 15000 : PRIMARY_TIMEOUT_MS),
  };
  if (bypassCache) {
    init.cf = { cacheTtl: 0, cacheEverything: false };
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = request.clone().body;
  }

  return fetch(targetUrl.toString(), init);
}

function withOriginHeaders(response, label, failoverActive) {
  const headers = new Headers(response.headers);
  headers.set('X-Pulse-Origin', label);
  headers.set('X-Pulse-Failover-Active', failoverActive ? 'true' : 'false');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const worker = {
  async fetch(request) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const route = ROUTES[host];

    if (!route) {
      return new Response(`Unknown failover route for host: ${host}`, {
        status: 404,
      });
    }

    if (url.pathname === '/_failover/status') {
      const [primary, failover] = await Promise.all([
        probeOrigin(route.primary, route.healthPath, 'vps-primary'),
        probeOrigin(route.failover, route.healthPath, 'mac-mini-failover'),
      ]);
      return Response.json(
        {
          host,
          active: primary.ok
            ? 'vps-primary'
            : failover.ok
              ? 'mac-mini-failover'
              : 'unavailable',
          primary,
          failover,
          checkedAt: new Date().toISOString(),
        },
        {
          headers: {
            'Cache-Control': 'no-store, no-cache, max-age=0',
            'CDN-Cache-Control': 'no-store',
          },
        }
      );
    }

    try {
      const primaryRes = await proxyToOrigin(
        request,
        route.primary,
        host,
        false,
        route.noCache
      );
      if (!FAILOVER_STATUS_CODES.has(primaryRes.status)) {
        return withOriginHeaders(primaryRes, 'vps-primary', false);
      }
    } catch {
      // Fall through to Mac mini standby origin
    }

    try {
      const failoverRes = await proxyToOrigin(
        request,
        route.failover,
        host,
        true,
        route.noCache
      );
      return withOriginHeaders(failoverRes, 'mac-mini-failover', true);
    } catch (err) {
      return Response.json(
        {
          error:
            'Both Primary Cloud VPS and Mac mini Failover origins are unreachable.',
          host,
          detail: err instanceof Error ? err.message : String(err),
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }
  },
};

export default worker;
