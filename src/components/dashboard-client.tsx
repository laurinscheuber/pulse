'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Box,
  Clock,
  ExternalLink,
  Globe,
  Info,
  Layers,
  MousePointerClick,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type {
  DashboardSnapshot,
  GscPropertyOverview,
  UptimeMonitorView,
} from '@/lib/queries';
import {
  formatCompactNumber,
  formatFullNumber,
  formatPercent,
  formatPosition,
  formatRelativeTime,
  formatUptimePercent,
} from '@/lib/format';
import { TrendBadge } from '@/components/trend-badge';
import { MiniSparkline } from '@/components/mini-sparkline';
import { SortableTable, type TableColumn } from '@/components/sortable-table';

interface DashboardClientProps {
  snapshot: DashboardSnapshot;
}

function CoolifyStatusPill({
  status,
  rawStatus,
}: {
  status: string;
  rawStatus: string;
}) {
  const styles: Record<string, { dot: string; badge: string; label: string }> = {
    running: {
      dot: 'bg-emerald-400',
      badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
      label: 'Running',
    },
    restarting: {
      dot: 'bg-amber-400 animate-pulse',
      badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      label: 'Restarting',
    },
    degraded: {
      dot: 'bg-amber-400',
      badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      label: 'Degraded',
    },
    stopped: {
      dot: 'bg-rose-400',
      badge: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
      label: 'Stopped',
    },
    unknown: {
      dot: 'bg-zinc-500',
      badge: 'border-zinc-700 bg-zinc-800/60 text-zinc-400',
      label: 'Unknown',
    },
  };

  const cfg = styles[status] ?? styles.unknown;

  return (
    <span
      title={`Raw status: ${rawStatus}`}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cfg.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

function UptimeStatusPill({ statusLabel }: { statusLabel: string }) {
  const map: Record<string, { dot: string; badge: string; text: string }> = {
    up: {
      dot: 'bg-emerald-400',
      badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
      text: 'Up',
    },
    seems_down: {
      dot: 'bg-amber-400 animate-pulse',
      badge: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
      text: 'Seems Down',
    },
    down: {
      dot: 'bg-rose-400 animate-pulse',
      badge: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
      text: 'Down',
    },
    paused: {
      dot: 'bg-zinc-500',
      badge: 'border-zinc-700 bg-zinc-800/70 text-zinc-400',
      text: 'Paused',
    },
    unknown: {
      dot: 'bg-zinc-500',
      badge: 'border-zinc-700 bg-zinc-800/70 text-zinc-400',
      text: 'Unknown',
    },
  };
  const cfg = map[statusLabel] ?? map.unknown;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cfg.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.text}
    </span>
  );
}

function uptimeTone(pct: number): string {
  if (pct >= 99.9) return 'text-emerald-400';
  if (pct >= 99.0) return 'text-zinc-200';
  if (pct >= 97.0) return 'text-amber-400';
  return 'text-rose-400';
}

export function DashboardClient({ snapshot }: DashboardClientProps) {
  const [dismissedMockNotice, setDismissedMockNotice] = useState(false);

  const activeMockSources = useMemo(() => {
    const items: string[] = [];
    if (snapshot.mockModules.gsc) items.push('GSC (GSC_SERVICE_ACCOUNT_BASE64)');
    if (snapshot.mockModules.coolify) items.push('Coolify (COOLIFY_INSTANCES_JSON)');
    if (snapshot.mockModules.uptimerobot) items.push('UptimeRobot (UPTIMEROBOT_API_KEY)');
    return items;
  }, [snapshot.mockModules]);

  const seoColumns = useMemo<TableColumn<GscPropertyOverview>[]>(
    () => [
      {
        key: 'displayName',
        label: 'Property',
        sortable: true,
        sortType: 'string',
        isRowHeader: true,
        sortValue: (row) => row.displayName,
        render: (row) => (
          <div className="flex items-center gap-2">
            <Globe className="h-3.5 w-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
            <div className="min-w-0">
              <Link
                href={`/seo/${row.id}`}
                className="block truncate font-medium text-zinc-100 hover:text-sky-400 focus-visible:outline-2 focus-visible:outline-sky-500"
              >
                {row.displayName}
              </Link>
              <span className="block truncate font-mono text-[10px] text-zinc-500">
                {row.siteUrl}
              </span>
            </div>
          </div>
        ),
      },
      {
        key: 'clicks',
        label: 'Clicks (28d)',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summary28d.clicks,
        render: (row) => (
          <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
            <span className="font-mono font-medium text-zinc-100">
              {formatFullNumber(row.summary28d.clicks)}
            </span>
            <TrendBadge delta={row.summary28d.clicksDeltaPct} compact />
          </div>
        ),
      },
      {
        key: 'impressions',
        label: 'Impressions',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summary28d.impressions,
        render: (row) => (
          <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
            <span className="font-mono text-zinc-200">
              {formatCompactNumber(row.summary28d.impressions)}
            </span>
            <TrendBadge delta={row.summary28d.impressionsDeltaPct} compact />
          </div>
        ),
      },
      {
        key: 'ctr',
        label: 'CTR',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summary28d.ctr,
        render: (row) => (
          <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
            <span className="font-mono text-zinc-200">
              {formatPercent(row.summary28d.ctr)}
            </span>
            <TrendBadge delta={row.summary28d.ctrDeltaPct} compact />
          </div>
        ),
      },
      {
        key: 'position',
        label: 'Avg. Pos',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summary28d.avgPosition,
        render: (row) => (
          <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
            <span className="font-mono text-zinc-200">
              {formatPosition(row.summary28d.avgPosition)}
            </span>
            <TrendBadge
              delta={row.summary28d.positionDelta}
              suffix=""
              invertPolarity
              compact
            />
          </div>
        ),
      },
      {
        key: 'trend',
        label: '28d Trend',
        align: 'right',
        render: (row) => (
          <MiniSparkline
            values={row.sparkline.map((pt) => pt.clicks)}
            color={
              (row.summary28d.clicksDeltaPct ?? 0) >= 0 ? '#38bdf8' : '#fb7185'
            }
            ariaLabel={`28-day clicks sparkline for ${row.displayName}`}
          />
        ),
      },
      {
        key: 'action',
        label: 'Detail',
        align: 'right',
        render: (row) => (
          <Link
            href={`/seo/${row.id}`}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-sky-500/50 hover:text-sky-300"
          >
            <span>Inspect</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        ),
      },
    ],
    []
  );

  const uptimeColumns = useMemo<TableColumn<UptimeMonitorView>[]>(
    () => [
      {
        key: 'friendlyName',
        label: 'Monitor',
        sortable: true,
        sortType: 'string',
        isRowHeader: true,
        sortValue: (row) => row.friendlyName,
        render: (row) => (
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-medium text-zinc-100">
                {row.friendlyName}
              </span>
              {row.url && (
                <a
                  href={row.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${row.friendlyName}`}
                  className="text-zinc-500 hover:text-sky-400"
                >
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
            <span className="block truncate font-mono text-[10px] text-zinc-500">
              {row.url}
            </span>
          </div>
        ),
      },
      {
        key: 'statusLabel',
        label: 'Status',
        sortable: true,
        sortType: 'string',
        sortValue: (row) => row.statusLabel,
        render: (row) => <UptimeStatusPill statusLabel={row.statusLabel} />,
      },
      {
        key: 'uptime24h',
        label: '24h',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.uptime24h,
        render: (row) => (
          <span className={`font-mono tabular-nums ${uptimeTone(row.uptime24h)}`}>
            {formatUptimePercent(row.uptime24h)}
          </span>
        ),
      },
      {
        key: 'uptime7d',
        label: '7d',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.uptime7d,
        render: (row) => (
          <span className={`font-mono tabular-nums ${uptimeTone(row.uptime7d)}`}>
            {formatUptimePercent(row.uptime7d)}
          </span>
        ),
      },
      {
        key: 'uptime30d',
        label: '30d',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.uptime30d,
        render: (row) => (
          <span
            className={`font-mono font-medium tabular-nums ${uptimeTone(row.uptime30d)}`}
          >
            {formatUptimePercent(row.uptime30d)}
          </span>
        ),
      },
      {
        key: 'avgResponseTimeMs',
        label: 'Latency',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.avgResponseTimeMs ?? 999999,
        render: (row) => (
          <span className="font-mono text-zinc-300 tabular-nums">
            {row.avgResponseTimeMs !== null ? `${row.avgResponseTimeMs} ms` : '—'}
          </span>
        ),
      },
      {
        key: 'sparkline',
        label: '24h Response',
        align: 'right',
        render: (row) => (
          <MiniSparkline
            values={row.responseTimes.map((pt) => pt.value)}
            color={row.statusLabel === 'up' ? '#34d399' : '#fbbf24'}
            width={76}
            height={22}
            ariaLabel={`24-hour latency sparkline for ${row.friendlyName}`}
          />
        ),
      },
    ],
    []
  );

  const { totals28d } = snapshot.seo;

  return (
    <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      {activeMockSources.length > 0 && !dismissedMockNotice && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3.5 py-2.5 text-xs text-amber-200/90">
          <div className="flex items-start gap-2.5">
            <Info
              className="mt-0.5 h-4 w-4 shrink-0 text-amber-400"
              aria-hidden="true"
            />
            <div>
              <span className="font-medium text-amber-100">
                Mock fallback active:{' '}
              </span>
              <span className="text-amber-200/80">
                {activeMockSources.join(' · ')}. Set the corresponding environment
                variable and click <strong>Sync Now</strong> to switch to live API
                data.
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissedMockNotice(true)}
            aria-label="Dismiss mock data notice"
            className="rounded p-0.5 text-amber-300/70 hover:bg-amber-500/15 hover:text-amber-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Top KPI Strip */}
      <section aria-label="Key metrics" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-zinc-800/90 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Organic Clicks (28d)</span>
            <MousePointerClick className="h-4 w-4 text-sky-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {formatFullNumber(totals28d.clicks)}
            </p>
            <TrendBadge delta={totals28d.clicksDeltaPct} />
          </div>
          <p className="mt-1.5 text-[11px] text-zinc-500">
            vs. previous 28 days across {snapshot.seo.properties.length} properties
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/90 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Impressions &amp; CTR (28d)</span>
            <Search className="h-4 w-4 text-violet-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {formatCompactNumber(totals28d.impressions)}
            </p>
            <TrendBadge delta={totals28d.impressionsDeltaPct} />
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-zinc-400 tabular-nums">
            CTR {formatPercent(totals28d.ctr)} &middot; Avg. Pos{' '}
            {formatPosition(totals28d.avgPosition)}
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/90 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Coolify Workloads</span>
            <Server className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {snapshot.coolify.runningResources}
              <span className="text-base font-normal text-zinc-500">
                /{snapshot.coolify.totalResources}
              </span>
            </p>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[11px] text-zinc-300">
              {snapshot.coolify.groups.length} nodes
            </span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-zinc-500 tabular-nums">
            {snapshot.coolify.restartingResources} restarting &middot;{' '}
            {snapshot.coolify.stoppedResources} stopped
          </p>
        </div>

        <div className="rounded-xl border border-zinc-800/90 bg-[#111114] p-4">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>UptimeRobot Health</span>
            <ShieldCheck
              className={`h-4 w-4 ${
                snapshot.uptime.downCount > 0
                  ? 'text-amber-400'
                  : 'text-emerald-400'
              }`}
              aria-hidden="true"
            />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
              {snapshot.uptime.upCount}
              <span className="text-base font-normal text-zinc-500">
                /{snapshot.uptime.monitors.length}
              </span>
            </p>
            <span
              className={`font-mono text-xs font-medium tabular-nums ${uptimeTone(snapshot.uptime.avgUptime30d)}`}
            >
              {formatUptimePercent(snapshot.uptime.avgUptime30d)} (30d)
            </span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-zinc-500 tabular-nums">
            Avg latency:{' '}
            {snapshot.uptime.avgResponseTimeMs !== null
              ? `${snapshot.uptime.avgResponseTimeMs} ms`
              : '—'}
          </p>
        </div>
      </section>

      {/* Module 1: Google Search Console Overview */}
      <section
        id="seo"
        aria-labelledby="seo-heading"
        className="scroll-mt-20 overflow-hidden rounded-xl border border-zinc-800/90 bg-[#111114]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2
              id="seo-heading"
              className="text-sm font-semibold tracking-tight text-zinc-100"
            >
              Google Search Console
            </h2>
            <span className="rounded border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              28d vs prev 28d
            </span>
            {snapshot.mockModules.gsc && (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                MOCK
              </span>
            )}
          </div>
          <span className="text-[11px] text-zinc-500">
            Click any property for 7d / 28d / 90d charts, Top 20 keywords &amp; Top 10 pages
          </span>
        </div>

        <SortableTable
          caption="Google Search Console properties 28-day performance overview"
          columns={seoColumns}
          rows={snapshot.seo.properties}
          rowKey={(row) => row.id}
          defaultSortKey="clicks"
          defaultSortDirection="descending"
          emptyMessage="No Search Console properties synced yet."
        />
      </section>

      {/* Module 2: Multi-Coolify Server & Project Status */}
      <section
        id="servers"
        aria-labelledby="servers-heading"
        className="scroll-mt-20 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2
              id="servers-heading"
              className="text-sm font-semibold tracking-tight text-zinc-100"
            >
              Server &amp; Project Status (Multi-Coolify)
            </h2>
            {snapshot.mockModules.coolify && (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                MOCK
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Stateless-sync active on <span className="text-zinc-300">{snapshot.nodeName}</span>
          </span>
        </div>

        {snapshot.coolify.groups.length === 0 ? (
          <div className="rounded-xl border border-zinc-800/90 bg-[#111114] p-8 text-center text-xs text-zinc-500">
            No Coolify instances configured.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
            {snapshot.coolify.groups.map((group) => (
              <div
                key={group.instance.name}
                className="flex flex-col overflow-hidden rounded-xl border border-zinc-800/90 bg-[#111114]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 bg-[#131317] px-4 py-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        group.instance.reachable
                          ? 'bg-emerald-400'
                          : 'bg-rose-500 animate-pulse'
                      }`}
                      aria-hidden="true"
                    />
                    <h3 className="text-sm font-semibold text-zinc-100">
                      {group.instance.name}
                    </h3>
                    <span className="rounded border border-zinc-700/80 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-400">
                      {group.instance.role}
                    </span>
                  </div>

                  <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                    <span className="text-emerald-400">
                      {group.runningCount} up
                    </span>
                    {group.restartingCount > 0 && (
                      <span className="text-amber-400">
                        {group.restartingCount} warn
                      </span>
                    )}
                    {group.stoppedCount > 0 && (
                      <span className="text-rose-400">
                        {group.stoppedCount} down
                      </span>
                    )}
                    <a
                      href={group.instance.baseUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={`Open Coolify panel: ${group.instance.baseUrl}`}
                      className="inline-flex items-center gap-1 text-zinc-400 hover:text-sky-400"
                    >
                      <span>Panel</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  </div>
                </div>

                {!group.instance.reachable && (
                  <div className="flex items-center gap-2 border-b border-rose-500/25 bg-rose-500/10 px-4 py-2 text-xs text-rose-200">
                    <AlertTriangle
                      className="h-3.5 w-3.5 shrink-0 text-rose-400"
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      Instance unreachable:{' '}
                      {group.instance.errorMessage ?? 'Connection error'}
                    </span>
                  </div>
                )}

                <div className="divide-y divide-zinc-800/70">
                  {group.resources.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-zinc-500">
                      No applications or services reported.
                    </p>
                  ) : (
                    group.resources.map((res) => (
                      <div
                        key={res.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs transition-colors hover:bg-white/[0.02]"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <Box
                            className={`h-3.5 w-3.5 shrink-0 ${
                              res.resourceType === 'application'
                                ? 'text-sky-400'
                                : 'text-violet-400'
                            }`}
                            aria-hidden="true"
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="truncate font-medium text-zinc-100">
                                {res.name}
                              </span>
                              <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500">
                                {res.resourceType === 'application' ? 'app' : 'svc'}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-zinc-500">
                              <span
                                title={
                                  res.lastDeployedAt
                                    ? `Last deployed: ${res.lastDeployedAt}`
                                    : 'No deploy timestamp'
                                }
                                className="inline-flex items-center gap-1"
                              >
                                <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                                {formatRelativeTime(res.lastDeployedAt)}
                              </span>
                              {res.fqdn && (
                                <a
                                  href={res.fqdn}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex max-w-[210px] items-center gap-1 truncate text-zinc-400 hover:text-sky-400"
                                >
                                  <span className="truncate">
                                    {res.fqdn.replace(/^https?:\/\//i, '')}
                                  </span>
                                  <ExternalLink
                                    className="h-2.5 w-2.5 shrink-0"
                                    aria-hidden="true"
                                  />
                                </a>
                              )}
                            </div>
                          </div>
                        </div>

                        <CoolifyStatusPill
                          status={res.status}
                          rawStatus={res.rawStatus}
                        />
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Module 3: UptimeRobot Monitoring */}
      <section
        id="uptime"
        aria-labelledby="uptime-heading"
        className="scroll-mt-20 overflow-hidden rounded-xl border border-zinc-800/90 bg-[#111114]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/90 px-4 py-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2
              id="uptime-heading"
              className="text-sm font-semibold tracking-tight text-zinc-100"
            >
              UptimeRobot Monitors
            </h2>
            {snapshot.mockModules.uptimerobot && (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                MOCK
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
            {snapshot.uptime.monitors.length} monitors &middot; 24h / 7d / 30d ratios
          </span>
        </div>

        <SortableTable
          caption="UptimeRobot monitors status, uptime ratios, and response latency"
          columns={uptimeColumns}
          rows={snapshot.uptime.monitors}
          rowKey={(row) => row.id}
          defaultSortKey="uptime30d"
          defaultSortDirection="ascending"
          emptyMessage="No UptimeRobot monitors synced yet."
        />
      </section>

      {/* Recent Sync Activity Strip */}
      <section
        aria-labelledby="sync-log-heading"
        className="rounded-xl border border-zinc-800/80 bg-[#111114] px-4 py-3"
      >
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
            <h2
              id="sync-log-heading"
              className="text-xs font-medium text-zinc-300"
            >
              Recent Sync Jobs
            </h2>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Daily cron 06:00 &middot; Node: {snapshot.nodeName}
          </span>
        </div>

        {snapshot.recentLogs.length === 0 ? (
          <p className="text-xs text-zinc-500">No sync runs logged yet.</p>
        ) : (
          <ul className="space-y-1 font-mono text-[11px]">
            {snapshot.recentLogs.slice(0, 4).map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded bg-zinc-950/60 px-2.5 py-1.5 text-zinc-400"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      log.status === 'success'
                        ? 'bg-emerald-400'
                        : log.status === 'partial'
                          ? 'bg-amber-400'
                          : 'bg-rose-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="uppercase text-zinc-500">[{log.trigger}]</span>
                  <span className="truncate text-zinc-300">{log.message}</span>
                </div>
                <span className="shrink-0 text-zinc-500 tabular-nums">
                  {log.durationMs}ms &middot; {formatRelativeTime(log.finishedAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
