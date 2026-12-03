export interface ResponseTimePoint {
  datetime: number;
  value: number;
}

export interface UptimeMonitorSyncInput {
  id: string;
  friendlyName: string;
  url: string;
  status: number;
  statusLabel: 'up' | 'down' | 'seems_down' | 'paused' | 'unknown';
  uptime24h: number;
  uptime7d: number;
  uptime30d: number;
  uptime90d: number;
  uptime365d: number;
  uptimeAllTime: number;
  avgResponseTimeMs: number | null;
  responseTimes: ResponseTimePoint[];
  isMock: boolean;
}

export interface UptimeFetchResult {
  monitors: UptimeMonitorSyncInput[];
  isMock: boolean;
  warnings: string[];
}

interface RawUptimeRobotMonitor {
  id: number | string;
  friendly_name?: string;
  url?: string;
  status?: number;
  custom_uptime_ratio?: string;
  custom_uptime_ratios?: string;
  all_time_uptime_ratio?: string | number;
  average_response_time?: string | number;
  response_times?: Array<{ datetime: number; value: number }>;
}

interface RawUptimeRobotResponse {
  stat?: string;
  error?: { type?: string; message?: string };
  pagination?: { offset: number; limit: number; total: number };
  monitors?: RawUptimeRobotMonitor[];
}

function mapStatusCode(code: number): UptimeMonitorSyncInput['statusLabel'] {
  switch (code) {
    case 2:
      return 'up';
    case 8:
      return 'seems_down';
    case 9:
      return 'down';
    case 0:
      return 'paused';
    default:
      return 'unknown';
  }
}

function roundRatio(raw: unknown): number {
  const n = Number.parseFloat(String(raw ?? ''));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function parseRatios(raw?: string): [number, number, number, number, number] {
  if (!raw) return [0, 0, 0, 0, 0];
  const parts = raw.split('-');
  return [
    roundRatio(parts[0]),
    roundRatio(parts[1]),
    roundRatio(parts[2]),
    roundRatio(parts[3]),
    roundRatio(parts[4]),
  ];
}

function buildMockSeries(baseMs: number, jitterMs: number): ResponseTimePoint[] {
  const nowSec = Math.floor(Date.now() / 1000);
  const points: ResponseTimePoint[] = [];
  for (let i = 23; i >= 0; i--) {
    const wave = Math.sin(i * 0.65) * jitterMs * 0.55;
    const spike = i === 6 ? jitterMs * 0.8 : 0;
    points.push({
      datetime: nowSec - i * 3600,
      value: Math.max(15, Math.round(baseMs + wave + spike)),
    });
  }
  return points;
}

function generateMockUptimeData(): UptimeFetchResult {
  const monitors: UptimeMonitorSyncInput[] = [
    {
      id: 'mock-ur-1',
      friendlyName: 'Pulse Ops (Cloudflare Failover)',
      url: 'https://ops.pulse-ops.dev/api/health',
      status: 2,
      statusLabel: 'up',
      uptime24h: 100,
      uptime7d: 99.99,
      uptime30d: 99.97,
      uptime90d: 99.96,
      uptime365d: 99.94,
      uptimeAllTime: 99.95,
      avgResponseTimeMs: 64,
      responseTimes: buildMockSeries(64, 18),
      isMock: true,
    },
    {
      id: 'mock-ur-2',
      friendlyName: 'Indie SaaS Production',
      url: 'https://indie-saas.io',
      status: 2,
      statusLabel: 'up',
      uptime24h: 100,
      uptime7d: 99.95,
      uptime30d: 99.92,
      uptime90d: 99.89,
      uptime365d: 99.91,
      uptimeAllTime: 99.92,
      avgResponseTimeMs: 118,
      responseTimes: buildMockSeries(118, 32),
      isMock: true,
    },
    {
      id: 'mock-ur-3',
      friendlyName: 'DevTools Kit Docs',
      url: 'https://docs.devtools-kit.org',
      status: 2,
      statusLabel: 'up',
      uptime24h: 100,
      uptime7d: 100,
      uptime30d: 99.98,
      uptime90d: 99.97,
      uptime365d: 99.99,
      uptimeAllTime: 99.99,
      avgResponseTimeMs: 49,
      responseTimes: buildMockSeries(49, 12),
      isMock: true,
    },
    {
      id: 'mock-ur-4',
      friendlyName: 'Umami Analytics',
      url: 'https://analytics.pulse-ops.dev',
      status: 2,
      statusLabel: 'up',
      uptime24h: 99.85,
      uptime7d: 99.82,
      uptime30d: 99.74,
      uptime90d: 99.79,
      uptime365d: 99.83,
      uptimeAllTime: 99.84,
      avgResponseTimeMs: 182,
      responseTimes: buildMockSeries(182, 48),
      isMock: true,
    },
    {
      id: 'mock-ur-5',
      friendlyName: 'n8n Automations Webhook',
      url: 'https://n8n.pulse-ops.dev/healthz',
      status: 8,
      statusLabel: 'seems_down',
      uptime24h: 97.4,
      uptime7d: 99.12,
      uptime30d: 99.45,
      uptime90d: 99.61,
      uptime365d: 99.72,
      uptimeAllTime: 99.74,
      avgResponseTimeMs: 412,
      responseTimes: buildMockSeries(412, 95),
      isMock: true,
    },
    {
      id: 'mock-ur-6',
      friendlyName: 'Mac mini Failover Tunnel',
      url: 'https://ops-failover.pulse-ops.dev/api/health',
      status: 2,
      statusLabel: 'up',
      uptime24h: 100,
      uptime7d: 99.96,
      uptime30d: 99.89,
      uptime90d: 99.88,
      uptime365d: 99.9,
      uptimeAllTime: 99.91,
      avgResponseTimeMs: 92,
      responseTimes: buildMockSeries(92, 24),
      isMock: true,
    },
  ];

  return {
    monitors,
    isMock: true,
    warnings: ['UPTIMEROBOT_API_KEY is not configured — using local mock data.'],
  };
}

export async function fetchUptimeRobotData(): Promise<UptimeFetchResult> {
  const apiKey = process.env.UPTIMEROBOT_API_KEY?.trim();
  if (!apiKey) {
    return generateMockUptimeData();
  }

  const monitors: UptimeMonitorSyncInput[] = [];
  const limit = 50;
  let offset = 0;
  let total = Infinity;

  while (offset < total) {
    const params = new URLSearchParams({
      api_key: apiKey,
      format: 'json',
      custom_uptime_ratios: '1-7-30-90-365',
      all_time_uptime_ratio: '1',
      response_times: '1',
      response_times_limit: '24',
      limit: String(limit),
      offset: String(offset),
    });

    const response = await fetch('https://api.uptimerobot.com/v2/getMonitors', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Cache-Control': 'no-cache',
      },
      body: params.toString(),
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    });

    if (!response.ok) {
      throw new Error(`UptimeRobot API HTTP ${response.status} ${response.statusText}`);
    }

    const payload = (await response.json()) as RawUptimeRobotResponse;
    if (payload.stat !== 'ok') {
      throw new Error(
        `UptimeRobot API error: ${payload.error?.message ?? payload.error?.type ?? 'Unknown error'}`
      );
    }

    const batch = payload.monitors ?? [];
    for (const m of batch) {
      const code = typeof m.status === 'number' ? m.status : -1;
      const [uptime24h, uptime7d, uptime30d, uptime90d, uptime365d] = parseRatios(
        m.custom_uptime_ratio ?? m.custom_uptime_ratios
      );
      const uptimeAllTime = roundRatio(m.all_time_uptime_ratio);

      const responseTimes = (m.response_times ?? [])
        .filter(
          (pt) => typeof pt.datetime === 'number' && typeof pt.value === 'number'
        )
        .sort((a, b) => a.datetime - b.datetime);

      let avgMs: number | null = null;
      if (responseTimes.length > 0) {
        const sum = responseTimes.reduce((acc, pt) => acc + pt.value, 0);
        avgMs = Math.round(sum / responseTimes.length);
      } else if (m.average_response_time !== undefined) {
        const parsedAvg = Number.parseFloat(String(m.average_response_time));
        if (Number.isFinite(parsedAvg)) {
          avgMs = Math.round(parsedAvg);
        }
      }

      monitors.push({
        id: String(m.id),
        friendlyName: m.friendly_name?.trim() || `Monitor ${m.id}`,
        url: m.url?.trim() || '',
        status: code,
        statusLabel: mapStatusCode(code),
        uptime24h,
        uptime7d,
        uptime30d,
        uptime90d,
        uptime365d,
        uptimeAllTime,
        avgResponseTimeMs: avgMs,
        responseTimes,
        isMock: false,
      });
    }

    total = payload.pagination?.total ?? batch.length;
    offset += limit;
    if (batch.length < limit) break;
  }

  return { monitors, isMock: false, warnings: [] };
}
