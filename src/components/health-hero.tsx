'use client';

import { useEffect, useId, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Zap } from 'lucide-react';
import type { FailoverStatusSummary } from '@/lib/failover';
import type { HealthScoreSummary } from '@/lib/queries';
import { formatUptimePercent } from '@/lib/format';
import { NodeSwitcher } from '@/components/node-switcher';

interface HealthHeroProps {
  health: HealthScoreSummary;
  failover: FailoverStatusSummary;
  upMonitors: number;
  totalMonitors: number;
  avgUptime365d: number;
  runningWorkloads: number;
  totalWorkloads: number;
  reachableNodes: number;
  totalNodes: number;
  sslValid: number;
  sslTotal: number;
  sslHasIssues: boolean;
}

export function HealthHero({
  health,
  failover,
  upMonitors,
  totalMonitors,
  avgUptime365d,
  runningWorkloads,
  totalWorkloads,
  reachableNodes,
  totalNodes,
  sslValid,
  sslTotal,
  sslHasIssues,
}: HealthHeroProps) {
  const rawId = useId();
  const gradId = `health-ring-${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  const [animatedScore, setAnimatedScore] = useState(health.score);

  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const target = health.score;
    const duration = 920;
    let rafId = 0;
    let startTs: number | null = null;

    const tick = (ts: number) => {
      if (startTs === null) startTs = ts;
      const elapsed = ts - startTs;
      const t = Math.min(1, elapsed / duration);
      // Smooth ease-out-quart curve synced to the ring sweep
      const eased = 1 - Math.pow(1 - t, 4);
      setAnimatedScore(target * eased);
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        setAnimatedScore(target);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [health.score]);

  const radius = 40;
  const circumference = 2 * Math.PI * radius;
  const clampedScore = Math.min(100, Math.max(0, animatedScore));
  const dashOffset = circumference * (1 - clampedScore / 100);
  const displayNumber = Math.round(clampedScore);

  const tone =
    health.status === 'operational'
      ? {
          gradStart: 'var(--accent-emerald)',
          gradEnd: 'var(--accent-harmony)',
          glow: 'color-mix(in oklab, var(--accent-emerald) 28%, transparent)',
          border: 'border-subtle',
          scoreText: 'text-accent-emerald',
          pillClass:
            'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald',
          pillLabel: 'Operational',
        }
      : health.status === 'failover' || health.status === 'degraded'
        ? {
            gradStart: 'var(--accent-amber)',
            gradEnd: '#fb923c',
            glow: 'color-mix(in oklab, var(--accent-amber) 30%, transparent)',
            border: 'border-amber-500/45',
            scoreText: 'text-accent-amber',
            pillClass: 'border-amber-500/35 bg-amber-500/12 text-accent-amber',
            pillLabel:
              health.status === 'failover' ? 'Failover Active' : 'Degraded',
          }
        : {
            gradStart: 'var(--accent-rose)',
            gradEnd: '#fb7185',
            glow: 'color-mix(in oklab, var(--accent-rose) 30%, transparent)',
            border: 'border-rose-500/45',
            scoreText: 'text-accent-rose',
            pillClass: 'border-rose-500/35 bg-rose-500/12 text-accent-rose',
            pillLabel: 'Incident',
          };

  const standbyNote = (() => {
    switch (failover.mode) {
      case 'normal':
        return failover.failover.latencyMs !== null
          ? `Standby ready · ${failover.failover.latencyMs}ms`
          : 'Standby ready';
      case 'failover_active':
        return `VPS offline (${failover.primary.error ?? 'down'})`;
      case 'degraded_standby':
        return 'Standby unreachable';
      case 'failover_standby_direct':
        return failover.primary.latencyMs !== null
          ? `VPS healthy · ${failover.primary.latencyMs}ms`
          : 'VPS healthy';
      default:
        return 'Single-node';
    }
  })();

  return (
    <section
      aria-label="System health and failover status"
      className={`pulse-card pulse-card-pad pulse-enter border bg-surface p-4 sm:p-5 lg:px-6 ${tone.border}`}
    >
      {failover.mode === 'failover_active' && (
        <div
          role="alert"
          className="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-xs text-accent-amber"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Cloud VPS unreachable — serving automatically from Mac mini Failover.
          </span>
          <Link
            href="/failover"
            className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 font-mono text-[11px] font-medium transition-colors hover:bg-amber-500/25"
          >
            <span>Diagnostics</span>
            <ArrowRight className="h-3 w-3" aria-hidden="true" />
          </Link>
        </div>
      )}

      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between lg:gap-6">
        {/* Left + Center: Prominent Animated Health Score Gauge + Headline & Stat Strip */}
        <div className="flex min-w-0 flex-1 flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
          {/* Enlarged Animated Health Score Ring */}
          <div
            className="pulse-score-gauge relative flex h-[84px] w-[84px] shrink-0 items-center justify-center self-start sm:h-[96px] sm:w-[96px] sm:self-center"
            title={`Health score ${health.score}/100 (Uptime ${health.breakdown.uptimePts}/50 · Infra ${health.breakdown.infraPts}/35 · Redundancy ${health.breakdown.redundancyPts}/15)`}
          >
            {/* Subtle ambient bloom behind gauge */}
            <span
              className="pulse-score-halo pointer-events-none absolute -inset-2 rounded-full blur-md"
              style={{
                background: `radial-gradient(circle, ${tone.glow} 0%, transparent 70%)`,
              }}
              aria-hidden="true"
            />
            <svg
              viewBox="0 0 100 100"
              className="relative h-full w-full -rotate-90"
              aria-hidden="true"
            >
              <defs>
                <linearGradient
                  id={gradId}
                  x1="0%"
                  y1="0%"
                  x2="100%"
                  y2="100%"
                >
                  <stop offset="0%" stopColor={tone.gradStart} />
                  <stop offset="100%" stopColor={tone.gradEnd} />
                </linearGradient>
              </defs>
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="7.5"
                strokeOpacity="0.8"
              />
              <circle
                cx="50"
                cy="50"
                r={radius}
                fill="none"
                stroke={`url(#${gradId})`}
                strokeWidth="7.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span
                className={`font-mono text-2xl font-bold leading-none tracking-tight tabular-nums sm:text-[1.75rem] ${tone.scoreText}`}
              >
                {displayNumber}
              </span>
              <span className="mt-0.5 font-mono text-[9px] font-medium uppercase tracking-wider text-ink-muted">
                / 100
              </span>
            </div>
          </div>

          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-ink sm:text-lg">
                {health.headline}
              </h1>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${tone.pillClass}`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    health.status === 'operational'
                      ? 'bg-emerald-500'
                      : health.status === 'incident'
                        ? 'bg-rose-500'
                        : 'bg-amber-500'
                  }`}
                  aria-hidden="true"
                />
                {tone.pillLabel}
              </span>
            </div>

            {/* Scannable Operational Stat Chips */}
            <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
              <div className="rounded-[var(--radius-control)] border border-subtle/80 bg-inset/65 px-2.5 py-1.5">
                <span className="block font-mono text-[9px] uppercase tracking-wider text-ink-muted">
                  Workloads
                </span>
                <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                  {runningWorkloads}
                  <span className="font-normal text-ink-muted">
                    /{totalWorkloads}
                  </span>
                </span>
              </div>

              <div className="rounded-[var(--radius-control)] border border-subtle/80 bg-inset/65 px-2.5 py-1.5">
                <span className="block font-mono text-[9px] uppercase tracking-wider text-ink-muted">
                  Monitors (365d)
                </span>
                <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                  {upMonitors}
                  <span className="font-normal text-ink-muted">
                    /{totalMonitors}
                  </span>{' '}
                  <span className="text-accent-emerald">
                    {formatUptimePercent(avgUptime365d)}
                  </span>
                </span>
              </div>

              <div className="rounded-[var(--radius-control)] border border-subtle/80 bg-inset/65 px-2.5 py-1.5">
                <span className="block font-mono text-[9px] uppercase tracking-wider text-ink-muted">
                  Servers
                </span>
                <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                  {reachableNodes}
                  <span className="font-normal text-ink-muted">
                    /{totalNodes}
                  </span>{' '}
                  online
                </span>
              </div>

              {sslTotal > 0 && (
                <div className="rounded-[var(--radius-control)] border border-subtle/80 bg-inset/65 px-2.5 py-1.5">
                  <span className="block font-mono text-[9px] uppercase tracking-wider text-ink-muted">
                    TLS / SSL
                  </span>
                  <span
                    className={`font-mono text-xs font-semibold tabular-nums ${
                      sslHasIssues ? 'text-accent-amber' : 'text-accent-emerald'
                    }`}
                  >
                    {sslValid}
                    <span className="font-normal text-ink-muted">
                      /{sslTotal}
                    </span>{' '}
                    valid
                  </span>
                </div>
              )}
            </div>

            {/* Quiet Score Breakdown Caption */}
            <p className="font-mono text-[10px] text-ink-muted tabular-nums">
              Score breakdown: Uptime{' '}
              <strong className="font-medium text-ink-secondary">
                {health.breakdown.uptimePts}/50
              </strong>{' '}
              &middot; Infra{' '}
              <strong className="font-medium text-ink-secondary">
                {health.breakdown.infraPts}/35
              </strong>{' '}
              &middot; Redundancy{' '}
              <strong className="font-medium text-ink-secondary">
                {health.breakdown.redundancyPts}/15
              </strong>
            </p>
          </div>
        </div>

        {/* Right: Cohesive Node Switcher + Standby Readiness */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle/70 pt-3 lg:flex-col lg:items-end lg:gap-1.5 lg:border-t-0 lg:pt-0">
          <NodeSwitcher
            failover={failover}
            nodeName={failover.currentNode}
            variant="hero"
          />
          <span className="font-mono text-[10px] text-ink-muted">
            {standbyNote}
          </span>
        </div>
      </div>
    </section>
  );
}
