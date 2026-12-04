import { ExternalLink, Zap } from 'lucide-react';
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
  const radius = 19;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - health.score / 100);

  const tone =
    health.status === 'operational'
      ? {
          ring: '#10b981',
          border: 'border-subtle',
          scoreText: 'text-accent-emerald',
        }
      : health.status === 'failover' || health.status === 'degraded'
        ? {
            ring: '#f59e0b',
            border: 'border-amber-500/45',
            scoreText: 'text-accent-amber',
          }
        : {
            ring: '#f43f5e',
            border: 'border-rose-500/45',
            scoreText: 'text-accent-rose',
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
      className={`pulse-card pulse-card-pad border bg-surface px-4 py-3.5 ${tone.border}`}
    >
      {failover.mode === 'failover_active' && (
        <div
          role="alert"
          className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/12 px-3 py-1.5 text-xs text-accent-amber"
        >
          <span className="inline-flex items-center gap-2 font-medium">
            <Zap className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Cloud VPS unreachable — serving automatically from Mac mini Failover.
          </span>
          <a
            href="/_failover/status"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-mono text-[11px] underline underline-offset-2"
          >
            <span>Diagnostics</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        </div>
      )}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        {/* Left: Health Ring + Concise Status + Inline Key Metrics */}
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="relative flex h-11 w-11 shrink-0 items-center justify-center"
            title={`Health score ${health.score}/100 (Uptime ${health.breakdown.uptimePts}/50 · Infra ${health.breakdown.infraPts}/35 · Redundancy ${health.breakdown.redundancyPts}/15)`}
          >
            <svg
              viewBox="0 0 46 46"
              className="h-11 w-11 -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx="23"
                cy="23"
                r={radius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="4"
              />
              <circle
                cx="23"
                cy="23"
                r={radius}
                fill="none"
                stroke={tone.ring}
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <span
              className={`absolute font-mono text-xs font-bold tabular-nums ${tone.scoreText}`}
            >
              {health.score}
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <h1 className="text-sm font-semibold tracking-tight text-ink">
              {health.headline}
            </h1>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-ink-muted tabular-nums">
              <span>
                <strong className="font-medium text-ink">
                  {runningWorkloads}/{totalWorkloads}
                </strong>{' '}
                running
              </span>
              <span aria-hidden="true">&middot;</span>
              <span>
                <strong className="font-medium text-ink">
                  {upMonitors}/{totalMonitors}
                </strong>{' '}
                monitors ({formatUptimePercent(avgUptime365d)})
              </span>
              <span aria-hidden="true">&middot;</span>
              <span>
                <strong className="font-medium text-ink">
                  {reachableNodes}/{totalNodes}
                </strong>{' '}
                servers
              </span>
              {sslTotal > 0 && (
                <>
                  <span aria-hidden="true">&middot;</span>
                  <span>
                    <strong
                      className={`font-medium ${
                        sslHasIssues ? 'text-accent-amber' : 'text-accent-emerald'
                      }`}
                    >
                      {sslValid}/{sslTotal}
                    </strong>{' '}
                    SSL
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right: Node Switcher Pill */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-subtle/60 pt-2.5 sm:flex-col sm:items-end sm:gap-0.5 sm:border-t-0 sm:pt-0">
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
