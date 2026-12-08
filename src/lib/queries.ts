import { asc, desc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import {
  cloudflareTunnels,
  cloudflareZones,
  coolifyInstances,
  coolifyResources,
  domainDnsInfo,
  gscDailyMetrics,
  gscProperties,
  gscTopKeywords,
  gscTopPages,
  incidentEvents,
  infomaniakDomains,
  infomaniakInfra,
  sslCertificates,
  syncLogs,
  uptimeMonitors,
  type CloudflareTunnelRow,
  type CloudflareZoneRow,
  type CoolifyInstanceRow,
  type CoolifyResourceRow,
  type DomainDnsInfoRow,
  type GscDailyMetricRow,
  type GscTopKeywordRow,
  type GscTopPageRow,
  type IncidentEventRow,
  type InfomaniakDomainRow,
  type InfomaniakInfraRow,
  type SslCertificateRow,
  type SyncLogRow,
} from '@/db/schema';
import {
  getAlertChannelsConfig,
  type AlertChannelConfig,
} from '@/lib/clients/ntfy';
import { extractApexDomain } from '@/lib/clients/domain-intel';
import { runFullSync, syncDomainIntel } from '@/lib/sync';
import {
  getFailoverStatus,
  type FailoverStatusSummary,
} from '@/lib/failover';
import {
  getClusterHostMetrics,
  type ClusterHostMetrics,
} from '@/lib/host-metrics';
import type { ResponseTimePoint } from '@/lib/clients/uptimerobot';
import { formatDeltaPercent } from '@/lib/format';
import { isParkedWarmStandby } from '@/lib/fleet';

export type SeoPeriodDays = 7 | 28 | 90;

export interface GscWindowSummary {
  clicks: number;
  impressions: number;
  ctr: number;
  avgPosition: number;
  clicksDeltaPct: number | null;
  impressionsDeltaPct: number | null;
  ctrDeltaPct: number | null;
  positionDelta: number | null; // negative = improved rank (moved closer to #1)
}

export interface GscSparklinePoint {
  date: string;
  clicks: number;
  impressions: number;
}

export interface GscPropertyOverview {
  id: string;
  siteUrl: string;
  displayName: string;
  permissionLevel: string;
  isMock: boolean;
  lastSyncedAt: string;
  summaries: Record<SeoPeriodDays, GscWindowSummary>;
  sparklines: Record<SeoPeriodDays, GscSparklinePoint[]>;
}

export interface CoolifyInstanceGroup {
  instance: CoolifyInstanceRow;
  resources: CoolifyResourceRow[];
  runningCount: number;
  stoppedCount: number;
  restartingCount: number;
}

export interface UptimeMonitorView {
  id: string;
  friendlyName: string;
  url: string;
  status: number;
  statusLabel: string;
  uptime24h: number;
  uptime7d: number;
  uptime30d: number;
  uptime90d: number;
  uptime365d: number;
  uptimeAllTime: number;
  avgResponseTimeMs: number | null;
  responseTimes: ResponseTimePoint[];
  isMock: boolean;
  syncedAt: string;
}

export interface ActiveIncident {
  id: string;
  source: 'uptime' | 'coolify' | 'ssl' | 'host' | 'infomaniak' | 'cloudflare';
  severity: 'critical' | 'warning';
  title: string;
  detail: string;
  remediation: string;
  actionUrl?: string;
  actionLabel?: string;
  href: string;
}

export interface DomainPortfolioRow {
  domain: string;
  registrar: string | null;
  registrarRaw: string | null;
  registrarUrl: string | null;
  dnsProvider: string | null;
  nameservers: string[];
  cfZoneStatus: string | null;
  expiredAt: string | null;
  daysRemaining: number | null;
  ssl: SslCertificateRow | null;
  cloudflareZone: CloudflareZoneRow | null;
  cacheHitPct: number | null;
  locked: boolean;
}

export interface CloudProvidersSummary {
  infomaniak: {
    configured: boolean;
    domainsCount: number;
    expiringSoonCount: number;
    vps: InfomaniakInfraRow | null;
    swissBackup: InfomaniakInfraRow | null;
  };
  cloudflare: {
    configured: boolean;
    zonesCount: number;
    tunnels: CloudflareTunnelRow[];
    totalRequests7d: number;
    totalCachedRequests7d: number;
    totalThreats7d: number;
    totalUniques7d: number;
    cacheHitPct7d: number;
  };
  portfolio: DomainPortfolioRow[];
}

export interface IncidentHistorySummary {
  events: IncidentEventRow[];
  last30dCount: number;
  resolvedCount: number;
  avgMttrSec: number | null;
}

export interface SslSummary {
  certificates: SslCertificateRow[];
  validCount: number;
  expiringSoonCount: number;
  invalidCount: number;
}

export interface HealthScoreSummary {
  score: number; // 0..100
  status: 'operational' | 'failover' | 'degraded' | 'incident';
  headline: string;
  breakdown: {
    uptimePts: number; // max 50
    infraPts: number; // max 35
    redundancyPts: number; // max 15
  };
}

export interface DashboardSnapshot {
  nodeName: string;
  generatedAt: string;
  alertChannels: AlertChannelConfig;
  failover: FailoverStatusSummary;
  health: HealthScoreSummary;
  hostMetrics: ClusterHostMetrics;
  ssl: SslSummary;
  cloud: CloudProvidersSummary;
  incidentHistory: IncidentHistorySummary;
  mockModules: {
    gsc: boolean;
    coolify: boolean;
    uptimerobot: boolean;
  };
  incidents: ActiveIncident[];
  seo: {
    properties: GscPropertyOverview[];
    totals: Record<SeoPeriodDays, GscWindowSummary>;
  };
  coolify: {
    groups: CoolifyInstanceGroup[];
    totalResources: number;
    runningResources: number;
    stoppedResources: number;
    restartingResources: number;
  };
  uptime: {
    monitors: UptimeMonitorView[];
    upCount: number;
    downCount: number;
    avgUptime30d: number;
    avgUptime365d: number;
    avgResponseTimeMs: number | null;
  };
  recentLogs: SyncLogRow[];
  lastSyncAt: string | null;
}

export interface GscPropertyDetailData {
  nodeName: string;
  alertChannels: AlertChannelConfig;
  property: {
    id: string;
    siteUrl: string;
    displayName: string;
    permissionLevel: string;
    isMock: boolean;
    lastSyncedAt: string;
  };
  allProperties: Array<{ id: string; displayName: string; siteUrl: string }>;
  dailyMetrics: GscDailyMetricRow[];
  summaries: Record<SeoPeriodDays, GscWindowSummary>;
  keywordsByPeriod: Record<SeoPeriodDays, GscTopKeywordRow[]>;
  pagesByPeriod: Record<SeoPeriodDays, GscTopPageRow[]>;
}

function aggregateMetrics(rows: GscDailyMetricRow[]): {
  clicks: number;
  impressions: number;
  ctr: number;
  avgPosition: number;
} {
  if (rows.length === 0) {
    return { clicks: 0, impressions: 0, ctr: 0, avgPosition: 0 };
  }
  let clicks = 0;
  let impressions = 0;
  let weightedPos = 0;

  for (const r of rows) {
    clicks += r.clicks;
    impressions += r.impressions;
    weightedPos += r.position * Math.max(1, r.impressions);
  }

  const totalWeight = rows.reduce((acc, r) => acc + Math.max(1, r.impressions), 0);
  const ctr = impressions > 0 ? clicks / impressions : 0;
  const avgPosition = totalWeight > 0 ? weightedPos / totalWeight : 0;

  return {
    clicks,
    impressions,
    ctr,
    avgPosition: Math.round(avgPosition * 10) / 10,
  };
}

export function computeWindowSummary(
  sortedDaily: GscDailyMetricRow[],
  days: number
): GscWindowSummary {
  const currentSlice = sortedDaily.slice(-days);
  const previousSlice = sortedDaily.slice(-days * 2, -days);

  const cur = aggregateMetrics(currentSlice);
  const hasPrev = previousSlice.length >= Math.min(days, 3);
  const prev = hasPrev ? aggregateMetrics(previousSlice) : null;

  return {
    clicks: cur.clicks,
    impressions: cur.impressions,
    ctr: cur.ctr,
    avgPosition: cur.avgPosition,
    clicksDeltaPct: prev ? formatDeltaPercent(cur.clicks, prev.clicks) : null,
    impressionsDeltaPct: prev
      ? formatDeltaPercent(cur.impressions, prev.impressions)
      : null,
    ctrDeltaPct: prev ? formatDeltaPercent(cur.ctr, prev.ctr) : null,
    positionDelta:
      prev && prev.avgPosition > 0 && cur.avgPosition > 0
        ? Math.round((cur.avgPosition - prev.avgPosition) * 10) / 10
        : null,
  };
}

function statusSeverityRank(status: string): number {
  switch (status) {
    case 'degraded':
      return 0;
    case 'restarting':
      return 1;
    case 'stopped':
      return 2;
    case 'unknown':
      return 3;
    default:
      return 4;
  }
}

export async function ensureInitialData(): Promise<void> {
  const db = getDb();
  const hasLogs = db.select({ id: syncLogs.id }).from(syncLogs).limit(1).all();
  if (hasLogs.length === 0) {
    await runFullSync({ trigger: 'startup' });
  }
}

export async function getDashboardSnapshot(options?: {
  workerFailoverActive?: boolean;
}): Promise<DashboardSnapshot> {
  await ensureInitialData();
  const db = getDb();

  const [props, allDaily, instances, resources, monitors, logs] = [
    db.select().from(gscProperties).orderBy(asc(gscProperties.displayName)).all(),
    db.select().from(gscDailyMetrics).orderBy(asc(gscDailyMetrics.date)).all(),
    db.select().from(coolifyInstances).all(),
    db.select().from(coolifyResources).orderBy(asc(coolifyResources.name)).all(),
    db.select().from(uptimeMonitors).orderBy(asc(uptimeMonitors.friendlyName)).all(),
    db.select().from(syncLogs).orderBy(desc(syncLogs.id)).limit(10).all(),
  ];

  const dailyByProp = new Map<string, GscDailyMetricRow[]>();
  for (const row of allDaily) {
    const list = dailyByProp.get(row.propertyId) ?? [];
    list.push(row);
    dailyByProp.set(row.propertyId, list);
  }

  const combinedByDate = new Map<
    string,
    { clicks: number; impressions: number; weightedPos: number; weight: number }
  >();
  for (const row of allDaily) {
    const acc = combinedByDate.get(row.date) ?? {
      clicks: 0,
      impressions: 0,
      weightedPos: 0,
      weight: 0,
    };
    const w = Math.max(1, row.impressions);
    acc.clicks += row.clicks;
    acc.impressions += row.impressions;
    acc.weightedPos += row.position * w;
    acc.weight += w;
    combinedByDate.set(row.date, acc);
  }

  const combinedDailyRows: GscDailyMetricRow[] = [...combinedByDate.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg], idx) => ({
      id: idx,
      propertyId: '__all__',
      date,
      clicks: agg.clicks,
      impressions: agg.impressions,
      ctr: agg.impressions > 0 ? agg.clicks / agg.impressions : 0,
      position: agg.weight > 0 ? agg.weightedPos / agg.weight : 0,
    }));

  const sliceSparkline = (
    rows: GscDailyMetricRow[],
    days: SeoPeriodDays
  ): GscSparklinePoint[] =>
    rows.slice(-days).map((d) => ({
      date: d.date,
      clicks: d.clicks,
      impressions: d.impressions,
    }));

  const propertyOverviews: GscPropertyOverview[] = props
    .map((prop) => {
      const daily = dailyByProp.get(prop.id) ?? [];
      return {
        id: prop.id,
        siteUrl: prop.siteUrl,
        displayName: prop.displayName,
        permissionLevel: prop.permissionLevel,
        isMock: prop.isMock,
        lastSyncedAt: prop.lastSyncedAt,
        summaries: {
          7: computeWindowSummary(daily, 7),
          28: computeWindowSummary(daily, 28),
          90: computeWindowSummary(daily, 90),
        },
        sparklines: {
          7: sliceSparkline(daily, 7),
          28: sliceSparkline(daily, 28),
          90: sliceSparkline(daily, 90),
        },
      };
    })
    .sort((a, b) => b.summaries[28].clicks - a.summaries[28].clicks);

  const totals: Record<SeoPeriodDays, GscWindowSummary> = {
    7: computeWindowSummary(combinedDailyRows, 7),
    28: computeWindowSummary(combinedDailyRows, 28),
    90: computeWindowSummary(combinedDailyRows, 90),
  };

  // Group & sort Coolify resources (issues surfaced to the top of each server card)
  const resourcesByInstance = new Map<string, CoolifyResourceRow[]>();
  for (const r of resources) {
    const list = resourcesByInstance.get(r.instanceName) ?? [];
    list.push(r);
    resourcesByInstance.set(r.instanceName, list);
  }

  const groups: CoolifyInstanceGroup[] = instances.map((instance) => {
    const instResources = [...(resourcesByInstance.get(instance.name) ?? [])].sort(
      (a, b) => {
        const diff = statusSeverityRank(a.status) - statusSeverityRank(b.status);
        return diff !== 0 ? diff : a.name.localeCompare(b.name);
      }
    );
    return {
      instance,
      resources: instResources,
      runningCount: instResources.filter((r) => r.status === 'running').length,
      stoppedCount: instResources.filter((r) => r.status === 'stopped').length,
      restartingCount: instResources.filter(
        (r) => r.status === 'restarting' || r.status === 'degraded'
      ).length,
    };
  });

  const monitorViews: UptimeMonitorView[] = monitors.map((m) => {
    let responseTimes: ResponseTimePoint[] = [];
    if (m.responseTimesJson) {
      try {
        const parsed = JSON.parse(m.responseTimesJson);
        if (Array.isArray(parsed)) responseTimes = parsed;
      } catch {
        responseTimes = [];
      }
    }
    return {
      id: m.id,
      friendlyName: m.friendlyName,
      url: m.url,
      status: m.status,
      statusLabel: m.statusLabel,
      uptime24h: m.uptime24h,
      uptime7d: m.uptime7d,
      uptime30d: m.uptime30d,
      uptime90d: m.uptime90d,
      uptime365d: m.uptime365d,
      uptimeAllTime: m.uptimeAllTime,
      avgResponseTimeMs: m.avgResponseTimeMs,
      responseTimes,
      isMock: m.isMock,
      syncedAt: m.syncedAt,
    };
  });

  // Compute active incidents for the top-of-page incident banner (with cause + concrete remediation)
  const incidents: ActiveIncident[] = [];
  for (const m of monitorViews) {
    if (m.statusLabel === 'down' || m.statusLabel === 'seems_down') {
      incidents.push({
        id: `uptime:${m.id}`,
        source: 'uptime',
        severity: m.statusLabel === 'down' ? 'critical' : 'warning',
        title: m.friendlyName,
        detail:
          m.statusLabel === 'down'
            ? `UptimeRobot reports DOWN for ${m.url}`
            : `UptimeRobot reports intermittent errors (seems down) for ${m.url}`,
        remediation:
          'Check container status & logs in Coolify, verify Traefik/TLS routing, and test the URL directly.',
        actionUrl: m.url || undefined,
        actionLabel: 'Open URL',
        href: '#uptime',
      });
    }
  }
  for (const g of groups) {
    if (!g.instance.reachable) {
      incidents.push({
        id: `coolify:instance:${g.instance.name}`,
        source: 'coolify',
        severity: 'critical',
        title: `Coolify ${g.instance.name}`,
        detail: g.instance.errorMessage ?? 'Coolify API unreachable',
        remediation:
          g.instance.role === 'primary'
            ? 'Verify VPS availability via SSH / Infomaniak Manager and confirm Coolify is running.'
            : 'Verify Mac mini is awake, OrbStack/Docker is running, and Tailscale is connected.',
        actionUrl: g.instance.baseUrl,
        actionLabel: 'Open Coolify',
        href: '#fleet',
      });
    }
    for (const r of g.resources) {
      const parked =
        g.instance.role === 'failover' &&
        isParkedWarmStandby(r.name, r.status, r.rawStatus);
      if (parked) continue;
      if (r.status === 'degraded' || r.status === 'restarting' || r.status === 'stopped') {
        incidents.push({
          id: `coolify:resource:${r.id}`,
          source: 'coolify',
          severity: r.status === 'degraded' ? 'critical' : 'warning',
          title: `${r.name} (${g.instance.name})`,
          detail: `Container status on ${g.instance.name} is "${r.rawStatus}"`,
          remediation:
            'Open Coolify → inspect container logs for crash/OOM errors and trigger a Restart or Redeploy.',
          actionUrl: g.instance.baseUrl,
          actionLabel: 'Open Coolify',
          href: '#fleet',
        });
      }
    }
  }

  // Active hosted hostnames: only apps running in Coolify or monitored in UptimeRobot
  // should raise CRITICAL SSL incidents (unhosted apex DNS zones stay informational in #domains).
  const activeHostedHosts = new Set<string>(['pulse.scheuber.dev']);
  const normalizeHost = (raw?: string | null): string | null => {
    if (!raw) return null;
    try {
      const url = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
      return null;
    }
  };
  for (const r of resources) {
    if (r.isMock) continue;
    const h = normalizeHost(r.fqdn);
    if (h) activeHostedHosts.add(h);
  }
  for (const m of monitorViews) {
    if (m.isMock) continue;
    const h = normalizeHost(m.url);
    if (h) activeHostedHosts.add(h);
  }

  const upCount = monitorViews.filter((m) => m.statusLabel === 'up').length;
  const downCount = monitorViews.filter(
    (m) => m.statusLabel === 'down' || m.statusLabel === 'seems_down'
  ).length;
  const avgUptime30d =
    monitorViews.length > 0
      ? Math.round(
          (monitorViews.reduce((acc, m) => acc + m.uptime30d, 0) /
            monitorViews.length) *
            100
        ) / 100
      : 0;
  const avgUptime365d =
    monitorViews.length > 0
      ? Math.round(
          (monitorViews.reduce((acc, m) => acc + (m.uptime365d || m.uptime30d), 0) /
            monitorViews.length) *
            100
        ) / 100
      : 0;
  const validLatencies = monitorViews
    .map((m) => m.avgResponseTimeMs)
    .filter((v): v is number => typeof v === 'number');
  const avgResponseTimeMs =
    validLatencies.length > 0
      ? Math.round(
          validLatencies.reduce((acc, v) => acc + v, 0) / validLatencies.length
        )
      : null;

  // Probe failover peer health & cluster CPU/RAM/Disk metrics in parallel
  const [failover, hostMetrics] = await Promise.all([
    getFailoverStatus({
      workerFailoverActive: options?.workerFailoverActive,
    }),
    getClusterHostMetrics(),
  ]);

  // Read SSL certificates & incident history
  const sslRows = db
    .select()
    .from(sslCertificates)
    .orderBy(asc(sslCertificates.daysRemaining))
    .all();

  let sslValidCount = 0;
  let sslExpiringSoonCount = 0;
  let sslInvalidCount = 0;
  let activeSslCriticalCount = 0;
  for (const cert of sslRows) {
    const cleanHost = cert.hostname.replace(/^www\./i, '').toLowerCase();
    const isActiveApp = activeHostedHosts.has(cleanHost);
    if (!cert.valid || (cert.daysRemaining !== null && cert.daysRemaining < 0)) {
      sslInvalidCount += 1;
      if (isActiveApp) {
        const isPendingMacTunnel =
          /-mac\.scheuber\.dev$/i.test(cert.hostname) &&
          /ENOTFOUND/i.test(cert.error ?? '');
        if (!isPendingMacTunnel) {
          activeSslCriticalCount += 1;
        }
        const isAltName = /ALTNAME|CERT_COMMON_NAME/i.test(cert.error ?? '');
        incidents.push({
          id: `ssl:${cert.hostname}`,
          source: 'ssl',
          severity: isPendingMacTunnel ? 'warning' : 'critical',
          title: `SSL ${cert.hostname}`,
          detail: isPendingMacTunnel
            ? 'Standby Tunnel route not configured yet (DNS ENOTFOUND)'
            : cert.error
              ? `TLS error: ${cert.error}${cert.issuer ? ` (issuer: ${cert.issuer})` : ''}`
              : 'TLS certificate is invalid or expired',
          remediation: isPendingMacTunnel
            ? 'Add this public hostname route in Cloudflare Zero Trust → Tunnels → Mac-Mini-Coolify pointing to http://localhost:80.'
            : isAltName
              ? 'DNS points to a server presenting a certificate for a different domain. Verify A/AAAA records & Cloudflare Proxy (orange cloud), or redeploy in Coolify so Traefik issues a fresh Let’s Encrypt cert.'
              : 'Check Coolify Traefik logs for Let’s Encrypt ACME renewal errors or verify Cloudflare Universal SSL is active.',
          actionUrl: isPendingMacTunnel ? '/failover' : `https://${cert.hostname}`,
          actionLabel: isPendingMacTunnel ? 'Open Failover' : 'Test HTTPS',
          href: isPendingMacTunnel ? '/failover' : '#domains',
        });
      }
    } else if (cert.daysRemaining !== null && cert.daysRemaining <= 14) {
      sslExpiringSoonCount += 1;
      if (isActiveApp) {
        if (cert.daysRemaining <= 3) activeSslCriticalCount += 1;
        incidents.push({
          id: `ssl:${cert.hostname}`,
          source: 'ssl',
          severity: cert.daysRemaining <= 3 ? 'critical' : 'warning',
          title: `SSL ${cert.hostname}`,
          detail: `TLS certificate expires in ${cert.daysRemaining}d (${cert.issuer ?? 'unknown issuer'})`,
          remediation:
            'Auto-renewal normally triggers 30d before expiry. Check Traefik ACME logs in Coolify or Cloudflare Edge Certificates.',
          href: '#domains',
        });
      }
    } else {
      sslValidCount += 1;
    }
  }

  // Flag severe host resource pressure (> 90% RAM or Disk)
  for (const [label, host] of [
    ['Cloud VPS', hostMetrics.primary],
    ['Mac mini', hostMetrics.failover],
  ] as const) {
    if (!host) continue;
    if (host.memUsedPct >= 90) {
      incidents.push({
        id: `host:mem:${host.nodeName}`,
        source: 'host',
        severity: host.memUsedPct >= 95 ? 'critical' : 'warning',
        title: `${label} RAM ${host.memUsedPct}%`,
        detail: `High memory pressure on ${host.nodeName} (${host.memUsedPct}% used)`,
        remediation:
          'Run "docker stats --no-stream" via SSH to find top consumers, stop unused Supabase sub-containers, or move side projects to Mac mini.',
        href: '#fleet',
      });
    }
    if (host.diskUsedPct !== null && host.diskUsedPct >= 90) {
      incidents.push({
        id: `host:disk:${host.nodeName}`,
        source: 'host',
        severity: host.diskUsedPct >= 95 ? 'critical' : 'warning',
        title: `${label} Disk ${host.diskUsedPct}%`,
        detail: `Low disk space on ${host.nodeName} (${host.diskUsedPct}% used)`,
        remediation:
          'Clean old Docker images/build cache via Coolify Cleanup or "docker system prune -af" via SSH.',
        href: '#fleet',
      });
    }
  }

  const historyEvents = db
    .select()
    .from(incidentEvents)
    .orderBy(desc(incidentEvents.id))
    .limit(20)
    .all();

  // Infomaniak & Cloudflare unified portfolio
  const ikDomainsRows = db
    .select()
    .from(infomaniakDomains)
    .orderBy(asc(infomaniakDomains.daysRemaining))
    .all();
  const ikInfraRows = db.select().from(infomaniakInfra).all();
  const cfZonesRows = db
    .select()
    .from(cloudflareZones)
    .orderBy(desc(cloudflareZones.requests7d))
    .all();
  const cfTunnelsRows = db.select().from(cloudflareTunnels).all();

  let ikExpiringSoonCount = 0;
  for (const d of ikDomainsRows) {
    if (d.daysRemaining !== null && d.daysRemaining <= 30) {
      ikExpiringSoonCount += 1;
      incidents.push({
        id: `infomaniak:domain:${d.domain}`,
        source: 'infomaniak',
        severity: d.daysRemaining <= 7 ? 'critical' : 'warning',
        title: `Domain ${d.domain}`,
        detail: `Infomaniak domain expires in ${d.daysRemaining}d`,
        remediation:
          'Open Infomaniak Manager → Domains and verify auto-renewal and payment method.',
        actionUrl: 'https://manager.infomaniak.com',
        actionLabel: 'Infomaniak',
        href: '#domains',
      });
    }
  }
  for (const t of cfTunnelsRows) {
    if (t.status.toLowerCase() !== 'healthy') {
      incidents.push({
        id: `cloudflare:tunnel:${t.id}`,
        source: 'cloudflare',
        severity: 'critical',
        title: `Tunnel ${t.name}`,
        detail: `Cloudflare Tunnel status is "${t.status}" (${t.connectionsCount} active connections)`,
        remediation:
          'Check Mac mini power/internet and restart cloudflared ("brew services restart cloudflared" or OrbStack container).',
        actionUrl: 'https://one.dash.cloudflare.com',
        actionLabel: 'Zero Trust',
        href: '#fleet',
      });
    }
  }

  const sslByRoot = new Map<string, SslCertificateRow>();
  for (const c of sslRows) {
    const clean = c.hostname.replace(/^www\./i, '').toLowerCase();
    if (!sslByRoot.has(clean)) sslByRoot.set(clean, c);
  }
  const cfByZone = new Map<string, CloudflareZoneRow>(
    cfZonesRows.map((z) => [z.name.toLowerCase(), z])
  );
  const ikByDomain = new Map<string, InfomaniakDomainRow>(
    ikDomainsRows.map((d) => [d.domain.toLowerCase(), d])
  );

  const allRootDomains = new Set<string>([
    ...ikByDomain.keys(),
    ...cfByZone.keys(),
  ]);
  for (const r of resources) {
    if (r.isMock || !r.fqdn) continue;
    for (const part of r.fqdn.split(',')) {
      const apex = extractApexDomain(part);
      if (apex) allRootDomains.add(apex);
    }
  }
  for (const m of monitorViews) {
    if (m.isMock) continue;
    const apex = extractApexDomain(m.url);
    if (apex) allRootDomains.add(apex);
  }
  for (const p of props) {
    if (p.isMock) continue;
    const apex = extractApexDomain(p.siteUrl);
    if (apex) allRootDomains.add(apex);
  }

  let dnsInfoRows = db.select().from(domainDnsInfo).all();
  if (dnsInfoRows.length === 0 && allRootDomains.size > 0) {
    // First page load after upgrade: populate DNS/RDAP once with a bounded 4.5s timeout
    await Promise.race([
      syncDomainIntel(false).catch(() => 0),
      new Promise<number>((resolve) => setTimeout(() => resolve(0), 4500)),
    ]);
    dnsInfoRows = db.select().from(domainDnsInfo).all();
  }
  const dnsByDomain = new Map<string, DomainDnsInfoRow>(
    dnsInfoRows.map((d) => [d.domain.toLowerCase(), d])
  );

  const portfolio: DomainPortfolioRow[] = [...allRootDomains].map((dom) => {
    const ik = ikByDomain.get(dom) ?? null;
    const cf = cfByZone.get(dom) ?? null;
    const ssl = sslByRoot.get(dom) ?? null;
    const intel = dnsByDomain.get(dom) ?? null;

    let nameservers: string[] = [];
    if (intel?.nameserversJson) {
      try {
        const parsed = JSON.parse(intel.nameserversJson);
        if (Array.isArray(parsed)) {
          nameservers = parsed.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        nameservers = [];
      }
    }

    const registrar = ik ? 'Infomaniak' : intel?.registrar ?? null;
    const registrarRaw = ik
      ? 'Infomaniak Network SA'
      : intel?.registrarRaw ?? null;
    const registrarUrl = ik
      ? 'https://manager.infomaniak.com'
      : intel?.registrarUrl ?? null;

    const dnsProvider =
      intel?.dnsProvider ??
      (cf?.status === 'active'
        ? 'Cloudflare'
        : ik
          ? 'Infomaniak'
          : null);

    const expiredAt = ik?.expiredAt ?? intel?.rdapExpiresAt ?? null;
    const daysRemaining =
      ik?.daysRemaining !== null && ik?.daysRemaining !== undefined
        ? ik.daysRemaining
        : intel?.rdapExpiresAt
          ? Math.floor(
              (Date.parse(intel.rdapExpiresAt) - Date.now()) /
                (24 * 60 * 60 * 1000)
            )
          : null;

    const cacheHitPct =
      cf && cf.requests7d > 0
        ? Math.round((cf.cachedRequests7d / cf.requests7d) * 1000) / 10
        : null;
    return {
      domain: dom,
      registrar,
      registrarRaw,
      registrarUrl,
      dnsProvider,
      nameservers,
      cfZoneStatus: cf?.status ?? null,
      expiredAt,
      daysRemaining,
      ssl,
      cloudflareZone: cf,
      cacheHitPct,
      locked: Boolean(ik?.locked),
    };
  });
  portfolio.sort((a, b) => {
    const aDays = a.daysRemaining ?? 99999;
    const bDays = b.daysRemaining ?? 99999;
    if (aDays !== bDays) return aDays - bDays;
    return (b.cloudflareZone?.requests7d ?? 0) - (a.cloudflareZone?.requests7d ?? 0);
  });

  const totalRequests7d = cfZonesRows.reduce((s, z) => s + z.requests7d, 0);
  const totalCachedRequests7d = cfZonesRows.reduce(
    (s, z) => s + z.cachedRequests7d,
    0
  );
  const totalThreats7d = cfZonesRows.reduce((s, z) => s + z.threats7d, 0);
  const totalUniques7d = cfZonesRows.reduce((s, z) => s + z.uniques7d, 0);
  const cacheHitPct7d =
    totalRequests7d > 0
      ? Math.round((totalCachedRequests7d / totalRequests7d) * 1000) / 10
      : 0;

  const cloud: CloudProvidersSummary = {
    infomaniak: {
      configured:
        Boolean(process.env.INFOMANIAK_API_TOKEN?.trim()) ||
        ikDomainsRows.length > 0 ||
        ikInfraRows.length > 0,
      domainsCount: ikDomainsRows.length,
      expiringSoonCount: ikExpiringSoonCount,
      vps: ikInfraRows.find((i) => i.kind === 'vps') ?? null,
      swissBackup: ikInfraRows.find((i) => i.kind === 'swiss_backup') ?? null,
    },
    cloudflare: {
      configured:
        Boolean(process.env.CLOUDFLARE_API_TOKEN?.trim()) ||
        cfZonesRows.length > 0 ||
        cfTunnelsRows.length > 0,
      zonesCount: cfZonesRows.length,
      tunnels: cfTunnelsRows,
      totalRequests7d,
      totalCachedRequests7d,
      totalThreats7d,
      totalUniques7d,
      cacheHitPct7d,
    },
    portfolio,
  };

  const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const recent30dEvents = historyEvents.filter(
    (e) => (Date.parse(e.startedAt) || 0) >= thirtyDaysAgoMs
  );
  const resolvedWithDuration = recent30dEvents.filter(
    (e) => e.resolvedAt !== null && typeof e.durationSec === 'number'
  );
  const avgMttrSec =
    resolvedWithDuration.length > 0
      ? Math.round(
          resolvedWithDuration.reduce((acc, e) => acc + (e.durationSec ?? 0), 0) /
            resolvedWithDuration.length
        )
      : null;

  // 1. Uptime score (0..50)
  const activeMonitors = monitorViews.filter((m) => m.statusLabel !== 'paused');
  let uptimePts = 50;
  if (activeMonitors.length > 0) {
    const downMonitors = activeMonitors.filter((m) => m.statusLabel === 'down').length;
    const seemsDownMonitors = activeMonitors.filter((m) => m.statusLabel === 'seems_down').length;
    const liveRatio = Math.max(
      0,
      1 - (downMonitors * 1 + seemsDownMonitors * 0.5) / activeMonitors.length
    );
    const slaFactor = Math.min(1, Math.max(0, avgUptime30d / 100));
    uptimePts = Math.round(50 * (liveRatio * 0.8 + slaFactor * 0.2));
  }

  // 2. Infrastructure score (0..35)
  let infraPts = 35;
  const totalInstances = groups.length;
  const reachableInstances = groups.filter((g) => g.instance.reachable).length;
  if (totalInstances > 0) {
    const serverRatio = reachableInstances / totalInstances;
    const degradedCount = resources.filter(
      (r) =>
        (r.status === 'degraded' || r.status === 'restarting') &&
        !isParkedWarmStandby(r.name, r.status, r.rawStatus)
    ).length;
    const stoppedCount = resources.filter(
      (r) =>
        r.status === 'stopped' &&
        !isParkedWarmStandby(r.name, r.status, r.rawStatus)
    ).length;
    const totalRes = Math.max(1, resources.length);
    // Degraded/restarting containers penalize heavier than intentionally stopped ones
    const workloadRatio = Math.max(
      0,
      1 - (degradedCount * 1.0 + stoppedCount * 0.25) / totalRes
    );
    infraPts = Math.round(35 * (serverRatio * 0.65 + workloadRatio * 0.35));
  }

  // 3. Failover redundancy score (0..15)
  let redundancyPts = 15;
  if (failover.mode === 'degraded_standby') {
    redundancyPts = 7;
  } else if (failover.mode === 'failover_active') {
    redundancyPts = 4;
  }

  // Deduct penalties for active SSL / Tunnel / Host incidents so score matches banner state
  let extraPenalty = 0;
  if (activeSslCriticalCount > 0) extraPenalty += Math.min(20, activeSslCriticalCount * 15);
  if (cfTunnelsRows.some((t) => t.status.toLowerCase() !== 'healthy')) extraPenalty += 12;
  if (incidents.some((i) => i.source === 'host' && i.severity === 'critical')) extraPenalty += 12;
  else if (incidents.some((i) => i.source === 'host')) extraPenalty += 6;

  const score = Math.max(0, Math.min(100, uptimePts + infraPts + redundancyPts - extraPenalty));
  const hasCriticalIncident = incidents.some((i) => i.severity === 'critical');

  let healthStatus: HealthScoreSummary['status'] = 'operational';
  let headline = 'All Systems Operational';
  if (failover.mode === 'failover_active') {
    healthStatus = 'failover';
    headline = 'Failover Active — Serving from Mac mini';
  } else if (hasCriticalIncident || score < 70) {
    healthStatus = 'incident';
    headline = 'Active Incident Detected';
  } else if (score < 92 || failover.mode === 'degraded_standby' || incidents.length > 0) {
    healthStatus = 'degraded';
    headline =
      failover.mode === 'degraded_standby'
        ? 'Operational · Failover Standby Offline'
        : 'Minor Degradation Detected';
  }

  const health: HealthScoreSummary = {
    score,
    status: healthStatus,
    headline,
    breakdown: {
      uptimePts,
      infraPts,
      redundancyPts,
    },
  };

  return {
    nodeName: process.env.NODE_NAME?.trim() || 'local-dev',
    generatedAt: new Date().toISOString(),
    alertChannels: getAlertChannelsConfig(),
    failover,
    health,
    hostMetrics,
    ssl: {
      certificates: sslRows,
      validCount: sslValidCount,
      expiringSoonCount: sslExpiringSoonCount,
      invalidCount: sslInvalidCount,
    },
    cloud,
    incidentHistory: {
      events: historyEvents,
      last30dCount: recent30dEvents.length,
      resolvedCount: resolvedWithDuration.length,
      avgMttrSec,
    },
    mockModules: {
      gsc: propertyOverviews.some((p) => p.isMock),
      coolify: instances.some((i) => i.isMock),
      uptimerobot: monitorViews.some((m) => m.isMock),
    },
    incidents,
    seo: {
      properties: propertyOverviews,
      totals,
    },
    coolify: {
      groups,
      totalResources: resources.length,
      runningResources: resources.filter((r) => r.status === 'running').length,
      stoppedResources: resources.filter((r) => r.status === 'stopped').length,
      restartingResources: resources.filter(
        (r) => r.status === 'restarting' || r.status === 'degraded'
      ).length,
    },
    uptime: {
      monitors: monitorViews,
      upCount,
      downCount,
      avgUptime30d,
      avgUptime365d,
      avgResponseTimeMs,
    },
    recentLogs: logs,
    lastSyncAt: logs[0]?.finishedAt ?? null,
  };
}

export async function getGscPropertyDetail(
  propertyId: string
): Promise<GscPropertyDetailData | null> {
  await ensureInitialData();
  const db = getDb();

  const property = db
    .select()
    .from(gscProperties)
    .where(eq(gscProperties.id, propertyId))
    .get();

  if (!property) return null;

  const [allProperties, dailyMetrics, keywords, pages] = [
    db
      .select({
        id: gscProperties.id,
        displayName: gscProperties.displayName,
        siteUrl: gscProperties.siteUrl,
      })
      .from(gscProperties)
      .orderBy(asc(gscProperties.displayName))
      .all(),
    db
      .select()
      .from(gscDailyMetrics)
      .where(eq(gscDailyMetrics.propertyId, propertyId))
      .orderBy(asc(gscDailyMetrics.date))
      .all(),
    db
      .select()
      .from(gscTopKeywords)
      .where(eq(gscTopKeywords.propertyId, propertyId))
      .orderBy(desc(gscTopKeywords.clicks))
      .all(),
    db
      .select()
      .from(gscTopPages)
      .where(eq(gscTopPages.propertyId, propertyId))
      .orderBy(desc(gscTopPages.clicks))
      .all(),
  ];

  const keywordsByPeriod: Record<SeoPeriodDays, GscTopKeywordRow[]> = {
    7: keywords.filter((k) => k.periodDays === 7),
    28: keywords.filter((k) => k.periodDays === 28),
    90: keywords.filter((k) => k.periodDays === 90),
  };

  const pagesByPeriod: Record<SeoPeriodDays, GscTopPageRow[]> = {
    7: pages.filter((p) => p.periodDays === 7),
    28: pages.filter((p) => p.periodDays === 28),
    90: pages.filter((p) => p.periodDays === 90),
  };

  return {
    nodeName: process.env.NODE_NAME?.trim() || 'local-dev',
    alertChannels: getAlertChannelsConfig(),
    property,
    allProperties,
    dailyMetrics,
    summaries: {
      7: computeWindowSummary(dailyMetrics, 7),
      28: computeWindowSummary(dailyMetrics, 28),
      90: computeWindowSummary(dailyMetrics, 90),
    },
    keywordsByPeriod,
    pagesByPeriod,
  };
}
