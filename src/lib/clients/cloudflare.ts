export interface CloudflareZoneInput {
  id: string;
  name: string;
  status: string;
  plan: string | null;
  requests7d: number;
  cachedRequests7d: number;
  threats7d: number;
  bytes7d: number;
  uniques7d: number;
  requests24h: number;
  threats24h: number;
}

export interface CloudflareTunnelInput {
  id: string;
  name: string;
  status: string;
  connectionsCount: number;
}

export interface CloudflareFetchResult {
  configured: boolean;
  zones: CloudflareZoneInput[];
  tunnels: CloudflareTunnelInput[];
  warnings: string[];
}

interface CfAccount {
  id: string;
  name?: string;
}

interface CfZone {
  id: string;
  name: string;
  status: string;
  plan?: { name?: string };
}

interface CfTunnel {
  id: string;
  name: string;
  status: string;
  connections?: unknown[];
}

interface CfGqlDay {
  dimensions?: { date?: string };
  sum?: {
    requests?: number;
    cachedRequests?: number;
    threats?: number;
    bytes?: number;
  };
  uniq?: { uniques?: number };
}

async function cfGet<T>(url: string, token: string): Promise<T> {
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status}${txt ? ` — ${txt.slice(0, 120)}` : ''}`);
  }
  return (await res.json()) as T;
}

async function fetchZoneAnalytics7d(
  zoneId: string,
  token: string,
  sinceDate: string,
  todayDate: string,
  yesterdayDate: string
): Promise<{
  requests7d: number;
  cachedRequests7d: number;
  threats7d: number;
  bytes7d: number;
  uniques7d: number;
  requests24h: number;
  threats24h: number;
}> {
  const query = `query($zoneTag: String!, $since: Date!) {
    viewer {
      zones(filter: { zoneTag: $zoneTag }) {
        httpRequests1dGroups(limit: 10, filter: { date_geq: $since }) {
          dimensions { date }
          sum { requests cachedRequests threats bytes }
          uniq { uniques }
        }
      }
    }
  }`;

  const res = await fetch('https://api.cloudflare.com/client/v4/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables: { zoneTag: zoneId, since: sinceDate } }),
    cache: 'no-store',
    signal: AbortSignal.timeout(10000),
  });

  if (!res.ok) {
    return {
      requests7d: 0,
      cachedRequests7d: 0,
      threats7d: 0,
      bytes7d: 0,
      uniques7d: 0,
      requests24h: 0,
      threats24h: 0,
    };
  }

  const json = (await res.json().catch(() => null)) as {
    data?: { viewer?: { zones?: Array<{ httpRequests1dGroups?: CfGqlDay[] }> } };
  } | null;

  const days = json?.data?.viewer?.zones?.[0]?.httpRequests1dGroups ?? [];
  let requests7d = 0;
  let cachedRequests7d = 0;
  let threats7d = 0;
  let bytes7d = 0;
  let uniques7d = 0;
  let requests24h = 0;
  let threats24h = 0;

  for (const d of days) {
    const req = d.sum?.requests ?? 0;
    const cached = d.sum?.cachedRequests ?? 0;
    const threats = d.sum?.threats ?? 0;
    const bytes = d.sum?.bytes ?? 0;
    const uniq = d.uniq?.uniques ?? 0;
    requests7d += req;
    cachedRequests7d += cached;
    threats7d += threats;
    bytes7d += bytes;
    uniques7d += uniq;

    const dateStr = d.dimensions?.date ?? '';
    if (dateStr === todayDate || dateStr === yesterdayDate) {
      requests24h += req;
      threats24h += threats;
    }
  }

  return {
    requests7d,
    cachedRequests7d,
    threats7d,
    bytes7d,
    uniques7d,
    requests24h,
    threats24h,
  };
}

export async function fetchCloudflareData(): Promise<CloudflareFetchResult> {
  const token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!token) {
    return { configured: false, zones: [], tunnels: [], warnings: [] };
  }

  const warnings: string[] = [];
  const tunnels: CloudflareTunnelInput[] = [];
  const zones: CloudflareZoneInput[] = [];

  const [accsRes, zonesRes] = await Promise.allSettled([
    cfGet<{ result?: CfAccount[] }>(
      'https://api.cloudflare.com/client/v4/accounts',
      token
    ),
    cfGet<{ result?: CfZone[] }>(
      'https://api.cloudflare.com/client/v4/zones?per_page=50',
      token
    ),
  ]);

  const accountId =
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() ||
    (accsRes.status === 'fulfilled' ? accsRes.value.result?.[0]?.id : undefined);

  if (accountId) {
    try {
      const tunJson = await cfGet<{ result?: CfTunnel[] }>(
        `https://api.cloudflare.com/client/v4/accounts/${accountId}/cfd_tunnel?is_deleted=false`,
        token
      );
      for (const t of tunJson.result ?? []) {
        tunnels.push({
          id: t.id,
          name: t.name,
          status: t.status || 'unknown',
          connectionsCount: Array.isArray(t.connections) ? t.connections.length : 0,
        });
      }
    } catch (err) {
      warnings.push(
        `Cloudflare tunnels: ${err instanceof Error ? err.message : String(err)}`
      );
    }
  }

  if (zonesRes.status === 'fulfilled') {
    const rawZones = zonesRes.value.result ?? [];
    const now = Date.now();
    const sinceDate = new Date(now - 6 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const todayDate = new Date(now).toISOString().slice(0, 10);
    const yesterdayDate = new Date(now - 24 * 3600 * 1000).toISOString().slice(0, 10);

    const analytics = await Promise.all(
      rawZones.map(async (z) => {
        try {
          const stats = await fetchZoneAnalytics7d(
            z.id,
            token,
            sinceDate,
            todayDate,
            yesterdayDate
          );
          return { z, stats };
        } catch {
          return {
            z,
            stats: {
              requests7d: 0,
              cachedRequests7d: 0,
              threats7d: 0,
              bytes7d: 0,
              uniques7d: 0,
              requests24h: 0,
              threats24h: 0,
            },
          };
        }
      })
    );

    for (const { z, stats } of analytics) {
      zones.push({
        id: z.id,
        name: z.name.toLowerCase(),
        status: z.status || 'active',
        plan: z.plan?.name ?? null,
        ...stats,
      });
    }
  } else {
    warnings.push(`Cloudflare zones: ${zonesRes.reason}`);
  }

  return { configured: true, zones, tunnels, warnings };
}
