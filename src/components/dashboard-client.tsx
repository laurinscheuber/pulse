'use client';

import { useMemo, useState, useSyncExternalStore, type CSSProperties } from 'react';
import Link from 'next/link';
import {
  Activity,
  ChevronDown,
  ChevronRight,
  Clock,
  Cloud,
  ExternalLink,
  HardDrive,
  Info,
  Layers,
  Lock,
  Search,
  Server,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Star,
  Terminal,
  X,
  Zap,
} from 'lucide-react';
import type { SslCertificateRow } from '@/db/schema';
import type { HostMetricsSnapshot } from '@/lib/host-metrics';
import type {
  DashboardSnapshot,
  DomainPortfolioRow,
  GscPropertyOverview,
  SeoPeriodDays,
  UptimeMonitorView,
} from '@/lib/queries';
import { buildUnifiedFleet, type FleetProject } from '@/lib/fleet';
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
  readCriticalOverrides,
  readStoredSeoPeriod,
  saveSeoPeriod,
  toggleCriticalProject,
} from '@/lib/preferences';
import { TrendBadge } from '@/components/trend-badge';
import { MiniSparkline } from '@/components/mini-sparkline';
import { SortableTable, type TableColumn } from '@/components/sortable-table';
import { HealthHero } from '@/components/health-hero';
import { SiteIcon } from '@/components/site-icon';

interface DashboardClientProps {
  snapshot: DashboardSnapshot;
}

type FleetFilter = 'critical' | 'all' | 'vps' | 'mac' | 'issues';
const PERIOD_OPTIONS: SeoPeriodDays[] = [7, 28, 90];
const EMPTY_OVERRIDES: Record<string, boolean> = {};

function subscribePrefs(callback: () => void) {
  window.addEventListener(PREFS_CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(PREFS_CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function ContainerStatusPill({
  status,
  hasNoHealthcheck,
  rawStatus,
}: {
  status: string;
  hasNoHealthcheck: boolean;
  rawStatus: string;
}) {
  if (status === 'running' && hasNoHealthcheck) {
    return (
      <span
        title={`Raw status: ${rawStatus} — add a Docker healthcheck to monitor process health`}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/8 px-2 py-0.5 text-[11px] font-medium text-accent-amber"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
        Running · No check
      </span>
    );
  }

  const styles: Record<string, { dot: string; badge: string; label: string }> = {
    running: {
      dot: 'bg-emerald-500',
      badge: 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald',
      label: 'Healthy',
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

function formatGiB(bytes: number): string {
  return `${(bytes / 1024 ** 3).toFixed(1)}G`;
}

function formatDurationCompact(sec: number | null): string {
  if (sec === null || sec < 0) return 'ongoing';
  if (sec < 60) return `${sec}s`;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

function metricBarColor(pct: number): string {
  if (pct >= 90) return 'bg-rose-500';
  if (pct >= 75) return 'bg-amber-500';
  return 'bg-emerald-500';
}

function HostMetricsBar({ metrics }: { metrics: HostMetricsSnapshot }) {
  const rows: Array<{ label: string; pct: number; detail: string }> = [
    {
      label: 'CPU',
      pct: metrics.cpuLoadPct,
      detail: `${Math.round(metrics.cpuLoadPct)}% (Load ${metrics.load1m.toFixed(2)} / ${metrics.cpus}c)`,
    },
    {
      label: 'RAM',
      pct: metrics.memUsedPct,
      detail: `${formatGiB(metrics.memUsedBytes)} / ${formatGiB(metrics.memTotalBytes)}`,
    },
  ];
  if (
    metrics.diskUsedPct !== null &&
    metrics.diskUsedBytes !== null &&
    metrics.diskTotalBytes !== null
  ) {
    rows.push({
      label: 'Disk',
      pct: metrics.diskUsedPct,
      detail: `${formatGiB(metrics.diskUsedBytes)} / ${formatGiB(metrics.diskTotalBytes)}`,
    });
  }

  return (
    <div
      className={`mt-2.5 grid gap-2.5 border-t border-subtle/80 pt-2.5 ${
        rows.length === 2 ? 'grid-cols-2' : 'grid-cols-3'
      }`}
    >
      {rows.map((r) => (
        <div key={r.label} title={`${r.label}: ${r.detail}`}>
          <div className="flex items-baseline justify-between font-mono text-[10px] tabular-nums">
            <span className="text-ink-muted">{r.label}</span>
            <span
              className={
                r.pct >= 90
                  ? 'font-medium text-accent-rose'
                  : r.pct >= 75
                    ? 'font-medium text-accent-amber'
                    : 'text-ink-secondary'
              }
            >
              {Math.round(r.pct)}%
            </span>
          </div>
          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-inset">
            <div
              className={`h-full rounded-full ${metricBarColor(r.pct)}`}
              style={{ width: `${Math.min(100, Math.max(2, r.pct))}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function SslBadge({ cert }: { cert: SslCertificateRow | null }) {
  if (!cert) {
    return <span className="font-mono text-[11px] text-ink-muted">—</span>;
  }
  if (!cert.valid || (cert.daysRemaining !== null && cert.daysRemaining < 0)) {
    return (
      <span
        title={cert.error ?? 'Certificate invalid or expired'}
        className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-rose"
      >
        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
        Invalid
      </span>
    );
  }
  const days = cert.daysRemaining ?? 0;
  const expiring = days <= 14;
  return (
    <span
      title={`${cert.issuer ?? 'TLS'} · Valid until ${cert.validTo ? new Date(cert.validTo).toLocaleDateString('de-CH') : 'unknown'}`}
      className={`inline-flex items-center gap-1 font-mono text-[11px] tabular-nums ${
        expiring ? 'font-medium text-accent-amber' : 'text-accent-emerald'
      }`}
    >
      <Lock className="h-3 w-3 opacity-80" aria-hidden="true" />
      {days}d
    </span>
  );
}

export function DashboardClient({ snapshot }: DashboardClientProps) {
  const [dismissedMockNotice, setDismissedMockNotice] = useState(false);
  const [fleetFilter, setFleetFilter] = useState<FleetFilter>('critical');
  const [fleetSearch, setFleetSearch] = useState('');

  const seoPeriod = useSyncExternalStore<SeoPeriodDays>(
    subscribePrefs,
    readStoredSeoPeriod,
    () => 28
  );
  const criticalOverrides = useSyncExternalStore<Record<string, boolean>>(
    subscribePrefs,
    readCriticalOverrides,
    () => EMPTY_OVERRIDES
  );

  const fleet = useMemo(
    () =>
      buildUnifiedFleet({
        groups: snapshot.coolify.groups,
        monitors: snapshot.uptime.monitors,
        seoProperties: snapshot.seo.properties,
        sslCertificates: snapshot.ssl.certificates,
        failover: snapshot.failover,
      }),
    [
      snapshot.coolify.groups,
      snapshot.uptime.monitors,
      snapshot.seo.properties,
      snapshot.ssl.certificates,
      snapshot.failover,
    ]
  );

  const isCriticalProject = useMemo(() => {
    return (item: FleetProject) =>
      criticalOverrides[item.key] !== undefined
        ? criticalOverrides[item.key]
        : item.isDefaultCritical;
  }, [criticalOverrides]);

  const fleetCounts = useMemo(() => {
    let critical = 0;
    let vps = 0;
    let mac = 0;
    let issues = 0;
    for (const item of fleet) {
      if (isCriticalProject(item)) critical += 1;
      if (item.hosts.some((h) => h.instanceRole === 'primary')) vps += 1;
      if (item.hosts.some((h) => h.instanceRole !== 'primary')) mac += 1;
      if (
        item.overallStatus !== 'running' ||
        item.uptime?.statusLabel === 'down' ||
        item.uptime?.statusLabel === 'seems_down'
      ) {
        issues += 1;
      }
    }
    return { critical, all: fleet.length, vps, mac, issues };
  }, [fleet, isCriticalProject]);

  const filteredFleet = useMemo(() => {
    const q = fleetSearch.trim().toLowerCase();
    return fleet.filter((item) => {
      if (fleetFilter === 'critical' && !isCriticalProject(item)) return false;
      if (
        fleetFilter === 'vps' &&
        !item.hosts.some((h) => h.instanceRole === 'primary')
      ) {
        return false;
      }
      if (
        fleetFilter === 'mac' &&
        !item.hosts.some((h) => h.instanceRole !== 'primary')
      ) {
        return false;
      }
      if (
        fleetFilter === 'issues' &&
        item.overallStatus === 'running' &&
        item.uptime?.statusLabel !== 'down' &&
        item.uptime?.statusLabel !== 'seems_down'
      ) {
        return false;
      }

      if (!q) return true;
      return (
        item.displayName.toLowerCase().includes(q) ||
        (item.hostname ?? '').toLowerCase().includes(q) ||
        item.hosts.some((h) => h.instanceName.toLowerCase().includes(q)) ||
        item.activeOrigin.label.toLowerCase().includes(q)
      );
    });
  }, [fleet, fleetFilter, fleetSearch, isCriticalProject]);

  const activeMockSources = useMemo(() => {
    const items: string[] = [];
    if (snapshot.mockModules.gsc) items.push('GSC');
    if (snapshot.mockModules.coolify) items.push('Coolify');
    if (snapshot.mockModules.uptimerobot) items.push('UptimeRobot');
    return items;
  }, [snapshot.mockModules]);

  const activeTotals = snapshot.seo.totals[seoPeriod];
  const criticalIncidents = snapshot.incidents.filter((i) => i.severity === 'critical');
  const warningIncidents = snapshot.incidents.filter((i) => i.severity === 'warning');

  const fleetColumns = useMemo<TableColumn<FleetProject>[]>(
    () => [
      {
        key: 'displayName',
        label: 'Project',
        sortable: true,
        sortType: 'string',
        isRowHeader: true,
        sortValue: (row) => row.displayName,
        render: (row) => {
          const pinned = isCriticalProject(row);
          return (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => toggleCriticalProject(row.key, !pinned)}
                aria-label={
                  pinned
                    ? `Unpin ${row.displayName} from Critical`
                    : `Pin ${row.displayName} to Critical`
                }
                title={pinned ? 'Business-critical (click to unpin)' : 'Pin to Critical'}
                className={`icon-hit-expand shrink-0 rounded p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                  pinned
                    ? 'text-accent-amber hover:opacity-80'
                    : 'text-ink-muted/35 hover:text-ink-secondary'
                }`}
              >
                <Star
                  className="h-3.5 w-3.5"
                  fill={pinned ? 'currentColor' : 'none'}
                  aria-hidden="true"
                />
              </button>

              <SiteIcon
                host={row.primaryUrl}
                label={row.displayName}
                kind={row.resourceType === 'service' ? 'service' : 'site'}
                size="md"
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span
                    title={row.rawNames.join(' · ')}
                    className="truncate font-medium text-ink"
                  >
                    {row.displayName}
                  </span>
                  {row.resourceType === 'service' && (
                    <span className="shrink-0 rounded border border-subtle bg-inset px-1 py-0.2 font-mono text-[9px] uppercase text-ink-muted">
                      DB/Svc
                    </span>
                  )}
                  {row.primaryUrl && (
                    <a
                      href={row.primaryUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${row.displayName}`}
                      className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-ink-muted hover:bg-elevated hover:text-accent-sky"
                    >
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                  {row.seoProperty && (
                    <Link
                      href={`/seo/${row.seoProperty.id}`}
                      title={`View SEO analytics for ${row.seoProperty.displayName}`}
                      aria-label={`SEO details for ${row.displayName}`}
                      className="inline-flex min-h-6 shrink-0 items-center rounded px-1.5 font-mono text-[10px] text-accent-sky hover:bg-accent-sky/10"
                    >
                      SEO
                    </Link>
                  )}
                </div>
                {row.hostname && (
                  <span className="block max-w-full truncate font-mono text-[10px] text-ink-muted sm:max-w-[260px]">
                    {row.hostname}
                  </span>
                )}
              </div>
            </div>
          );
        },
      },
      {
        key: 'hosts',
        label: 'Hosted On',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => (row.isDualNode ? 2 : row.hosts[0]?.instanceRole === 'primary' ? 1 : 0),
        render: (row) => (
          <div className="flex flex-wrap items-center gap-1">
            {row.hosts.map((h) => {
              const isPrimary = h.instanceRole === 'primary';
              return (
                <span
                  key={h.resourceId}
                  title={`${h.instanceName}: ${h.rawStatus}`}
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] ${
                    isPrimary
                      ? 'border-subtle bg-elevated text-ink-secondary'
                      : 'border-accent-sky/30 bg-accent-sky/10 text-accent-sky'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      h.status === 'running'
                        ? 'bg-emerald-500'
                        : h.status === 'restarting'
                          ? 'bg-amber-500'
                          : 'bg-rose-500'
                    }`}
                    aria-hidden="true"
                  />
                  {isPrimary ? 'VPS' : 'Mac mini'}
                </span>
              );
            })}
            {row.isDualNode && (
              <span
                title="Active-Passive Failover configured"
                className="inline-flex items-center gap-0.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[9px] font-medium text-accent-emerald"
              >
                <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
                HA
              </span>
            )}
          </div>
        ),
      },
      {
        key: 'activeOrigin',
        label: 'Serving From',
        sortable: true,
        sortType: 'string',
        sortValue: (row) => row.activeOrigin.label,
        render: (row) =>
          row.activeOrigin.isFailoverActive ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-amber">
              <Zap className="h-3 w-3 animate-pulse" aria-hidden="true" />
              Mac mini (Failover)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-ink-secondary">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  row.activeOrigin.role === 'primary' ? 'bg-emerald-500' : 'bg-accent-sky'
                }`}
                aria-hidden="true"
              />
              {row.activeOrigin.label}
            </span>
          ),
      },
      {
        key: 'overallStatus',
        label: 'Container',
        sortable: true,
        sortType: 'string',
        sortValue: (row) => row.overallStatus,
        render: (row) => (
          <ContainerStatusPill
            status={row.overallStatus}
            hasNoHealthcheck={row.hasNoHealthcheck}
            rawStatus={row.hosts.map((h) => `${h.instanceName}: ${h.rawStatus}`).join(' | ')}
          />
        ),
      },
      {
        key: 'ssl',
        label: 'SSL',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) =>
          row.ssl ? (row.ssl.valid ? (row.ssl.daysRemaining ?? 999) : -1) : 9999,
        render: (row) => <SslBadge cert={row.ssl} />,
      },
      {
        key: 'uptime',
        label: 'Uptime & Ping',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.uptime?.uptime30d ?? -1,
        render: (row) => {
          if (!row.uptime) {
            return (
              <span className="font-mono text-[11px] text-ink-muted">—</span>
            );
          }
          const up = row.uptime;
          return (
            <div className="inline-flex items-center justify-end gap-2 font-mono text-[11px] tabular-nums">
              <span
                className={`font-medium ${
                  up.statusLabel === 'down'
                    ? 'text-accent-rose'
                    : uptimeTone(up.uptime30d)
                }`}
              >
                {formatUptimePercent(up.uptime30d)}
              </span>
              {up.avgResponseTimeMs !== null && (
                <span className="text-ink-muted">{up.avgResponseTimeMs}ms</span>
              )}
            </div>
          );
        },
      },
    ],
    [isCriticalProject]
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
          <div className="flex items-center gap-2">
            <SiteIcon host={row.url} label={row.friendlyName} size="sm" />
            <span className="truncate font-medium text-ink">
              {row.friendlyName}
            </span>
            {row.url && (
              <a
                href={row.url}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${row.friendlyName}`}
                className="icon-hit-expand shrink-0 text-ink-muted hover:text-accent-sky"
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            )}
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
                ? `All-Time: ${formatUptimePercent(row.uptimeAllTime)}`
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
        label: 'Ping',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.avgResponseTimeMs ?? 999999,
        render: (row) => (
          <span className="font-mono text-ink-secondary tabular-nums">
            {row.avgResponseTimeMs !== null ? `${row.avgResponseTimeMs}ms` : '—'}
          </span>
        ),
      },
      {
        key: 'sparkline',
        label: 'Trend',
        align: 'right',
        render: (row) => (
          <MiniSparkline
            values={row.responseTimes.map((pt) => pt.value)}
            color={row.statusLabel === 'up' ? '#10b981' : '#f59e0b'}
            width={64}
            height={18}
            ariaLabel={`24-hour latency sparkline for ${row.friendlyName}`}
          />
        ),
      },
    ],
    []
  );

  const domainColumns = useMemo<TableColumn<DomainPortfolioRow>[]>(
    () => [
      {
        key: 'domain',
        label: 'Domain',
        sortable: true,
        sortType: 'string',
        isRowHeader: true,
        sortValue: (row) => row.domain,
        render: (row) => (
          <div className="flex items-center gap-2">
            <SiteIcon host={row.domain} label={row.domain} size="sm" />
            <a
              href={`https://${row.domain}`}
              target="_blank"
              rel="noopener noreferrer"
              className="truncate font-medium text-ink hover:text-accent-sky"
            >
              {row.domain}
            </a>
          </div>
        ),
      },
      {
        key: 'registrar',
        label: 'Registrar',
        sortable: true,
        sortType: 'string',
        sortValue: (row) => row.registrar ?? 'zzz',
        render: (row) => {
          if (!row.registrar) {
            return <span className="font-mono text-[11px] text-ink-muted">—</span>;
          }
          const isInfomaniak = row.registrar === 'Infomaniak';
          const isCloudflare = row.registrar === 'Cloudflare';
          const badgeClass = isCloudflare
            ? 'border-accent-sky/30 bg-accent-sky/10 text-accent-sky'
            : isInfomaniak
              ? 'border-subtle bg-elevated text-ink-secondary'
              : 'border-violet-500/30 bg-violet-500/10 text-accent-violet';
          const tip = [
            `Purchased at ${row.registrarRaw ?? row.registrar}`,
            row.locked ? 'Transfer lock active' : null,
            row.registrarUrl ?? null,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <span
              title={tip}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium ${badgeClass}`}
            >
              {row.registrar}
            </span>
          );
        },
      },
      {
        key: 'dnsProvider',
        label: 'DNS / NS',
        sortable: true,
        sortType: 'string',
        sortValue: (row) => row.dnsProvider ?? 'zzz',
        render: (row) => {
          if (!row.dnsProvider) {
            return <span className="font-mono text-[11px] text-ink-muted">—</span>;
          }
          const isCfDns = row.dnsProvider === 'Cloudflare';
          const cfPending =
            Boolean(row.cloudflareZone) &&
            !isCfDns &&
            row.cfZoneStatus !== 'active';
          const nsList =
            row.nameservers.length > 0
              ? `NS: ${row.nameservers.join(', ')}`
              : 'Live NS lookup pending';
          const tip = [
            isCfDns && row.cloudflareZone
              ? `Cloudflare DNS & Edge (${row.cloudflareZone.plan ?? 'Active'})`
              : `DNS managed by ${row.dnsProvider}`,
            nsList,
            cfPending ? 'Cloudflare zone is pending NS delegation' : null,
          ]
            .filter(Boolean)
            .join(' · ');

          return (
            <span
              title={tip}
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium ${
                isCfDns
                  ? 'border-accent-sky/35 bg-accent-sky/12 text-accent-sky'
                  : 'border-subtle bg-inset text-ink-secondary'
              }`}
            >
              {isCfDns && <Cloud className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
              <span>{row.dnsProvider}</span>
            </span>
          );
        },
      },
      {
        key: 'daysRemaining',
        label: 'Renewal',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.daysRemaining ?? 99999,
        render: (row) => {
          if (row.daysRemaining === null) {
            return <span className="font-mono text-[11px] text-ink-muted">—</span>;
          }
          const d = row.daysRemaining;
          const tone =
            d <= 14
              ? 'font-semibold text-accent-rose'
              : d <= 60
                ? 'font-medium text-accent-amber'
                : 'text-ink-secondary';
          return (
            <span
              title={
                row.expiredAt
                  ? `Expires ${new Date(row.expiredAt).toLocaleDateString('de-CH')}`
                  : undefined
              }
              className={`font-mono text-[11px] tabular-nums ${tone}`}
            >
              {d}d
            </span>
          );
        },
      },
      {
        key: 'ssl',
        label: 'SSL',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) =>
          row.ssl ? (row.ssl.valid ? (row.ssl.daysRemaining ?? 999) : -1) : 9999,
        render: (row) => <SslBadge cert={row.ssl} />,
      },
      {
        key: 'requests7d',
        label: 'Edge 7d',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.cloudflareZone?.requests7d ?? -1,
        render: (row) => {
          const cf = row.cloudflareZone;
          if (!cf) {
            return <span className="font-mono text-[11px] text-ink-muted">—</span>;
          }
          return (
            <div className="inline-flex items-center justify-end gap-1.5 font-mono text-[11px] tabular-nums">
              <span className="font-medium text-ink">
                {formatCompactNumber(cf.requests7d)}
              </span>
              <span className="text-[10px] text-ink-muted">
                ({formatCompactNumber(cf.uniques7d)} uniq)
              </span>
            </div>
          );
        },
      },
      {
        key: 'cacheHitPct',
        label: 'Cache',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.cacheHitPct ?? -1,
        render: (row) =>
          row.cacheHitPct !== null ? (
            <span className="font-mono text-[11px] text-ink-secondary tabular-nums">
              {row.cacheHitPct.toFixed(1)}%
            </span>
          ) : (
            <span className="font-mono text-[11px] text-ink-muted">—</span>
          ),
      },
      {
        key: 'threats7d',
        label: 'Threats 7d',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.cloudflareZone?.threats7d ?? -1,
        render: (row) => {
          const cf = row.cloudflareZone;
          if (!cf) {
            return <span className="font-mono text-[11px] text-ink-muted">—</span>;
          }
          if (cf.threats7d === 0) {
            return <span className="font-mono text-[11px] text-ink-muted">0</span>;
          }
          return (
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-amber tabular-nums">
              <Shield className="h-2.5 w-2.5" aria-hidden="true" />
              {formatFullNumber(cf.threats7d)}
            </span>
          );
        },
      },
    ],
    []
  );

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
            <SiteIcon host={row.siteUrl} label={row.displayName} size="sm" />
            <span className="truncate font-medium text-ink group-hover:text-accent-sky">
              {row.displayName}
            </span>
            <ChevronRight
              className="h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-accent-sky"
              aria-hidden="true"
            />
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
            <div className="inline-flex items-center justify-end gap-2 tabular-nums">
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
        label: 'Impr.',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summaries[seoPeriod].impressions,
        render: (row) => {
          const s = row.summaries[seoPeriod];
          return (
            <div className="inline-flex items-center justify-end gap-2 tabular-nums">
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
        render: (row) => (
          <span className="font-mono text-ink-secondary tabular-nums">
            {formatPercent(row.summaries[seoPeriod].ctr)}
          </span>
        ),
      },
      {
        key: 'position',
        label: 'Pos.',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.summaries[seoPeriod].avgPosition,
        render: (row) => {
          const s = row.summaries[seoPeriod];
          return (
            <div className="inline-flex items-center justify-end gap-1.5 tabular-nums">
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
        label: `${seoPeriod}d`,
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
                  ? 'var(--accent-sky)'
                  : '#f43f5e'
              }
              width={68}
              height={18}
              ariaLabel={`${seoPeriod}-day clicks sparkline for ${row.displayName}`}
            />
          </Link>
        ),
      },
    ],
    [seoPeriod]
  );

  const criticalReadiness = useMemo(() => {
    const critApps = fleet.filter(
      (item) => isCriticalProject(item) && item.resourceType === 'application'
    );
    const total = critApps.length;
    return {
      total,
      dualNode: critApps.filter((i) => i.isDualNode).length,
      monitored: critApps.filter((i) => Boolean(i.uptime)).length,
      healthchecked: critApps.filter((i) => !i.hasNoHealthcheck).length,
      sslValid: critApps.filter((i) => Boolean(i.ssl?.valid)).length,
    };
  }, [fleet, isCriticalProject]);

  return (
    <main className="pulse-main mx-auto flex max-w-[1440px] flex-col gap-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] pt-4 sm:px-6">
      {/* Compact Top Health & Failover Strip */}
      <HealthHero
        health={snapshot.health}
        failover={snapshot.failover}
        upMonitors={snapshot.uptime.upCount}
        totalMonitors={snapshot.uptime.monitors.length}
        avgUptime365d={snapshot.uptime.avgUptime365d}
        runningWorkloads={snapshot.coolify.runningResources}
        totalWorkloads={snapshot.coolify.totalResources}
        reachableNodes={
          snapshot.coolify.groups.filter((g) => g.instance.reachable).length
        }
        totalNodes={snapshot.coolify.groups.length}
        sslValid={snapshot.ssl.validCount}
        sslTotal={snapshot.ssl.certificates.length}
        sslHasIssues={
          snapshot.ssl.invalidCount > 0 || snapshot.ssl.expiringSoonCount > 0
        }
      />

      {/* Active Incidents Banner (only rendered when something is actually wrong, with Cause + How to Fix) */}
      {snapshot.incidents.length > 0 && (
        <section
          role="alert"
          aria-label="Active incidents"
          className={`pulse-card border p-3.5 text-xs ${
            criticalIncidents.length > 0
              ? 'border-rose-500/35 bg-rose-500/8 text-accent-rose'
              : 'border-amber-500/35 bg-amber-500/8 text-accent-amber'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {criticalIncidents.length > 0
                  ? `${criticalIncidents.length} critical`
                  : `${warningIncidents.length} warning`}
                {criticalIncidents.length > 0 && warningIncidents.length > 0
                  ? ` · ${warningIncidents.length} warning`
                  : ''}
              </span>
            </div>
            <span className="font-mono text-[10px] opacity-80">
              Active apps &amp; infrastructure
            </span>
          </div>

          <div className="mt-2.5 space-y-2">
            {snapshot.incidents.map((inc) => (
              <div
                key={inc.id}
                className="rounded-lg border border-current/20 bg-surface/85 px-3 py-2.5 text-ink"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${
                        inc.severity === 'critical'
                          ? 'bg-rose-500/15 text-accent-rose'
                          : 'bg-amber-500/15 text-accent-amber'
                      }`}
                    >
                      {inc.severity}
                    </span>
                    <span className="font-semibold text-ink">{inc.title}</span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {inc.actionUrl && (
                      <a
                        href={inc.actionUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-subtle bg-elevated px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary hover:border-accent-sky/60 hover:text-accent-sky sm:px-2 sm:py-0.5 sm:text-[10px]"
                      >
                        <span>{inc.actionLabel ?? 'Open'}</span>
                        <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                      </a>
                    )}
                    <a
                      href={inc.source === 'coolify' ? '#fleet' : inc.href}
                      onClick={() => {
                        if (inc.source === 'coolify') setFleetFilter('issues');
                      }}
                      className="rounded-md border border-subtle bg-inset px-2.5 py-1.5 font-mono text-[11px] text-ink-secondary hover:text-ink sm:px-2 sm:py-0.5 sm:text-[10px]"
                    >
                      Inspect &rarr;
                    </a>
                  </div>
                </div>

                <p className="mt-1.5 break-words font-mono text-[11px] text-ink-secondary">
                  {inc.detail}
                </p>
                <p className="mt-1 break-words text-[11px] text-ink-muted">
                  <strong className="font-medium text-ink-secondary">How to fix:</strong>{' '}
                  {inc.remediation}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {activeMockSources.length > 0 && !dismissedMockNotice && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/8 px-3.5 py-2 text-xs text-accent-amber">
          <div className="flex items-center gap-2">
            <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>Mock mode: {activeMockSources.join(', ')}</span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedMockNotice(true)}
            aria-label="Dismiss mock notice"
            className="rounded p-0.5 opacity-75 hover:opacity-100"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* SECTION 1 (TOP): Unified Service Fleet & Servers */}
      <section
        id="fleet"
        tabIndex={-1}
        aria-labelledby="fleet-heading"
        style={{ '--enter-delay': '60ms' } as CSSProperties}
        className="pulse-enter scroll-mt-28 space-y-3 focus:outline-none md:scroll-mt-18"
      >
        {/* Compact Server Topology Cards (Click to filter Fleet by server) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {snapshot.coolify.groups.map((group) => {
            const isPrimary = group.instance.role === 'primary';
            const filterKey: FleetFilter = isPrimary ? 'vps' : 'mac';
            const isSelected = fleetFilter === filterKey;
            const runningCount = group.resources.filter(
              (r) => r.status === 'running'
            ).length;
            const allUp =
              group.instance.reachable &&
              runningCount === group.resources.length;
            const isActiveOrigin =
              (isPrimary && snapshot.failover.mode !== 'failover_active') ||
              (!isPrimary && snapshot.failover.mode === 'failover_active');
            const nodeMetrics = isPrimary
              ? snapshot.hostMetrics.primary
              : snapshot.hostMetrics.failover;

            return (
              <button
                key={group.instance.name}
                type="button"
                aria-pressed={isSelected}
                onClick={() =>
                  setFleetFilter((prev) =>
                    prev === filterKey ? 'critical' : filterKey
                  )
                }
                className={`pulse-card pulse-card-pad border px-4 py-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                  isSelected
                    ? 'border-accent-sky/70 bg-surface ring-1 ring-accent-sky/30'
                    : 'border-subtle bg-surface hover:border-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] border ${
                        allUp
                          ? 'border-accent-sky/30 bg-accent-sky/12 text-accent-sky'
                          : 'border-rose-500/30 bg-rose-500/10 text-accent-rose'
                      }`}
                    >
                      <Server className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-semibold text-ink">
                          {group.instance.name}
                        </span>
                        <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] uppercase text-ink-muted">
                          {group.instance.role}
                        </span>
                      </div>
                      <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                        {isActiveOrigin
                          ? isPrimary
                            ? `Active Primary${
                                snapshot.cloud.infomaniak.vps
                                  ? ` · ${snapshot.cloud.infomaniak.vps.name}`
                                  : ''
                              }`
                            : 'Failover Active'
                          : snapshot.failover.failover.ok
                            ? `Standby · ${snapshot.failover.failover.latencyMs ?? 0}ms`
                            : 'Standby Offline'}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div className="text-sm font-semibold text-ink">
                      {runningCount}
                      <span className="font-normal text-ink-muted">
                        /{group.resources.length}
                      </span>
                    </div>
                    <div
                      className={`text-[10px] ${
                        allUp ? 'text-accent-emerald' : 'text-accent-rose'
                      }`}
                    >
                      {allUp ? 'All healthy' : 'Check issues'}
                    </div>
                  </div>
                </div>

                {nodeMetrics && <HostMetricsBar metrics={nodeMetrics} />}

                {/* Subtle Infomaniak Swiss Backup (VPS) or Cloudflare Tunnel (Mac mini) strip */}
                {isPrimary && snapshot.cloud.infomaniak.swissBackup && (
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-subtle/60 pt-2 font-mono text-[10px] text-ink-muted">
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <HardDrive className="h-3 w-3 shrink-0 text-accent-sky" aria-hidden="true" />
                      <span className="truncate">
                        Swiss Backup ({snapshot.cloud.infomaniak.swissBackup.name})
                      </span>
                    </span>
                    <span className="shrink-0 tabular-nums text-ink-secondary">
                      {snapshot.cloud.infomaniak.swissBackup.storageUsedBytes !== null &&
                      snapshot.cloud.infomaniak.swissBackup.storageTotalBytes !== null
                        ? `${formatGiB(snapshot.cloud.infomaniak.swissBackup.storageUsedBytes)} / ${formatGiB(snapshot.cloud.infomaniak.swissBackup.storageTotalBytes)}`
                        : 'Active'}
                    </span>
                  </div>
                )}

                {!isPrimary && snapshot.cloud.cloudflare.tunnels.length > 0 && (
                  <div className="mt-2 flex items-center justify-between gap-2 border-t border-subtle/60 pt-2 font-mono text-[10px] text-ink-muted">
                    {(() => {
                      const tun = snapshot.cloud.cloudflare.tunnels[0];
                      const healthy = tun.status.toLowerCase() === 'healthy';
                      return (
                        <>
                          <span className="inline-flex items-center gap-1.5 truncate">
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                                healthy ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="truncate">
                              CF Tunnel · {tun.name}
                            </span>
                          </span>
                          <span
                            className={`shrink-0 tabular-nums ${
                              healthy ? 'text-accent-emerald' : 'text-accent-rose'
                            }`}
                          >
                            {healthy ? `${tun.connectionsCount} conns` : tun.status}
                          </span>
                        </>
                      );
                    })()}
                  </div>
                )}
              </button>
            );
          })}
        </div>

        {/* Unified Project Matrix */}
        <div className="pulse-card overflow-hidden border border-subtle bg-surface">
          <div className="flex flex-col gap-2.5 border-b border-subtle px-3.5 py-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
            <div className="flex items-center gap-2">
              <span className="pulse-icon-badge" aria-hidden="true">
                <Layers className="h-3.5 w-3.5" />
              </span>
              <h2
                id="fleet-heading"
                className="text-sm font-semibold tracking-tight text-ink"
              >
                Projects &amp; Servers
              </h2>
            </div>

            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
              <div
                role="group"
                aria-label="Filter projects"
                className="flex max-w-full flex-nowrap items-center gap-0.5 overflow-x-auto rounded-lg border border-subtle bg-inset p-0.5 text-[11px]"
              >
                {(
                  [
                    { id: 'critical', label: `Critical (${fleetCounts.critical})` },
                    { id: 'all', label: `All (${fleetCounts.all})` },
                    { id: 'vps', label: `VPS (${fleetCounts.vps})` },
                    { id: 'mac', label: `Mac mini (${fleetCounts.mac})` },
                    {
                      id: 'issues',
                      label: `Issues (${fleetCounts.issues})`,
                      alert: fleetCounts.issues > 0,
                    },
                  ] as Array<{ id: FleetFilter; label: string; alert?: boolean }>
                ).map((tab) => {
                  const active = fleetFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setFleetFilter(tab.id)}
                      className={`shrink-0 whitespace-nowrap rounded-md px-2.5 py-1 font-mono transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky sm:px-2 sm:py-0.5 ${
                        active
                          ? 'bg-surface font-medium text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                          : tab.alert
                            ? 'text-accent-rose hover:text-ink'
                            : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full sm:w-auto">
                <Search
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-accent-sky/75"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={fleetSearch}
                  onChange={(e) => setFleetSearch(e.target.value)}
                  placeholder="Filter projects…"
                  aria-label="Filter projects by name or domain"
                  className="w-full appearance-none rounded-[var(--radius-control)] border border-subtle bg-inset py-1.5 pl-8 pr-7 text-base text-ink placeholder:text-ink-muted focus:border-accent-sky focus:outline-none sm:w-44 sm:py-1 sm:pl-7 sm:text-xs"
                />
                {fleetSearch && (
                  <button
                    type="button"
                    onClick={() => setFleetSearch('')}
                    aria-label="Clear project filter"
                    className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:bg-elevated hover:text-ink"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {fleetFilter === 'critical' && criticalReadiness.total > 0 && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-subtle bg-elevated/45 px-4 py-1.5 font-mono text-[11px] text-ink-muted tabular-nums">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                Readiness
              </span>
              <span>
                HA Failover{' '}
                <strong
                  className={
                    criticalReadiness.dualNode === criticalReadiness.total
                      ? 'text-accent-emerald'
                      : 'text-ink'
                  }
                >
                  {criticalReadiness.dualNode}/{criticalReadiness.total}
                </strong>
              </span>
              <span>
                UptimeRobot{' '}
                <strong
                  className={
                    criticalReadiness.monitored === criticalReadiness.total
                      ? 'text-accent-emerald'
                      : 'text-accent-amber'
                  }
                >
                  {criticalReadiness.monitored}/{criticalReadiness.total}
                </strong>
              </span>
              <span>
                Healthcheck{' '}
                <strong
                  className={
                    criticalReadiness.healthchecked === criticalReadiness.total
                      ? 'text-accent-emerald'
                      : 'text-accent-amber'
                  }
                >
                  {criticalReadiness.healthchecked}/{criticalReadiness.total}
                </strong>
              </span>
              <span>
                SSL{' '}
                <strong
                  className={
                    criticalReadiness.sslValid === criticalReadiness.total
                      ? 'text-accent-emerald'
                      : 'text-ink'
                  }
                >
                  {criticalReadiness.sslValid}/{criticalReadiness.total}
                </strong>
              </span>
            </div>
          )}

          <SortableTable
            caption="Projects hosted across Cloud VPS and Mac mini with active origin, container health, and uptime"
            columns={fleetColumns}
            rows={filteredFleet}
            rowKey={(row) => row.key}
            emptyMessage="No projects match this filter."
          />
        </div>
      </section>

      {/* SECTION 2: UptimeRobot Monitors */}
      <section
        id="uptime"
        tabIndex={-1}
        aria-labelledby="uptime-heading"
        style={{ '--enter-delay': '110ms' } as CSSProperties}
        className="pulse-card pulse-enter scroll-mt-28 overflow-hidden border border-subtle bg-surface focus:outline-none md:scroll-mt-18"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-2.5">
          <div className="flex items-center gap-2">
            <span className="pulse-icon-badge" aria-hidden="true">
              <Activity className="h-3.5 w-3.5" />
            </span>
            <h2
              id="uptime-heading"
              className="text-sm font-semibold tracking-tight text-ink"
            >
              Uptime Monitors
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
            <span className="font-medium text-ink">
              {snapshot.uptime.upCount}/{snapshot.uptime.monitors.length} up
            </span>
            <span aria-hidden="true">&middot;</span>
            <span className={uptimeTone(snapshot.uptime.avgUptime365d)}>
              {formatUptimePercent(snapshot.uptime.avgUptime365d)} (365d)
            </span>
            {snapshot.uptime.avgResponseTimeMs !== null && (
              <>
                <span aria-hidden="true">&middot;</span>
                <span>{snapshot.uptime.avgResponseTimeMs}ms avg</span>
              </>
            )}
          </div>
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

      {/* SECTION 3: Domains & Edge (Infomaniak Renewals + Cloudflare 7d Traffic & WAF) */}
      {snapshot.cloud.portfolio.length > 0 && (
        <section
          id="domains"
          tabIndex={-1}
          aria-labelledby="domains-heading"
          style={{ '--enter-delay': '160ms' } as CSSProperties}
          className="pulse-card pulse-enter scroll-mt-28 overflow-hidden border border-subtle bg-surface focus:outline-none md:scroll-mt-18"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="pulse-icon-badge" aria-hidden="true">
                <Cloud className="h-3.5 w-3.5" />
              </span>
              <h2
                id="domains-heading"
                className="text-sm font-semibold tracking-tight text-ink"
              >
                Domains &amp; Edge
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
              <span>
                <strong className="font-medium text-ink">
                  {snapshot.cloud.portfolio.length}
                </strong>{' '}
                domains
              </span>
              {snapshot.cloud.cloudflare.zonesCount > 0 && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span>
                    <strong className="font-medium text-ink">
                      {formatCompactNumber(snapshot.cloud.cloudflare.totalRequests7d)}
                    </strong>{' '}
                    req (7d)
                  </span>
                  <span aria-hidden="true">&middot;</span>
                  <span>{snapshot.cloud.cloudflare.cacheHitPct7d}% cached</span>
                  {snapshot.cloud.cloudflare.totalThreats7d > 0 && (
                    <>
                      <span aria-hidden="true">&middot;</span>
                      <span className="text-accent-amber">
                        {formatFullNumber(snapshot.cloud.cloudflare.totalThreats7d)}{' '}
                        blocked
                      </span>
                    </>
                  )}
                </>
              )}
            </div>
          </div>

          <SortableTable
            caption="Domain registrars, live DNS/nameserver providers, renewals, TLS certificate validity, and Cloudflare 7-day traffic"
            columns={domainColumns}
            rows={snapshot.cloud.portfolio}
            rowKey={(row) => row.domain}
            defaultSortKey="daysRemaining"
            defaultSortDirection="ascending"
            emptyMessage="No domains synced yet."
          />
        </section>
      )}

      {/* SECTION 4 (BELOW OPS): Google Search Console (SEO) */}
      <section
        id="seo"
        tabIndex={-1}
        aria-labelledby="seo-heading"
        style={{ '--enter-delay': '210ms' } as CSSProperties}
        className="pulse-card pulse-enter scroll-mt-28 overflow-hidden border border-subtle bg-surface focus:outline-none md:scroll-mt-18"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <div className="flex items-center gap-2">
              <span className="pulse-icon-badge" aria-hidden="true">
                <Search className="h-3.5 w-3.5" />
              </span>
              <h2
                id="seo-heading"
                className="text-sm font-semibold tracking-tight text-ink"
              >
                Search Console
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-ink-muted tabular-nums">
              <span className="inline-flex items-center gap-1">
                <strong className="font-medium text-ink">
                  {formatFullNumber(activeTotals.clicks)}
                </strong>{' '}
                clicks
                <TrendBadge delta={activeTotals.clicksDeltaPct} compact />
              </span>
              <span aria-hidden="true">&middot;</span>
              <span>{formatCompactNumber(activeTotals.impressions)} impr.</span>
              <span aria-hidden="true">&middot;</span>
              <span>CTR {formatPercent(activeTotals.ctr)}</span>
            </div>
          </div>

          <div
            role="group"
            aria-label="SEO date range"
            className="inline-flex rounded-lg border border-subtle bg-inset p-0.5"
          >
            {PERIOD_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={seoPeriod === days}
                onClick={() => saveSeoPeriod(days)}
                className={`min-h-8 rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky sm:min-h-0 ${
                  seoPeriod === days
                    ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>

        <SortableTable
          caption={`Google Search Console properties ${seoPeriod}-day performance`}
          columns={seoColumns}
          rows={snapshot.seo.properties}
          rowKey={(row) => row.id}
          defaultSortKey="clicks"
          defaultSortDirection="descending"
          emptyMessage="No Search Console properties synced yet."
        />
      </section>

      {/* Quiet Collapsible Footer Drawers: Incident History (MTTR) & Sync Log */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <details className="pulse-card group border border-subtle bg-surface">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs text-ink-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <Clock className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
              <span className="font-medium text-ink-secondary">
                Incident History
              </span>
              <span className="font-mono text-[11px] tabular-nums">
                &middot; {snapshot.incidentHistory.last30dCount} (30d)
                {snapshot.incidentHistory.avgMttrSec !== null
                  ? ` · MTTR ${formatDurationCompact(snapshot.incidentHistory.avgMttrSec)}`
                  : ''}
              </span>
            </span>
            <ChevronDown
              className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>

          <div className="divide-y divide-subtle border-t border-subtle font-mono text-[11px]">
            {snapshot.incidentHistory.events.length === 0 ? (
              <p className="px-4 py-4 text-ink-muted">
                No outages recorded yet. Transitions (Up/Down, SSL, Host pressure) appear here automatically.
              </p>
            ) : (
              snapshot.incidentHistory.events.slice(0, 10).map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        ev.resolvedAt
                          ? 'bg-emerald-500'
                          : ev.severity === 'critical'
                            ? 'bg-rose-500 animate-pulse'
                            : 'bg-amber-500'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate font-medium text-ink-secondary">
                      {ev.label}
                    </span>
                    <span className="hidden truncate text-ink-muted sm:inline">
                      — {ev.detail}
                    </span>
                  </div>
                  <span className="shrink-0 text-ink-muted tabular-nums">
                    {ev.resolvedAt
                      ? `Resolved (${formatDurationCompact(ev.durationSec)})`
                      : 'Open'}{' '}
                    &middot; {formatRelativeTime(ev.startedAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </details>

        <details className="pulse-card group border border-subtle bg-surface">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-2.5 text-xs text-ink-muted transition-colors hover:text-ink [&::-webkit-details-marker]:hidden">
            <span className="inline-flex items-center gap-2">
              <Terminal className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
              <span className="font-medium text-ink-secondary">
                Sync &amp; Activity Log
              </span>
              <span className="font-mono text-[11px]">
                &middot; Last sync {formatRelativeTime(snapshot.lastSyncAt)}
              </span>
            </span>
            <ChevronDown
              className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>

          <div className="divide-y divide-subtle border-t border-subtle font-mono text-[11px]">
            {snapshot.recentLogs.length === 0 ? (
              <p className="px-4 py-4 text-ink-muted">No sync runs recorded yet.</p>
            ) : (
              snapshot.recentLogs.slice(0, 8).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-2"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2">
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
                    <span className="shrink-0 text-ink-secondary">{log.trigger}</span>
                    <span className="shrink-0 text-ink-muted">{log.status}</span>
                    {log.message && (
                      <span className="min-w-0 truncate text-ink-muted">
                        — {log.message}
                      </span>
                    )}
                  </div>
                  <span className="text-ink-muted tabular-nums">
                    {log.durationMs !== null ? `${log.durationMs}ms · ` : ''}
                    {formatRelativeTime(log.finishedAt ?? log.startedAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </details>
      </div>
    </main>
  );
}
