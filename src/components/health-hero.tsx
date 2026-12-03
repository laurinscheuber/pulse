import {
  CheckCircle2,
  ExternalLink,
  Server,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { FailoverStatusSummary } from '@/lib/failover';
import type { HealthScoreSummary } from '@/lib/queries';

interface HealthHeroProps {
  health: HealthScoreSummary;
  failover: FailoverStatusSummary;
  upMonitors: number;
  totalMonitors: number;
  runningWorkloads: number;
  totalWorkloads: number;
  reachableNodes: number;
  totalNodes: number;
}

export function HealthHero({
  health,
  failover,
  upMonitors,
  totalMonitors,
  runningWorkloads,
  totalWorkloads,
  reachableNodes,
  totalNodes,
}: HealthHeroProps) {
  const radius = 22;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - health.score / 100);

  const tone =
    health.status === 'operational'
      ? {
          ring: '#10b981',
          border: 'border-subtle',
          badgeBg: 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald',
          scoreText: 'text-accent-emerald',
        }
      : health.status === 'failover'
        ? {
            ring: '#f59e0b',
            border: 'border-amber-500/45',
            badgeBg: 'border-amber-500/35 bg-amber-500/12 text-accent-amber',
            scoreText: 'text-accent-amber',
          }
        : health.status === 'degraded'
          ? {
              ring: '#f59e0b',
              border: 'border-amber-500/35',
              badgeBg: 'border-amber-500/30 bg-amber-500/10 text-accent-amber',
              scoreText: 'text-accent-amber',
            }
          : {
              ring: '#f43f5e',
              border: 'border-rose-500/45',
              badgeBg: 'border-rose-500/35 bg-rose-500/12 text-accent-rose',
              scoreText: 'text-accent-rose',
            };

  const modePill = (() => {
    switch (failover.mode) {
      case 'normal':
        return {
          icon: ShieldCheck,
          label: 'Normal Mode · VPS Primary',
          sub: `Mac mini standby ready${
            failover.failover.latencyMs !== null
              ? ` (${failover.failover.latencyMs}ms)`
              : ''
          }`,
          pillClass: 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald',
        };
      case 'failover_active':
        return {
          icon: Zap,
          label: 'FAILOVER ACTIVE · Mac mini',
          sub: `Primary VPS unreachable (${failover.primary.error ?? 'down'})`,
          pillClass: 'border-amber-500/45 bg-amber-500/15 text-accent-amber',
        };
      case 'degraded_standby':
        return {
          icon: ShieldAlert,
          label: 'Primary VPS · Standby Offline',
          sub: `Mac mini failover unreachable (${failover.failover.error ?? 'offline'})`,
          pillClass: 'border-amber-500/35 bg-amber-500/10 text-accent-amber',
        };
      case 'failover_standby_direct':
        return {
          icon: Server,
          label: 'Direct Standby · Mac mini',
          sub: `Primary VPS healthy${
            failover.primary.latencyMs !== null
              ? ` (${failover.primary.latencyMs}ms)`
              : ''
          }`,
          pillClass: 'border-sky-500/35 bg-sky-500/10 text-accent-sky',
        };
      default:
        return {
          icon: CheckCircle2,
          label: `Standalone · ${failover.currentNode}`,
          sub: 'Single-node mode',
          pillClass: 'border-subtle bg-elevated text-ink-secondary',
        };
    }
  })();

  const ModeIcon = modePill.icon;

  return (
    <section
      aria-label="System health score and failover mode"
      className={`rounded-xl border bg-surface px-4 py-3.5 ${tone.border}`}
    >
      {failover.mode === 'failover_active' && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/12 px-3 py-2 text-xs text-accent-amber"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Zap className="h-4 w-4 shrink-0" aria-hidden="true" />
            Primary Cloud VPS is unavailable — Cloudflare Worker automatically switched traffic to Mac mini Failover.
          </span>
          <a
            href="/_failover/status"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-[11px] underline underline-offset-2"
          >
            <span>/_failover/status</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        {/* Left: Circular Health Gauge + Headline + Breakdown */}
        <div className="flex items-center gap-3.5">
          <div className="relative flex h-14 w-14 shrink-0 items-center justify-center">
            <svg
              viewBox="0 0 56 56"
              className="h-14 w-14 -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx="28"
                cy="28"
                r={radius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="4.5"
              />
              <circle
                cx="28"
                cy="28"
                r={radius}
                fill="none"
                stroke={tone.ring}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <span
              className={`absolute font-mono text-sm font-bold tabular-nums ${tone.scoreText}`}
            >
              {health.score}
            </span>
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-sm font-semibold tracking-tight text-ink sm:text-base">
                {health.headline}
              </h1>
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${tone.badgeBg}`}
              >
                {health.score}/100
              </span>
            </div>

            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-ink-muted tabular-nums">
              <span title={`Uptime score: ${health.breakdown.uptimePts}/50`}>
                Uptime{' '}
                <strong className="font-medium text-ink-secondary">
                  {upMonitors}/{totalMonitors}
                </strong>
              </span>
              <span aria-hidden="true">&middot;</span>
              <span title={`Infrastructure score: ${health.breakdown.infraPts}/35`}>
                Workloads{' '}
                <strong className="font-medium text-ink-secondary">
                  {runningWorkloads}/{totalWorkloads}
                </strong>{' '}
                ({reachableNodes}/{totalNodes} servers)
              </span>
              <span aria-hidden="true">&middot;</span>
              <span title={`Failover redundancy score: ${health.breakdown.redundancyPts}/15`}>
                Redundancy{' '}
                <strong className="font-medium text-ink-secondary">
                  {health.breakdown.redundancyPts}/15
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* Right: Failover Routing Mode Pill */}
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <a
            href="/_failover/status"
            target="_blank"
            rel="noopener noreferrer"
            title="Inspect live Cloudflare failover diagnostics"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-opacity hover:opacity-90 ${modePill.pillClass}`}
          >
            <ModeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{modePill.label}</span>
            <ExternalLink className="h-3 w-3 opacity-70" aria-hidden="true" />
          </a>
          <span className="font-mono text-[11px] text-ink-muted">
            {modePill.sub}
          </span>
        </div>
      </div>
    </section>
  );
}
