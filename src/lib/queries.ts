import { asc, desc, eq } from 'drizzle-orm';
import { getDb } from '@/db';
import {
  coolifyInstances,
  coolifyResources,
  gscDailyMetrics,
  gscProperties,
  gscTopKeywords,
  gscTopPages,
  syncLogs,
  uptimeMonitors,
  type CoolifyInstanceRow,
  type CoolifyResourceRow,
  type GscDailyMetricRow,
  type GscTopKeywordRow,
  type GscTopPageRow,
  type SyncLogRow,
} from '@/db/schema';
import type { ResponseTimePoint } from '@/lib/clients/uptimerobot';
import { formatDeltaPercent } from '@/lib/format';
import { runFullSync } from '@/lib/sync';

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

export interface GscPropertyOverview {
  id: string;
  siteUrl: string;
  displayName: string;
  permissionLevel: string;
  isMock: boolean;
  lastSyncedAt: string;
  summary28d: GscWindowSummary;
  sparkline: Array<{ date: string; clicks: number; impressions: number }>;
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
  avgResponseTimeMs: number | null;
  responseTimes: ResponseTimePoint[];
  isMock: boolean;
  syncedAt: string;
}

export interface DashboardSnapshot {
  nodeName: string;
  generatedAt: string;
  mockModules: {
    gsc: boolean;
    coolify: boolean;
    uptimerobot: boolean;
  };
  seo: {
    properties: GscPropertyOverview[];
    totals28d: GscWindowSummary;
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
    avgResponseTimeMs: number | null;
  };
  recentLogs: SyncLogRow[];
  lastSyncAt: string | null;
}

export interface GscPropertyDetailData {
  nodeName: string;
  property: {
    id: string;
    siteUrl: string;
    displayName: string;
    permissionLevel: string;
    isMock: boolean;
    lastSyncedAt: string;
  };
  allProperties: Array<{ id: string; displayName: string }>;
  dailyMetrics: GscDailyMetricRow[];
  summaries: Record<7 | 28 | 90, GscWindowSummary>;
  keywordsByPeriod: Record<7 | 28 | 90, GscTopKeywordRow[]>;
  pagesByPeriod: Record<7 | 28 | 90, GscTopPageRow[]>;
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

export async function ensureInitialData(): Promise<void> {
  const db = getDb();
  const hasLogs = db.select({ id: syncLogs.id }).from(syncLogs).limit(1).all();
  if (hasLogs.length === 0) {
    await runFullSync({ trigger: 'startup' });
  }
}

export async function getDashboardSnapshot(): Promise<DashboardSnapshot> {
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

  // Group daily metrics by property
  const dailyByProp = new Map<string, GscDailyMetricRow[]>();
  for (const row of allDaily) {
    const list = dailyByProp.get(row.propertyId) ?? [];
    list.push(row);
    dailyByProp.set(row.propertyId, list);
  }

  // Aggregate combined daily series for portfolio 28d vs prev 28d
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
        summary28d: computeWindowSummary(daily, 28),
        sparkline: daily.slice(-28).map((d) => ({
          date: d.date,
          clicks: d.clicks,
          impressions: d.impressions,
        })),
      };
    })
    .sort((a, b) => b.summary28d.clicks - a.summary28d.clicks);

  const totals28d = computeWindowSummary(combinedDailyRows, 28);

  // Group Coolify resources by server instance
  const resourcesByInstance = new Map<string, CoolifyResourceRow[]>();
  for (const r of resources) {
    const list = resourcesByInstance.get(r.instanceName) ?? [];
    list.push(r);
    resourcesByInstance.set(r.instanceName, list);
  }

  const groups: CoolifyInstanceGroup[] = instances.map((instance) => {
    const instResources = resourcesByInstance.get(instance.name) ?? [];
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

  // Parse uptime monitors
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
      avgResponseTimeMs: m.avgResponseTimeMs,
      responseTimes,
      isMock: m.isMock,
      syncedAt: m.syncedAt,
    };
  });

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
  const validLatencies = monitorViews
    .map((m) => m.avgResponseTimeMs)
    .filter((v): v is number => typeof v === 'number');
  const avgResponseTimeMs =
    validLatencies.length > 0
      ? Math.round(
          validLatencies.reduce((acc, v) => acc + v, 0) / validLatencies.length
        )
      : null;

  return {
    nodeName: process.env.NODE_NAME?.trim() || 'local-dev',
    generatedAt: new Date().toISOString(),
    mockModules: {
      gsc: propertyOverviews.some((p) => p.isMock),
      coolify: instances.some((i) => i.isMock),
      uptimerobot: monitorViews.some((m) => m.isMock),
    },
    seo: {
      properties: propertyOverviews,
      totals28d,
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
      .select({ id: gscProperties.id, displayName: gscProperties.displayName })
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

  const keywordsByPeriod: Record<7 | 28 | 90, GscTopKeywordRow[]> = {
    7: keywords.filter((k) => k.periodDays === 7),
    28: keywords.filter((k) => k.periodDays === 28),
    90: keywords.filter((k) => k.periodDays === 90),
  };

  const pagesByPeriod: Record<7 | 28 | 90, GscTopPageRow[]> = {
    7: pages.filter((p) => p.periodDays === 7),
    28: pages.filter((p) => p.periodDays === 28),
    90: pages.filter((p) => p.periodDays === 90),
  };

  return {
    nodeName: process.env.NODE_NAME?.trim() || 'local-dev',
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
