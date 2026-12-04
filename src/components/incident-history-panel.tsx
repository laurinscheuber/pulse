'use client';

import { useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  Clock,
  Cpu,
  Lock,
  Server,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import type { IncidentHistorySummary } from '@/lib/queries';
import { formatRelativeTime } from '@/lib/format';

type HistoryFilter = 'all' | 'critical' | 'warning' | 'open';

interface IncidentHistoryPanelProps {
  history: IncidentHistorySummary;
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

function formatTimeWindow(startedAt: string, resolvedAt: string | null): string {
  const startDate = new Date(startedAt);
  if (!Number.isFinite(startDate.getTime())) return '';
  const tz = 'Europe/Zurich';
  const datePart = startDate.toLocaleDateString('de-CH', {
    day: '2-digit',
    month: '2-digit',
    timeZone: tz,
  });
  const startTime = startDate.toLocaleTimeString('de-CH', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: tz,
  });
  if (!resolvedAt) return `${datePart} · ${startTime} → now`;
  const endDate = new Date(resolvedAt);
  if (!Number.isFinite(endDate.getTime())) return `${datePart} · ${startTime}`;
  const endTime = endDate.toLocaleTimeString('de-CH', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: tz,
  });
  return `${datePart} · ${startTime}–${endTime}`;
}

function splitLabelAndHost(label: string): { name: string; host: string | null } {
  const m = label.match(/^(.+?)\s+\(([^)]+)\)$/);
  if (m) {
    return { name: m[1].trim(), host: m[2].trim() };
  }
  return { name: label, host: null };
}

function SourceBadge({ source }: { source: string }) {
  const normalized = source.toLowerCase();
  if (normalized === 'coolify') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-subtle bg-inset px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-ink-muted">
        <Server className="h-2.5 w-2.5 text-accent-sky" aria-hidden="true" />
        Coolify
      </span>
    );
  }
  if (normalized === 'uptime') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-subtle bg-inset px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-ink-muted">
        <Activity className="h-2.5 w-2.5 text-accent-sky" aria-hidden="true" />
        Uptime
      </span>
    );
  }
  if (normalized === 'ssl') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-subtle bg-inset px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-ink-muted">
        <Lock className="h-2.5 w-2.5 text-accent-sky" aria-hidden="true" />
        SSL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-subtle bg-inset px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-wide text-ink-muted">
      <Cpu className="h-2.5 w-2.5 text-accent-sky" aria-hidden="true" />
      {source}
    </span>
  );
}

export function IncidentHistoryPanel({ history }: IncidentHistoryPanelProps) {
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [showAll, setShowAll] = useState(false);

  const counts = useMemo(() => {
    let critical = 0;
    let warning = 0;
    let open = 0;
    for (const ev of history.events) {
      if (ev.severity === 'critical') critical += 1;
      else warning += 1;
      if (!ev.resolvedAt) open += 1;
    }
    return { all: history.events.length, critical, warning, open };
  }, [history.events]);

  const filtered = useMemo(() => {
    return history.events.filter((ev) => {
      if (filter === 'critical') return ev.severity === 'critical';
      if (filter === 'warning') return ev.severity !== 'critical';
      if (filter === 'open') return !ev.resolvedAt;
      return true;
    });
  }, [filter, history.events]);

  const visibleEvents = showAll ? filtered : filtered.slice(0, 6);
  const hasMore = filtered.length > 6;

  return (
    <details className="pulse-card group overflow-hidden border border-subtle bg-surface">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs transition-colors hover:bg-elevated/40 [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="pulse-icon-badge" aria-hidden="true">
            <Clock className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold tracking-tight text-ink">
                Incident History
              </span>
              {counts.open > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/12 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-rose">
                  <span
                    className="h-1.5 w-1.5 animate-pulse rounded-full bg-rose-500"
                    aria-hidden="true"
                  />
                  {counts.open} open
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-emerald">
                  <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
                  All clear
                </span>
              )}
            </div>
            <p className="mt-0.5 font-mono text-[10px] text-ink-muted tabular-nums">
              {history.last30dCount} events (30d)
              {history.avgMttrSec !== null
                ? ` · Avg MTTR ${formatDurationCompact(history.avgMttrSec)}`
                : ''}
            </p>
          </div>
        </div>

        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[var(--radius-control)] border border-subtle bg-inset text-ink-muted transition-colors group-hover:border-accent-sky/40 group-hover:text-ink">
          <ChevronDown
            className="h-3.5 w-3.5 transition-transform duration-200 group-open:rotate-180"
            aria-hidden="true"
          />
        </span>
      </summary>

      <div className="border-t border-subtle">
        {history.events.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-8 text-center">
            <span className="flex h-9 w-9 items-center justify-center rounded-full border border-emerald-500/25 bg-emerald-500/10 text-accent-emerald">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            </span>
            <p className="text-xs font-medium text-ink">
              No outages recorded
            </p>
            <p className="max-w-xs text-[11px] text-ink-muted">
              Automatic state transitions (Up/Down, container restarts, SSL, or host pressure) will appear in this timeline.
            </p>
          </div>
        ) : (
          <>
            {/* Compact KPI + Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-subtle bg-elevated/45 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] tabular-nums">
                <div>
                  <span className="text-ink-muted">30d </span>
                  <strong className="font-semibold text-ink">
                    {history.last30dCount}
                  </strong>
                </div>
                <span className="text-subtle" aria-hidden="true">
                  |
                </span>
                <div>
                  <span className="text-ink-muted">Resolved </span>
                  <strong className="font-semibold text-accent-emerald">
                    {history.resolvedCount}
                  </strong>
                </div>
                {history.avgMttrSec !== null && (
                  <>
                    <span className="text-subtle" aria-hidden="true">
                      |
                    </span>
                    <div>
                      <span className="text-ink-muted">MTTR </span>
                      <strong className="font-semibold text-accent-sky">
                        {formatDurationCompact(history.avgMttrSec)}
                      </strong>
                    </div>
                  </>
                )}
              </div>

              <div
                role="group"
                aria-label="Filter incident history"
                className="inline-flex items-center gap-0.5 rounded-[var(--radius-control)] border border-subtle bg-inset p-0.5 font-mono text-[10px]"
              >
                {(
                  [
                    { id: 'all', label: `All (${counts.all})` },
                    { id: 'critical', label: `Critical (${counts.critical})` },
                    { id: 'warning', label: `Warn (${counts.warning})` },
                    ...(counts.open > 0
                      ? [{ id: 'open' as const, label: `Open (${counts.open})` }]
                      : []),
                  ] as Array<{ id: HistoryFilter; label: string }>
                ).map((tab) => {
                  const active = filter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setFilter(tab.id);
                        setShowAll(false);
                      }}
                      className={`rounded px-2 py-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                        active
                          ? 'bg-surface font-medium text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Vertical Timeline */}
            {filtered.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-ink-muted">
                No {filter} incidents in this window.
              </p>
            ) : (
              <div className="pulse-scroll-thin max-h-[380px] overflow-y-auto px-4 py-3">
                <ol className="relative space-y-2.5 before:absolute before:bottom-3 before:left-[9px] before:top-3 before:w-px before:bg-subtle">
                  {visibleEvents.map((ev) => {
                    const isOpen = !ev.resolvedAt;
                    const isCritical = ev.severity === 'critical';
                    const { name, host } = splitLabelAndHost(ev.label);
                    const timeWindow = formatTimeWindow(
                      ev.startedAt,
                      ev.resolvedAt
                    );

                    return (
                      <li key={ev.id} className="relative pl-7">
                        {/* Timeline node dot */}
                        <span
                          aria-hidden="true"
                          className={`absolute left-0 top-3 flex h-[19px] w-[19px] items-center justify-center rounded-full border-2 bg-surface ${
                            isOpen
                              ? isCritical
                                ? 'border-rose-500 text-accent-rose'
                                : 'border-amber-500 text-accent-amber'
                              : isCritical
                                ? 'border-rose-500/50 text-accent-emerald'
                                : 'border-amber-500/50 text-accent-emerald'
                          }`}
                        >
                          {isOpen ? (
                            <span
                              className={`h-2 w-2 animate-pulse rounded-full ${
                                isCritical ? 'bg-rose-500' : 'bg-amber-500'
                              }`}
                            />
                          ) : (
                            <CheckCircle2 className="h-2.5 w-2.5" />
                          )}
                        </span>

                        {/* Event Card */}
                        <div
                          className={`rounded-[var(--radius-control)] border px-3 py-2.5 transition-colors ${
                            isOpen
                              ? isCritical
                                ? 'border-rose-500/35 bg-rose-500/6'
                                : 'border-amber-500/35 bg-amber-500/6'
                              : 'border-subtle/85 bg-inset/45 hover:border-strong/80 hover:bg-elevated/55'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1.5">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <span className="truncate text-xs font-semibold text-ink">
                                {name}
                              </span>
                              {host && (
                                <span className="rounded border border-subtle bg-surface/80 px-1.5 py-0.5 font-mono text-[9px] leading-none text-ink-muted">
                                  {host}
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center gap-0.5 rounded-full border px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase leading-none ${
                                  isCritical
                                    ? 'border-rose-500/30 bg-rose-500/10 text-accent-rose'
                                    : 'border-amber-500/30 bg-amber-500/10 text-accent-amber'
                                }`}
                              >
                                {isCritical && (
                                  <ShieldAlert
                                    className="h-2.5 w-2.5"
                                    aria-hidden="true"
                                  />
                                )}
                                {ev.severity}
                              </span>
                              <SourceBadge source={ev.source} />
                            </div>

                            <span
                              className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums ${
                                isOpen
                                  ? isCritical
                                    ? 'border-rose-500/35 bg-rose-500/12 text-accent-rose'
                                    : 'border-amber-500/35 bg-amber-500/12 text-accent-amber'
                                  : 'border-emerald-500/25 bg-emerald-500/10 text-accent-emerald'
                              }`}
                            >
                              {isOpen
                                ? 'Ongoing'
                                : `Resolved · ${formatDurationCompact(ev.durationSec)}`}
                            </span>
                          </div>

                          <p className="mt-1.5 break-words text-[11px] leading-relaxed text-ink-secondary">
                            {ev.detail}
                          </p>

                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-ink-muted tabular-nums">
                            <span>{timeWindow}</span>
                            <span>{formatRelativeTime(ev.startedAt)}</span>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ol>

                {hasMore && (
                  <div className="mt-3 flex justify-center">
                    <button
                      type="button"
                      onClick={() => setShowAll((prev) => !prev)}
                      className="rounded-[var(--radius-control)] border border-subtle bg-inset px-3 py-1 font-mono text-[11px] text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-accent-sky focus-visible:outline-2 focus-visible:outline-accent-sky"
                    >
                      {showAll
                        ? 'Show fewer'
                        : `Show all ${filtered.length} events`}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </details>
  );
}
