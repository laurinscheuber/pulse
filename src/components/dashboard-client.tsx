'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import {
  Activity,
  AlertTriangle,
  Box,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  Info,
  Layers,
  MousePointerClick,
  Search,
  Server,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import type {
  DashboardSnapshot,
  GscPropertyOverview,
  SeoPeriodDays,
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
import {
  PREFS_CHANGE_EVENT,
  readStoredSeoPeriod,
  saveSeoPeriod,
} from '@/lib/preferences';
import { TrendBadge } from '@/components/trend-badge';
import { MiniSparkline } from '@/components/mini-sparkline';
import { SortableTable, type TableColumn } from '@/components/sortable-table';
import { HealthHero } from '@/components/health-hero';

interface DashboardClientProps {
  snapshot: DashboardSnapshot;
}

type CoolifyFilter = 'all' | 'issues' | 'running' | 'application' | 'service';
const PERIOD_OPTIONS: SeoPeriodDays[] = [7, 28, 90];

function subscribePrefs(callback: () => void) {
  window.addEventListener(PREFS_CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(PREFS_CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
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
      dot: 'bg-emerald-500',
      badge: 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald',
      label: 'Running',
    },
    restarting: {
      dot: 'bg-amber-500 animate-pulse',
      badge: 'border-amber-500/30 bg-amber-500/10 text-accent-amber',
      label: 'Restarting',
    },
    degraded: {
      dot: 'bg-amber-500',
      badge: 'border-amber-500/30 bg-amber-500/10 text-accent-amber',
      label: 'Degraded',
    },
    stopped: {
      dot: 'bg-rose-500',
      badge: 'border-rose-500/30 bg-rose-500/10 text-accent-rose',
      label: 'Stopped',
    },
    unknown: {
      dot: 'bg-zinc-500',
      badge: 'border-subtle bg-inset text-ink-muted',
      label: 'Unknown',
    },
  };

  const cfg = styles[status] ?? styles.unknown;

  return (
    <span
      title={`Raw status: ${rawStatus}`}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${cfg.badge}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} aria-hidden="true" />
      {cfg.label}
    </span>
  );
}

function UptimeStatusPill({ statusLabel }: { statusLabel: string }) {
  const map: Record<string, { dot: string; badge: string; text: string }> = {
    up: {
      dot: 'bg-emerald-500',
      badge: 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald',
      text: 'Up',
    },
    seems_down: {
      dot: 'bg-amber-500 animate-pulse',
      badge: 'border-amber-500/30 bg-amber-500/10 text-accent-amber',
      text: 'Seems Down',
    },
    down: {
      dot: 'bg-rose-500 animate-pulse',
      badge: 'border-rose-500/30 bg-rose-500/10 text-accent-rose',
      text: 'Down',
    },
    paused: {
      dot: 'bg-zinc-500',
      badge: 'border-subtle bg-inset text-ink-muted',
      text: 'Paused',
    },
    unknown: {
      dot: 'bg-zinc-500',
      badge: 'border-subtle bg-inset text-ink-muted',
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
  if (pct >= 99.9) return 'text-accent-emerald';
  if (pct >= 99.0) return 'text-ink';
  if (pct >= 97.0) return 'text-accent-amber';
  return 'text-accent-rose';
}

export function DashboardClient({ snapshot }: DashboardClientProps) {
  const [dismissedMockNotice, setDismissedMockNotice] = useState(false);
  const [coolifyFilter, setCoolifyFilter] = useState<CoolifyFilter>('all');
  const [coolifySearch, setCoolifySearch] = useState('');

  const seoPeriod = useSyncExternalStore<SeoPeriodDays>(
    subscribePrefs,
    readStoredSeoPeriod,
    () => 28
  );

  const activeMockSources = useMemo(() => {
    const items: string[] = [];
    if (snapshot.mockModules.gsc) items.push('GSC (GSC_SERVICE_ACCOUNT_BASE64)');
    if (snapshot.mockModules.coolify) items.push('Coolify (COOLIFY_INSTANCES_JSON)');
    if (snapshot.mockModules.uptimerobot) items.push('UptimeRobot (UPTIMEROBOT_API_KEY)');
    return items;
  }, [snapshot.mockModules]);

  const activeTotals = snapshot.seo.totals[seoPeriod];
  const criticalIncidents = snapshot.incidents.filter((i) => i.severity === 'critical');
  const warningIncidents = snapshot.incidents.filter((i) => i.severity === 'warning');
  const coolifyIssueCount =
    snapshot.coolify.stoppedResources + snapshot.coolify.restartingResources;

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
          <Link
            href={`/seo/${row.id}`}
            className="group flex items-center gap-2 focus-visible:outline-2 focus-visible:outline-accent-sky"
          >
            <Globe className="h-3.5 w-3.5 shrink-0 text-ink-muted group-hover:text-accent-sky" aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <span className="flex items-center gap-1 truncate font-medium text-ink group-hover:text-accent-sky">
                <span className="truncate">{row.displayName}</span>
                <ChevronRight
                  className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-sky"
                  aria-hidden="true"
                />
              </span>
              <span className="block truncate font-mono text-[10px] text-ink-muted">
                {row.siteUrl}
              </span>
            </div>
          </Link>
        ),
      },
      {
        key: 'clicks',
        label: `Clicks (${seoPeriod}d)`,
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summaries[seoPeriod].clicks,
        render: (row) => {
          const s = row.summaries[seoPeriod];
          return (
            <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
              <span className="font-mono font-medium text-ink">
                {formatFullNumber(s.clicks)}
              </span>
              <TrendBadge delta={s.clicksDeltaPct} compact />
            </div>
          );
        },
      },
      {
        key: 'impressions',
        label: 'Impressions',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summaries[seoPeriod].impressions,
        render: (row) => {
          const s = row.summaries[seoPeriod];
          return (
            <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
              <span className="font-mono text-ink-secondary">
                {formatCompactNumber(s.impressions)}
              </span>
              <TrendBadge delta={s.impressionsDeltaPct} compact />
            </div>
          );
        },
      },
      {
        key: 'ctr',
        label: 'CTR',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summaries[seoPeriod].ctr,
        render: (row) => {
          const s = row.summaries[seoPeriod];
          return (
            <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
              <span className="font-mono text-ink-secondary">
                {formatPercent(s.ctr)}
              </span>
              <TrendBadge delta={s.ctrDeltaPct} compact />
            </div>
          );
        },
      },
      {
        key: 'position',
        label: 'Avg. Pos',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summaries[seoPeriod].avgPosition,
        render: (row) => {
          const s = row.summaries[seoPeriod];
          return (
            <div className="inline-flex flex-col items-end gap-0.5 tabular-nums">
              <span className="font-mono text-ink-secondary">
                {formatPosition(s.avgPosition)}
              </span>
              <TrendBadge
                delta={s.positionDelta}
                suffix=""
                invertPolarity
                compact
              />
            </div>
          );
        },
      },
      {
        key: 'trend',
        label: `${seoPeriod}d Trend`,
        align: 'right',
        render: (row) => (
          <Link
            href={`/seo/${row.id}`}
            aria-label={`Inspect ${row.displayName} SEO details`}
            className="inline-flex items-center justify-end"
          >
            <MiniSparkline
              values={row.sparklines[seoPeriod].map((pt) => pt.clicks)}
              color={
                (row.summaries[seoPeriod].clicksDeltaPct ?? 0) >= 0
                  ? '#0ea5e9'
                  : '#f43f5e'
              }
              width={76}
              height={22}
              ariaLabel={`${seoPeriod}-day clicks sparkline for ${row.displayName}`}
            />
          </Link>
        ),
      },
    ],
    [seoPeriod]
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
              <span className="truncate font-medium text-ink">
                {row.friendlyName}
              </span>
              {row.url && (
                <a
                  href={row.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open ${row.friendlyName}`}
                  className="text-ink-muted hover:text-accent-sky"
                >
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
            <span className="block max-w-[240px] truncate font-mono text-[10px] text-ink-muted">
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
          <span className={`font-mono tabular-nums ${uptimeTone(row.uptime30d)}`}>
            {formatUptimePercent(row.uptime30d)}
          </span>
        ),
      },
      {
        key: 'uptime90d',
        label: '90d',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.uptime90d,
        render: (row) => (
          <span className={`font-mono tabular-nums ${uptimeTone(row.uptime90d)}`}>
            {row.uptime90d > 0 ? formatUptimePercent(row.uptime90d) : '—'}
          </span>
        ),
      },
      {
        key: 'uptime365d',
        label: '365d',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.uptime365d,
        render: (row) => (
          <span
            title={
              row.uptimeAllTime > 0
                ? `All-Time Uptime: ${formatUptimePercent(row.uptimeAllTime)}`
                : undefined
            }
            className={`font-mono font-medium tabular-nums ${uptimeTone(row.uptime365d || row.uptime30d)}`}
          >
            {row.uptime365d > 0 ? formatUptimePercent(row.uptime365d) : '—'}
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
          <span className="font-mono text-ink-secondary tabular-nums">
            {row.avgResponseTimeMs !== null ? `${row.avgResponseTimeMs} ms` : '—'}
          </span>
        ),
      },
      {
        key: 'sparkline',
        label: '24h Ping',
        align: 'right',
        render: (row) => (
          <MiniSparkline
            values={row.responseTimes.map((pt) => pt.value)}
            color={row.statusLabel === 'up' ? '#10b981' : '#f59e0b'}
            width={68}
            height={20}
            ariaLabel={`24-hour latency sparkline for ${row.friendlyName}`}
          />
        ),
      },
    ],
    []
  );

  const filteredCoolifyGroups = useMemo(() => {
    const query = coolifySearch.trim().toLowerCase();
    return snapshot.coolify.groups.map((group) => {
      const resources = group.resources.filter((res) => {
        if (coolifyFilter === 'issues') {
          if (res.status === 'running') return false;
        } else if (coolifyFilter === 'running') {
          if (res.status !== 'running') return false;
        } else if (coolifyFilter === 'application') {
          if (res.resourceType !== 'application') return false;
        } else if (coolifyFilter === 'service') {
          if (res.resourceType !== 'service') return false;
        }

        if (!query) return true;
        return (
          res.name.toLowerCase().includes(query) ||
          (res.fqdn ?? '').toLowerCase().includes(query) ||
          res.rawStatus.toLowerCase().includes(query)
        );
      });
      return { ...group, filteredResources: resources };
    });
  }, [coolifyFilter, coolifySearch, snapshot.coolify.groups]);

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 px-4 py-5 sm:px-6">
      {/* Top System Health Score & Failover Mode Bar */}
      <HealthHero
        health={snapshot.health}
        failover={snapshot.failover}
        upMonitors={snapshot.uptime.upCount}
        totalMonitors={snapshot.uptime.monitors.length}
        runningWorkloads={snapshot.coolify.runningResources}
        totalWorkloads={snapshot.coolify.totalResources}
        reachableNodes={
          snapshot.coolify.groups.filter((g) => g.instance.reachable).length
        }
        totalNodes={snapshot.coolify.groups.length}
      />

      {/* Attention / Incidents Banner (Quiet by default when healthy) */}
      {snapshot.incidents.length > 0 && (
        <section
          role="alert"
          aria-label="Active incidents"
          className={`rounded-xl border px-4 py-3 text-xs ${
            criticalIncidents.length > 0
              ? 'border-rose-500/35 bg-rose-500/10 text-accent-rose'
              : 'border-amber-500/35 bg-amber-500/10 text-accent-amber'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-medium">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {criticalIncidents.length > 0
                  ? `${criticalIncidents.length} critical incident${criticalIncidents.length > 1 ? 's' : ''}`
                  : `${warningIncidents.length} service warning${warningIncidents.length > 1 ? 's' : ''}`}
                {criticalIncidents.length > 0 && warningIncidents.length > 0
                  ? ` · ${warningIncidents.length} warning${warningIncidents.length > 1 ? 's' : ''}`
                  : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {snapshot.incidents.slice(0, 5).map((inc) => (
                <a
                  key={inc.id}
                  href={inc.href}
                  onClick={() => {
                    if (inc.source === 'coolify') setCoolifyFilter('issues');
                  }}
                  title={inc.detail}
                  className="inline-flex items-center gap-1 rounded-md border border-current/25 bg-surface/70 px-2 py-0.5 font-mono text-[11px] hover:bg-surface"
                >
                  <span>{inc.title}</span>
                </a>
              ))}
              {snapshot.incidents.length > 5 && (
                <span className="font-mono text-[11px] opacity-80">
                  +{snapshot.incidents.length - 5} more
                </span>
              )}
            </div>
          </div>
        </section>
      )}

      {activeMockSources.length > 0 && !dismissedMockNotice && (
        <div className="flex items-start justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2.5 text-xs text-accent-amber">
          <div className="flex items-start gap-2.5">
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <span className="font-medium">Mock fallback active: </span>
              <span className="opacity-90">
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
            className="rounded p-0.5 opacity-75 hover:bg-amber-500/15 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Top KPI Strip */}
      <section
        aria-label="Key metrics"
        className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <div className="rounded-xl border border-subtle bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Organic Clicks ({seoPeriod}d)</span>
            <MousePointerClick className="h-4 w-4 text-accent-sky" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
              {formatFullNumber(activeTotals.clicks)}
            </p>
            <TrendBadge delta={activeTotals.clicksDeltaPct} />
          </div>
          <p className="mt-1.5 text-[11px] text-ink-muted">
            vs. previous {seoPeriod}d across {snapshot.seo.properties.length} properties
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Impressions &amp; CTR ({seoPeriod}d)</span>
            <Search className="h-4 w-4 text-accent-violet" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
              {formatCompactNumber(activeTotals.impressions)}
            </p>
            <TrendBadge delta={activeTotals.impressionsDeltaPct} />
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-ink-secondary tabular-nums">
            CTR {formatPercent(activeTotals.ctr)} &middot; Avg. Pos{' '}
            {formatPosition(activeTotals.avgPosition)}
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>UptimeRobot Health</span>
            <ShieldCheck
              className={`h-4 w-4 ${
                snapshot.uptime.downCount > 0
                  ? 'text-accent-rose'
                  : 'text-accent-emerald'
              }`}
              aria-hidden="true"
            />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
              {snapshot.uptime.upCount}
              <span className="text-base font-normal text-ink-muted">
                /{snapshot.uptime.monitors.length}
              </span>
            </p>
            <span
              className={`font-mono text-xs font-medium tabular-nums ${uptimeTone(snapshot.uptime.avgUptime365d)}`}
            >
              {formatUptimePercent(snapshot.uptime.avgUptime365d)} (365d)
            </span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-ink-muted tabular-nums">
            30d avg: {formatUptimePercent(snapshot.uptime.avgUptime30d)} &middot;{' '}
            {snapshot.uptime.avgResponseTimeMs !== null
              ? `${snapshot.uptime.avgResponseTimeMs} ms`
              : '—'}
          </p>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-ink-secondary">
            <span>Coolify Workloads</span>
            <Server className="h-4 w-4 text-accent-emerald" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
              {snapshot.coolify.runningResources}
              <span className="text-base font-normal text-ink-muted">
                /{snapshot.coolify.totalResources}
              </span>
            </p>
            <span className="rounded border border-subtle bg-elevated px-1.5 py-0.5 font-mono text-[11px] text-ink-secondary">
              {snapshot.coolify.groups.length}{' '}
              {snapshot.coolify.groups.length === 1 ? 'node' : 'nodes'}
            </span>
          </div>
          <p className="mt-1.5 font-mono text-[11px] text-ink-muted tabular-nums">
            {snapshot.coolify.restartingResources} restarting &middot;{' '}
            {snapshot.coolify.stoppedResources} stopped
          </p>
        </div>
      </section>

      {/* Module 1: Google Search Console Overview (with 7d / 28d / 90d Switcher) */}
      <section
        id="seo"
        aria-labelledby="seo-heading"
        className="scroll-mt-20 overflow-hidden rounded-xl border border-subtle bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 text-accent-sky" aria-hidden="true" />
            <h2
              id="seo-heading"
              className="text-sm font-semibold tracking-tight text-ink"
            >
              Google Search Console
            </h2>
            <span className="hidden rounded border border-subtle bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-ink-muted sm:inline">
              {seoPeriod}d vs prev {seoPeriod}d
            </span>
            {snapshot.mockModules.gsc && (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-accent-amber">
                MOCK
              </span>
            )}
          </div>

          <div
            role="group"
            aria-label="Overview SEO date range"
            className="inline-flex rounded-lg border border-subtle bg-inset p-0.5"
          >
            {PERIOD_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={seoPeriod === days}
                onClick={() => saveSeoPeriod(days)}
                className={`rounded-md px-2.5 py-0.5 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                  seoPeriod === days
                    ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-subtle'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>

        <SortableTable
          caption={`Google Search Console properties ${seoPeriod}-day performance overview`}
          columns={seoColumns}
          rows={snapshot.seo.properties}
          rowKey={(row) => row.id}
          defaultSortKey="clicks"
          defaultSortDirection="descending"
          emptyMessage="No Search Console properties synced yet."
        />
      </section>

      {/* Module 2: UptimeRobot Monitoring (24h / 7d / 30d / 90d / 365d) */}
      <section
        id="uptime"
        aria-labelledby="uptime-heading"
        className="scroll-mt-20 overflow-hidden rounded-xl border border-subtle bg-surface"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-accent-emerald" aria-hidden="true" />
            <h2
              id="uptime-heading"
              className="text-sm font-semibold tracking-tight text-ink"
            >
              UptimeRobot Monitors
            </h2>
            {snapshot.mockModules.uptimerobot && (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-accent-amber">
                MOCK
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {snapshot.uptime.monitors.length} monitors &middot; 24h / 7d / 30d / 90d / 365d
          </span>
        </div>

        <SortableTable
          caption="UptimeRobot monitors status, 24h to 365d uptime ratios, and latency"
          columns={uptimeColumns}
          rows={snapshot.uptime.monitors}
          rowKey={(row) => row.id}
          defaultSortKey="uptime365d"
          defaultSortDirection="ascending"
          emptyMessage="No UptimeRobot monitors synced yet."
        />
      </section>

      {/* Module 3: Multi-Coolify Server & Project Status (Filterable & Compact for 30+ apps) */}
      <section
        id="servers"
        aria-labelledby="servers-heading"
        className="scroll-mt-20 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-accent-emerald" aria-hidden="true" />
            <h2
              id="servers-heading"
              className="text-sm font-semibold tracking-tight text-ink"
            >
              Server &amp; Project Status (Multi-Coolify)
            </h2>
            {snapshot.mockModules.coolify && (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-accent-amber">
                MOCK
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Filter Coolify workloads"
              className="inline-flex flex-wrap rounded-lg border border-subtle bg-inset p-0.5 text-[11px]"
            >
              {(
                [
                  { id: 'all', label: `All (${snapshot.coolify.totalResources})` },
                  {
                    id: 'issues',
                    label: `Issues (${coolifyIssueCount})`,
                    highlight: coolifyIssueCount > 0,
                  },
                  {
                    id: 'running',
                    label: `Running (${snapshot.coolify.runningResources})`,
                  },
                  { id: 'application', label: 'Apps' },
                  { id: 'service', label: 'Services' },
                ] as Array<{
                  id: CoolifyFilter;
                  label: string;
                  highlight?: boolean;
                }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={coolifyFilter === tab.id}
                  onClick={() => setCoolifyFilter(tab.id)}
                  className={`rounded-md px-2 py-0.5 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                    coolifyFilter === tab.id
                      ? 'bg-surface text-ink shadow-xs ring-1 ring-subtle'
                      : tab.highlight
                        ? 'text-accent-amber hover:text-ink'
                        : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter Coolify apps and services"
                enterKeyHint="search"
                value={coolifySearch}
                onChange={(e) => setCoolifySearch(e.target.value)}
                placeholder="Filter workloads…"
                className="w-40 rounded-lg border border-subtle bg-surface py-1 pl-8 pr-2.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent-sky focus:outline-none sm:w-48"
              />
            </div>
          </div>
        </div>

        {filteredCoolifyGroups.length === 0 ? (
          <div className="rounded-xl border border-subtle bg-surface p-8 text-center text-xs text-ink-muted">
            No Coolify instances configured.
          </div>
        ) : (
          <div
            className={`grid grid-cols-1 gap-4 ${
              filteredCoolifyGroups.length > 1 ? 'xl:grid-cols-2' : ''
            }`}
          >
            {filteredCoolifyGroups.map((group) => {
              const useTwoColGrid =
                filteredCoolifyGroups.length === 1 &&
                group.filteredResources.length > 6;

              return (
                <div
                  key={group.instance.name}
                  className="flex flex-col overflow-hidden rounded-xl border border-subtle bg-surface"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle bg-elevated px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          group.instance.reachable
                            ? 'bg-emerald-500'
                            : 'bg-rose-500 animate-pulse'
                        }`}
                        aria-hidden="true"
                      />
                      <h3 className="text-sm font-semibold text-ink">
                        {group.instance.name}
                      </h3>
                      <span className="rounded border border-subtle bg-surface px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-ink-muted">
                        {group.instance.role}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 font-mono text-[11px] tabular-nums">
                      <span className="text-accent-emerald">
                        {group.runningCount} up
                      </span>
                      {group.restartingCount > 0 && (
                        <span className="text-accent-amber">
                          {group.restartingCount} warn
                        </span>
                      )}
                      {group.stoppedCount > 0 && (
                        <span className="text-accent-rose">
                          {group.stoppedCount} down
                        </span>
                      )}
                      <a
                        href={group.instance.baseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Open Coolify panel: ${group.instance.baseUrl}`}
                        className="inline-flex items-center gap-1 text-ink-secondary hover:text-accent-sky"
                      >
                        <span>Panel</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>

                  {!group.instance.reachable && (
                    <div className="flex items-center gap-2 border-b border-rose-500/25 bg-rose-500/10 px-4 py-2 text-xs text-accent-rose">
                      <AlertTriangle
                        className="h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        Instance unreachable:{' '}
                        {group.instance.errorMessage ?? 'Connection error'}
                      </span>
                    </div>
                  )}

                  {group.filteredResources.length === 0 ? (
                    <p className="px-4 py-6 text-center text-xs text-ink-muted">
                      {group.resources.length === 0
                        ? 'No applications or services reported.'
                        : 'No workloads match the current filter.'}
                    </p>
                  ) : (
                    <div
                      className={`max-h-[460px] overflow-y-auto ${
                        useTwoColGrid
                          ? 'grid grid-cols-1 divide-y divide-subtle md:grid-cols-2 md:divide-y-0'
                          : 'divide-y divide-subtle'
                      }`}
                    >
                      {group.filteredResources.map((res) => (
                        <div
                          key={res.id}
                          className={`flex items-center justify-between gap-2 px-4 py-2.5 text-xs transition-colors hover:bg-elevated/70 ${
                            useTwoColGrid
                              ? 'md:border-b md:border-r md:border-subtle md:even:border-r-0'
                              : ''
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <Box
                              className={`h-3.5 w-3.5 shrink-0 ${
                                res.resourceType === 'application'
                                  ? 'text-accent-sky'
                                  : 'text-accent-violet'
                              }`}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-medium text-ink">
                                  {res.name}
                                </span>
                                <span className="rounded border border-subtle bg-inset px-1 py-0.2 font-mono text-[10px] text-ink-muted">
                                  {res.resourceType === 'application' ? 'app' : 'svc'}
                                </span>
                              </div>
                              <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-ink-muted">
                                <span
                                  title={
                                    res.lastDeployedAt
                                      ? `Last deployed: ${res.lastDeployedAt}`
                                      : 'No deploy timestamp'
                                  }
                                  className="inline-flex shrink-0 items-center gap-1"
                                >
                                  <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                                  {formatRelativeTime(res.lastDeployedAt)}
                                </span>
                                {res.fqdn && (
                                  <a
                                    href={res.fqdn}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex max-w-[200px] items-center gap-1 truncate text-ink-secondary hover:text-accent-sky"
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
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Sync Activity Strip */}
      <section
        aria-labelledby="sync-log-heading"
        className="rounded-xl border border-subtle bg-surface px-4 py-3"
      >
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
            <h2
              id="sync-log-heading"
              className="text-xs font-medium text-ink-secondary"
            >
              Recent Sync &amp; Health Checks
            </h2>
          </div>
          <span className="font-mono text-[11px] text-ink-muted">
            Full sync 06:00 &middot; Health check every 15m &middot; Node:{' '}
            {snapshot.nodeName}
          </span>
        </div>

        {snapshot.recentLogs.length === 0 ? (
          <p className="text-xs text-ink-muted">No sync runs logged yet.</p>
        ) : (
          <ul className="space-y-1 font-mono text-[11px]">
            {snapshot.recentLogs.slice(0, 4).map((log) => (
              <li
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded bg-inset px-2.5 py-1.5 text-ink-secondary"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      log.status === 'success'
                        ? 'bg-emerald-500'
                        : log.status === 'partial'
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="uppercase text-ink-muted">[{log.trigger}]</span>
                  <span className="truncate text-ink">{log.message}</span>
                </div>
                <span className="shrink-0 text-ink-muted tabular-nums">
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
