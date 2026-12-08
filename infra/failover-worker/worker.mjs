/**
 * Multi-Domain Active-Passive Cloudflare Failover Worker (v2.4)
 *
 * Routes public traffic to Primary Cloud VPS origin and transparently fails over
 * to the Mac mini standby origin (via Cloudflare Tunnel) when Primary returns a
 * network error, timeout, or 502/503/504/52x origin failure.
 *
 * Features:
 * - Canonical 301/308 SEO redirects at the Cloudflare Edge (0% duplicate content, <5ms)
 * - Per-host 30s edge cooldown cache so sub-requests fail over in ~30ms during VPS outages
 * - Safe Location header rewriting back to the public origin
 * - Diagnostics endpoint on every routed host:
 *     GET /_failover/status              -> Styled HTML status view in browsers, JSON for APIs
 *     GET /_failover/status?format=json  -> Always JSON
 *     GET /_failover/status?all=1        -> Probes all configured HA domains at once
 */

const FAILOVER_STATUS_CODES = new Set([
  502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530,
]);
const COOLDOWN_SECONDS = 30;
const PRIMARY_TIMEOUT_MS = 5000;
const SYNC_TIMEOUT_MS = 25000;
const FAILOVER_TIMEOUT_MS = 15000;
const HEALTH_TIMEOUT_MS = 3000;

/**
 * Hostname -> Primary (Cloud VPS) & Failover (Mac mini Tunnel) origin map.
 */
const ROUTES = {
  'pulse.scheuber.dev': {
    label: 'Pulse Dashboard',
    primary: 'https://pulse-vps.scheuber.dev',
    failover: 'https://pulse-mac.scheuber.dev',
    healthPath: '/api/health',
    noCache: true,
    primarySite: true,
  },
  'scheuber-it.ch': {
    label: 'Scheuber IT',
    primary: 'https://scheuberit-vps.scheuber.dev',
    failover: 'https://scheuberit-mac.scheuber.dev',
    healthPath: '/',
    primarySite: true,
  },
  'www.scheuber-it.ch': {
    label: 'Scheuber IT (www)',
    primary: 'https://scheuberit-vps.scheuber.dev',
    failover: 'https://scheuberit-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://scheuber-it.ch',
  },
  'physiotherapie-alkevanleeuwen.ch': {
    label: 'Physiotherapie Alke van Leeuwen',
    primary: 'https://alkevanleeuwen-vps.scheuber.dev',
    failover: 'https://alkevanleeuwen-mac.scheuber.dev',
    healthPath: '/',
    primarySite: true,
  },
  'www.physiotherapie-alkevanleeuwen.ch': {
    label: 'Physiotherapie Alke van Leeuwen (www)',
    primary: 'https://alkevanleeuwen-vps.scheuber.dev',
    failover: 'https://alkevanleeuwen-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://physiotherapie-alkevanleeuwen.ch',
  },
  'volleymutschellen.ch': {
    label: 'Volley Mutschellen',
    primary: 'https://volleymutschellen-vps.scheuber.dev',
    failover: 'https://volleymutschellen-mac.scheuber.dev',
    healthPath: '/',
    primarySite: true,
  },
  'www.volleymutschellen.ch': {
    label: 'Volley Mutschellen (www)',
    primary: 'https://volleymutschellen-vps.scheuber.dev',
    failover: 'https://volleymutschellen-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://volleymutschellen.ch',
  },
  'bridgy-plugin.ch': {
    label: 'Bridgy Plugin',
    primary: 'https://bridgy-vps.scheuber.dev',
    failover: 'https://bridgy-mac.scheuber.dev',
    healthPath: '/',
    primarySite: true,
  },
  'www.bridgy-plugin.ch': {
    label: 'Bridgy Plugin (www)',
    primary: 'https://bridgy-vps.scheuber.dev',
    failover: 'https://bridgy-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://bridgy-plugin.ch',
  },
  'privattools.ch': {
    label: 'PrivatTools',
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
    primarySite: true,
  },
  'www.privattools.ch': {
    label: 'PrivatTools (www)',
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://privattools.ch',
  },
  'privattools.com': {
    label: 'PrivatTools (.com)',
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://privattools.ch',
  },
  'www.privattools.com': {
    label: 'PrivatTools (.com www)',
    primary: 'https://privattools-vps.scheuber.dev',
    failover: 'https://privattools-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://privattools.ch',
  },
  'www.feuerwerkszauber.ch': {
    label: 'Feuerwerkszauber',
    primary: 'https://feuerwerkszauber-vps.scheuber.dev',
    failover: 'https://feuerwerkszauber-mac.scheuber.dev',
    healthPath: '/',
    primarySite: true,
  },
  'feuerwerkszauber.ch': {
    label: 'Feuerwerkszauber (apex)',
    primary: 'https://feuerwerkszauber-vps.scheuber.dev',
    failover: 'https://feuerwerkszauber-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://www.feuerwerkszauber.ch',
  },
  'feuerwerkzauber.ch': {
    label: 'Feuerwerkzauber (alias)',
    primary: 'https://feuerwerkszauber-vps.scheuber.dev',
    failover: 'https://feuerwerkszauber-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://www.feuerwerkszauber.ch',
  },
  'www.feuerwerkzauber.ch': {
    label: 'Feuerwerkzauber (alias www)',
    primary: 'https://feuerwerkszauber-vps.scheuber.dev',
    failover: 'https://feuerwerkszauber-mac.scheuber.dev',
    healthPath: '/',
    redirectTo: 'https://www.feuerwerkszauber.ch',
  },
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function probeOrigin(origin, healthPath, label) {
  const started = Date.now();
  try {
    const probeUrl = new URL(healthPath, origin);
    probeUrl.searchParams.set('_cb', String(Date.now()));
    const res = await fetch(probeUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        Accept: 'application/json, text/html;q=0.9',
        'Cache-Control': 'no-cache',
        'User-Agent': 'pulse-failover-probe/2.2',
      },
      cf: { cacheTtl: 0, cacheEverything: false },
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    const latencyMs = Date.now() - started;
    let payload = null;
    const ct = res.headers.get('content-type') || '';
    if (ct.includes('application/json')) {
      payload = await res.json().catch(() => null);
    } else {
      try {
        await res.body?.cancel();
      } catch {
        // ignore
      }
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

function renderDiagnosticsHtml(report) {
  const isNormal = report.active === 'vps-primary';
  const isFailover = report.active === 'mac-mini-failover';
  const accent = isNormal ? '#10b981' : isFailover ? '#f59e0b' : '#f43f5e';
  const statusTitle = isNormal
    ? 'Normal — Cloud VPS Primary'
    : isFailover
      ? 'Failover Active — Serving from Mac mini'
      : 'Both Origins Unreachable';

  const cardHtml = (title, role, node, isActive) => {
    const dot = node.ok ? '#10b981' : '#f43f5e';
    const badge = isActive
      ? `<span class="pill active">Active</span>`
      : node.ok
        ? `<span class="pill ok">Standby Ready</span>`
        : `<span class="pill err">Offline</span>`;
    const dbLine = node.payload?.database
      ? `<div class="kv"><span>Database</span><strong>${escapeHtml(node.payload.database)}${node.payload.latencyMs !== undefined ? ` (${escapeHtml(node.payload.latencyMs)}ms)` : ''}</strong></div>`
      : '';
    const errLine = node.error
      ? `<div class="err-box">${escapeHtml(node.error)}</div>`
      : '';
    return `
      <section class="card ${isActive ? 'card-active' : ''}">
        <div class="card-head">
          <div class="title-row">
            <span class="dot" style="background:${dot}"></span>
            <h2>${escapeHtml(title)}</h2>
            <span class="role">${escapeHtml(role)}</span>
          </div>
          ${badge}
        </div>
        <div class="meta-url"><a href="${escapeHtml(node.origin)}" target="_blank" rel="noopener">${escapeHtml(node.origin)}</a></div>
        <div class="grid">
          <div class="kv"><span>HTTP</span><strong>${node.httpStatus ?? '—'}</strong></div>
          <div class="kv"><span>Latency</span><strong>${node.latencyMs} ms</strong></div>
          ${dbLine}
        </div>
        ${errLine}
      </section>`;
  };

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="color-scheme" content="light dark" />
  <title>Failover Diagnostics · ${escapeHtml(report.host)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: light-dark(#f4f6fa, #090a0f);
      --card: light-dark(#ffffff, #12141c);
      --inset: light-dark(#f1f4f8, #0c0e14);
      --border: light-dark(#e2e6ef, #252836);
      --ink: light-dark(#0f172a, #f4f4f6);
      --muted: light-dark(#64748b, #8b90a3);
      --accent: ${accent};
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--ink);
      min-height: 100dvh;
      padding: 24px 16px 40px;
    }
    .wrap { max-width: 760px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }
    .top {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      padding: 18px 20px; border-radius: 14px; background: var(--card); border: 1px solid var(--border);
      box-shadow: 0 8px 24px -12px rgba(15,23,42,0.14);
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .pulse-ring {
      width: 14px; height: 14px; border-radius: 999px; background: var(--accent);
      box-shadow: 0 0 0 5px color-mix(in oklab, var(--accent) 22%, transparent);
    }
    h1 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -0.01em; }
    .sub { margin: 3px 0 0; font-size: 12px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .btn {
      display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border-radius: 8px;
      border: 1px solid var(--border); background: var(--inset); color: var(--ink);
      text-decoration: none; font-size: 12px; font-weight: 500; cursor: pointer;
    }
    .btn:hover { border-color: var(--accent); }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 14px; }
    .card {
      padding: 16px 18px; border-radius: 14px; background: var(--card); border: 1px solid var(--border);
      display: flex; flex-direction: column; gap: 10px;
    }
    .card-active { border-color: color-mix(in oklab, var(--accent) 55%, var(--border)); }
    .card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .title-row { display: flex; align-items: center; gap: 8px; }
    .dot { width: 9px; height: 9px; border-radius: 999px; flex-shrink: 0; }
    h2 { margin: 0; font-size: 14px; font-weight: 600; }
    .role {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; text-transform: uppercase;
      padding: 2px 6px; border-radius: 5px; background: var(--inset); color: var(--muted);
    }
    .pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10px; font-weight: 600;
      padding: 3px 8px; border-radius: 999px;
    }
    .pill.active { background: color-mix(in oklab, var(--accent) 16%, transparent); color: var(--accent); border: 1px solid color-mix(in oklab, var(--accent) 38%, transparent); }
    .pill.ok { background: rgba(16,185,129,0.12); color: #10b981; border: 1px solid rgba(16,185,129,0.3); }
    .pill.err { background: rgba(244,63,94,0.12); color: #f43f5e; border: 1px solid rgba(244,63,94,0.3); }
    .meta-url { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; color: var(--muted); }
    .meta-url a { color: inherit; text-decoration: none; }
    .meta-url a:hover { text-decoration: underline; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .kv {
      padding: 8px 10px; border-radius: 8px; background: var(--inset); border: 1px solid var(--border);
      display: flex; flex-direction: column; gap: 2px;
    }
    .kv span { font-size: 10px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .kv strong { font-size: 13px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .err-box {
      padding: 8px 10px; border-radius: 8px; background: rgba(244,63,94,0.1); border: 1px solid rgba(244,63,94,0.28);
      color: #f43f5e; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 11px; word-break: break-word;
    }
    details {
      border-radius: 12px; background: var(--card); border: 1px solid var(--border); overflow: hidden;
    }
    summary {
      padding: 11px 16px; cursor: pointer; font-size: 12px; font-weight: 500; color: var(--muted);
      list-style: none; display: flex; justify-content: space-between; align-items: center;
    }
    pre {
      margin: 0; padding: 14px 16px; border-top: 1px solid var(--border); background: var(--inset);
      font-size: 11px; line-height: 1.5; overflow: auto;
    }
    .foot { text-align: center; font-size: 11px; color: var(--muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="top">
      <div class="brand">
        <span class="pulse-ring" aria-hidden="true"></span>
        <div>
          <h1>${escapeHtml(statusTitle)}</h1>
          <p class="sub">${escapeHtml(report.host)} · Edge Cooldown: ${report.inCooldown ? 'Active (30s)' : 'Idle'}</p>
        </div>
      </div>
      <div class="actions">
        <a class="btn" href="https://pulse.scheuber.dev/failover">Full Pulse Diagnostics</a>
        <a class="btn" href="/_failover/status">Re-check</a>
        <a class="btn" href="/_failover/status?format=json">Raw JSON</a>
      </div>
    </header>

    <div class="cards">
      ${cardHtml('Cloud VPS', 'Primary', report.primary, report.active === 'vps-primary')}
      ${cardHtml('Mac mini', 'Failover', report.failover, report.active === 'mac-mini-failover')}
    </div>

    <details>
      <summary><span>Raw Diagnostic Payload (JSON)</span><span>Checked ${escapeHtml(report.checkedAt)}</span></summary>
      <pre>${escapeHtml(JSON.stringify(report, null, 2))}</pre>
    </details>

    <p class="foot">Cloudflare Active-Passive Edge Failover · pulse-failover v2.4</p>
  </main>
</body>
</html>`;
}

function buildUpstreamHeaders(request, publicHost, failoverActive) {
  const headers = new Headers(request.headers);
  headers.set('X-Forwarded-Proto', 'https');
  headers.set('X-Forwarded-Host', publicHost);
  headers.set('X-Pulse-Proto', 'https');
  headers.set('X-Pulse-Public-Host', publicHost);
  headers.set('X-Pulse-Failover-Active', failoverActive ? 'true' : 'false');
  headers.delete('host');
  headers.delete('cf-connecting-ip');
  headers.delete('cf-ipcountry');
  headers.delete('cf-ray');
  headers.delete('cf-visitor');
  return headers;
}

function rewriteResponse(upstream, originBase, originLabel, publicOrigin, failoverActive) {
  const headers = new Headers(upstream.headers);
  const location = headers.get('location');
  if (location && location.startsWith(originBase)) {
    headers.set('location', publicOrigin + location.slice(originBase.length));
  }
  headers.set('X-Pulse-Origin', originLabel);
  headers.set('X-Pulse-Failover', failoverActive ? 'active' : 'standby');
  headers.set('X-Pulse-Failover-Active', failoverActive ? 'true' : 'false');
  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers,
  });
}

async function tryOrigin(
  request,
  bodyBuffer,
  url,
  originBase,
  originLabel,
  publicHost,
  publicOrigin,
  failoverActive,
  noCache
) {
  const targetUrl = new URL(url.pathname + url.search, originBase);
  const timeoutMs = url.pathname.startsWith('/api/sync')
    ? SYNC_TIMEOUT_MS
    : failoverActive
      ? FAILOVER_TIMEOUT_MS
      : PRIMARY_TIMEOUT_MS;
  const method = request.method;
  const hasBody = method !== 'GET' && method !== 'HEAD';
  const bypassCache =
    Boolean(noCache) || hasBody || url.pathname.startsWith('/api/');

  const init = {
    method,
    headers: buildUpstreamHeaders(request, publicHost, failoverActive),
    body: hasBody ? bodyBuffer : undefined,
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  };
  if (bypassCache) {
    init.cf = { cacheTtl: 0, cacheEverything: false };
  }

  const upstream = await fetch(targetUrl.toString(), init);
  if (FAILOVER_STATUS_CODES.has(upstream.status)) {
    try {
      await upstream.body?.cancel();
    } catch {
      // ignore
    }
    throw new Error(`Upstream ${originLabel} returned HTTP ${upstream.status}`);
  }

  return rewriteResponse(
    upstream,
    originBase,
    originLabel,
    publicOrigin,
    failoverActive
  );
}

const worker = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();
    const route = ROUTES[host] ??
      (env?.PRIMARY_ORIGIN && env?.FAILOVER_ORIGIN
        ? {
            label: host,
            primary: env.PRIMARY_ORIGIN,
            failover: env.FAILOVER_ORIGIN,
            healthPath: '/api/health',
            noCache: true,
          }
        : null);

    if (!route) {
      return new Response(`Unknown failover route for host: ${host}`, {
        status: 404,
      });
    }

    const publicOrigin = `https://${host}`;
    const cache = caches.default;
    const cooldownReq = new Request(
      `https://pulse-failover.internal/cooldown/${encodeURIComponent(host)}`
    );
    const inCooldown = Boolean(await cache.match(cooldownReq));

    // Diagnostics endpoint: HTML in browsers, JSON for APIs / ?format=json
    if (url.pathname === '/_failover/status') {
      const wantsJson =
        url.searchParams.get('format') === 'json' ||
        !(request.headers.get('accept') || '').includes('text/html');

      if (url.searchParams.get('all') === '1') {
        const primaryRoutes = Object.entries(ROUTES).filter(
          ([, cfg]) => cfg.primarySite
        );
        const sites = await Promise.all(
          primaryRoutes.map(async ([domain, cfg]) => {
            const [primary, failover] = await Promise.all([
              probeOrigin(cfg.primary, cfg.healthPath, 'vps-primary'),
              probeOrigin(cfg.failover, cfg.healthPath, 'mac-mini-failover'),
            ]);
            return {
              host: domain,
              label: cfg.label,
              active: primary.ok
                ? 'vps-primary'
                : failover.ok
                  ? 'mac-mini-failover'
                  : 'unavailable',
              primary,
              failover,
            };
          })
        );
        return Response.json(
          { sites, checkedAt: new Date().toISOString() },
          {
            headers: {
              'Cache-Control': 'no-store, no-cache, max-age=0',
              'CDN-Cache-Control': 'no-store',
            },
          }
        );
      }

      const [primary, failover] = await Promise.all([
        probeOrigin(route.primary, route.healthPath, 'vps-primary'),
        probeOrigin(route.failover, route.healthPath, 'mac-mini-failover'),
      ]);
      const report = {
        host,
        label: route.label,
        active: primary.ok
          ? 'vps-primary'
          : failover.ok
            ? 'mac-mini-failover'
            : 'unavailable',
        inCooldown,
        primary,
        failover,
        checkedAt: new Date().toISOString(),
      };
      const httpStatus = primary.ok || failover.ok ? 200 : 503;

      if (!wantsJson) {
        return new Response(renderDiagnosticsHtml(report), {
          status: httpStatus,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store, no-cache, max-age=0',
            'CDN-Cache-Control': 'no-store',
          },
        });
      }

      return Response.json(report, {
        status: httpStatus,
        headers: {
          'Cache-Control': 'no-store, no-cache, max-age=0',
          'CDN-Cache-Control': 'no-store',
        },
      });
    }

    // Canonical SEO 301/308 redirect directly at the Cloudflare Edge (preserves path + query)
    if (route.redirectTo) {
      const target = `${route.redirectTo}${url.pathname}${url.search}`;
      const status =
        request.method === 'GET' || request.method === 'HEAD' ? 301 : 308;
      return new Response(null, {
        status,
        headers: {
          Location: target,
          'Cache-Control': 'public, max-age=3600',
          'X-Pulse-Origin': 'edge-redirect',
          'X-Pulse-Failover': 'standby',
          'X-Pulse-Failover-Active': 'false',
        },
      });
    }

    let bodyBuffer;
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      bodyBuffer = await request.arrayBuffer();
    }

    if (!inCooldown) {
      try {
        return await tryOrigin(
          request,
          bodyBuffer,
          url,
          route.primary,
          'vps-primary',
          host,
          publicOrigin,
          false,
          route.noCache
        );
      } catch (primaryErr) {
        console.warn(
          JSON.stringify({
            event: 'primary_failed',
            host,
            path: url.pathname,
            error: String(primaryErr),
          })
        );
        ctx.waitUntil(
          cache.put(
            cooldownReq,
            new Response('1', {
              headers: { 'Cache-Control': `max-age=${COOLDOWN_SECONDS}` },
            })
          )
        );
        try {
          return await tryOrigin(
            request,
            bodyBuffer,
            url,
            route.failover,
            'mac-mini-failover',
            host,
            publicOrigin,
            true,
            route.noCache
          );
        } catch (failoverErr) {
          console.error(
            JSON.stringify({
              event: 'both_origins_failed',
              host,
              primaryError: String(primaryErr),
              failoverError: String(failoverErr),
            })
          );
          return Response.json(
            {
              status: 'unavailable',
              host,
              message:
                'Both Primary Cloud VPS and Mac mini Failover origins are currently unreachable.',
              primary: { origin: route.primary, error: String(primaryErr) },
              failover: { origin: route.failover, error: String(failoverErr) },
            },
            { status: 503, headers: { 'Cache-Control': 'no-store' } }
          );
        }
      }
    }

    // Primary in 30s cooldown: serve directly from Mac mini; if that fails too, retry Primary
    try {
      return await tryOrigin(
        request,
        bodyBuffer,
        url,
        route.failover,
        'mac-mini-failover',
        host,
        publicOrigin,
        true,
        route.noCache
      );
    } catch (failoverErr) {
      try {
        return await tryOrigin(
          request,
          bodyBuffer,
          url,
          route.primary,
          'vps-primary',
          host,
          publicOrigin,
          false,
          route.noCache
        );
      } catch (primaryErr) {
        return Response.json(
          {
            status: 'unavailable',
            host,
            message:
              'Both Mac mini Failover and Primary Cloud VPS origins are currently unreachable.',
            primary: { origin: route.primary, error: String(primaryErr) },
            failover: { origin: route.failover, error: String(failoverErr) },
          },
          { status: 503, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    }
  },
};

export default worker;
