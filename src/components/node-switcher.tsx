'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import type { FailoverStatusSummary } from '@/lib/failover';
import { useAnchoredPopover } from '@/lib/use-anchored-popover';
import { PulseLogo } from '@/components/pulse-logo';

interface NodeSwitcherProps {
  failover?: FailoverStatusSummary;
  nodeName: string;
  variant: 'topbar' | 'hero';
}

function originFromHealthUrl(url: string | null | undefined, fallback: string): string {
  if (!url) return fallback;
  try {
    return new URL(url).origin;
  } catch {
    return fallback;
  }
}

function hostFromUrl(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function NodeSwitcher({
  failover: initialFailover,
  nodeName,
  variant,
}: NodeSwitcherProps) {
  const [liveFailover, setLiveFailover] = useState<FailoverStatusSummary | null>(
    null
  );
  const [checking, setChecking] = useState(false);

  const failover =
    liveFailover &&
    (!initialFailover || liveFailover.checkedAt >= initialFailover.checkedAt)
      ? liveFailover
      : initialFailover;

  const refreshStatus = useCallback(async () => {
    setChecking((prev) => {
      if (prev) return prev;
      return true;
    });
    try {
      const res = await fetch('/api/failover', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as FailoverStatusSummary;
        setLiveFailover(data);
      }
    } catch {
      // Keep last known snapshot on transient network error
    } finally {
      setChecking(false);
    }
  }, []);

  const {
    panelId,
    open,
    triggerRef,
    panelRef,
    triggerStyle,
    panelStyle,
    alignClass,
  } = useAnchoredPopover({
    align: variant === 'topbar' ? 'start' : 'end',
    onOpen: () => {
      if (!failover) {
        void refreshStatus();
      }
    },
  });

  const mode = failover?.mode ?? 'standalone';
  const primaryOrigin = originFromHealthUrl(
    failover?.primary.url,
    'https://pulse-vps.scheuber.dev'
  );
  const failoverOrigin = originFromHealthUrl(
    failover?.failover.url,
    'https://pulse-mac.scheuber.dev'
  );
  const autoOrigin = 'https://pulse.scheuber.dev';

  const modeDisplay = (() => {
    switch (mode) {
      case 'normal':
        return {
          icon: ShieldCheck,
          nodeLabel: 'Cloud VPS',
          roleTag: 'Primary',
          heroSubtitle: 'Primary · Active',
          dotClass: 'bg-emerald-500',
          ping: true,
          heroIconClass: 'border-emerald-500/30 bg-emerald-500/12 text-accent-emerald',
          heroClass:
            'border-subtle bg-inset/75 text-ink hover:border-accent-sky/50 hover:bg-surface/85',
          compactClass:
            'border-subtle bg-inset text-ink hover:border-accent-sky/50 hover:bg-surface/80',
          roleTagClass:
            'bg-surface/85 text-ink-muted ring-1 ring-subtle/75',
          description:
            'Cloudflare routes traffic to Cloud VPS. Switch directly to Mac mini anytime to inspect or test standby.',
        };
      case 'failover_active':
        return {
          icon: Zap,
          nodeLabel: 'Mac mini',
          roleTag: 'Failover',
          heroSubtitle: 'Failover Active',
          dotClass: 'bg-amber-500',
          ping: true,
          heroIconClass: 'border-amber-500/40 bg-amber-500/15 text-accent-amber',
          heroClass:
            'border-amber-500/45 bg-amber-500/12 text-ink hover:border-amber-500/70',
          compactClass:
            'border-amber-500/45 bg-amber-500/12 text-ink hover:border-amber-500/70',
          roleTagClass:
            'bg-amber-500/18 text-accent-amber ring-1 ring-amber-500/35',
          description:
            'Primary Cloud VPS is unreachable — Mac mini is actively serving Pulse.',
        };
      case 'degraded_standby':
        return {
          icon: ShieldAlert,
          nodeLabel: 'Cloud VPS',
          roleTag: 'Standby Off',
          heroSubtitle: 'Primary · Standby Offline',
          dotClass: 'bg-amber-500',
          ping: false,
          heroIconClass: 'border-amber-500/35 bg-amber-500/12 text-accent-amber',
          heroClass:
            'border-amber-500/35 bg-amber-500/10 text-ink hover:border-amber-500/60',
          compactClass:
            'border-amber-500/35 bg-amber-500/10 text-ink hover:border-amber-500/60',
          roleTagClass:
            'bg-amber-500/15 text-accent-amber ring-1 ring-amber-500/30',
          description:
            'Primary VPS is healthy, but Mac mini failover did not respond to health checks.',
        };
      case 'failover_standby_direct':
        return {
          icon: Server,
          nodeLabel: 'Mac mini',
          roleTag: 'Standby',
          heroSubtitle: 'Direct Standby View',
          dotClass: 'bg-accent-sky',
          ping: false,
          heroIconClass: 'border-accent-sky/35 bg-accent-sky/12 text-accent-sky',
          heroClass:
            'border-accent-sky/35 bg-accent-sky/10 text-ink hover:border-accent-sky/60',
          compactClass:
            'border-accent-sky/35 bg-accent-sky/10 text-ink hover:border-accent-sky/60',
          roleTagClass:
            'bg-accent-sky/15 text-accent-sky ring-1 ring-accent-sky/30',
          description:
            'You are viewing the Mac mini standby directly while Cloud VPS is healthy.',
        };
      default:
        return {
          icon: CheckCircle2,
          nodeLabel: failover?.currentNode ?? nodeName,
          roleTag: 'Node',
          heroSubtitle: 'Standalone Node',
          dotClass: 'bg-emerald-500',
          ping: false,
          heroIconClass: 'border-subtle bg-elevated text-accent-sky',
          heroClass:
            'border-subtle bg-inset/75 text-ink hover:border-accent-sky/50 hover:bg-surface/85',
          compactClass:
            'border-subtle bg-inset text-ink hover:border-accent-sky/50 hover:bg-surface/80',
          roleTagClass:
            'bg-surface/85 text-ink-muted ring-1 ring-subtle/75',
          description: 'Single-node mode. Configure peer health URLs to monitor failover.',
        };
    }
  })();

  const ModeIcon = modeDisplay.icon;
  const primaryActive = failover ? failover.primary.isCurrent : true;
  const failoverActive = failover ? failover.failover.isCurrent : false;

  return (
    <div className="relative">
      {variant === 'topbar' ? (
        <button
          ref={triggerRef}
          type="button"
          popoverTarget={panelId}
          aria-expanded={open}
          aria-controls={panelId}
          title="Switch Pulse node or inspect failover status"
          style={triggerStyle}
          className={`hidden h-8 items-center gap-2 rounded-[var(--radius-control)] border px-2.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-sky sm:inline-flex ${
            open
              ? 'border-accent-sky/50 bg-accent-sky/12 text-ink shadow-xs'
              : modeDisplay.compactClass
          }`}
        >
          <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
            {modeDisplay.ping && (
              <span
                className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-50 ${modeDisplay.dotClass}`}
              />
            )}
            <span
              className={`relative inline-flex h-2 w-2 rounded-full ${modeDisplay.dotClass}`}
            />
          </span>
          <span className="font-medium tracking-tight text-ink">
            {modeDisplay.nodeLabel}
          </span>
          <span
            className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-medium uppercase leading-none tracking-wide ${modeDisplay.roleTagClass}`}
          >
            {modeDisplay.roleTag}
          </span>
          <ChevronDown
            className={`h-3 w-3 text-ink-muted transition-transform duration-200 ${
              open ? 'rotate-180 text-accent-sky' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          popoverTarget={panelId}
          aria-expanded={open}
          aria-controls={panelId}
          title="Switch Pulse node or inspect failover status"
          style={triggerStyle}
          className={`inline-flex items-center gap-2.5 rounded-[var(--radius-control)] border px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-sky ${
            open
              ? 'border-accent-sky/55 bg-accent-sky/12 shadow-xs'
              : modeDisplay.heroClass
          }`}
        >
          <span
            className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${modeDisplay.heroIconClass}`}
            aria-hidden="true"
          >
            <ModeIcon className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 leading-tight">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <span
                className={`h-1.5 w-1.5 shrink-0 rounded-full ${modeDisplay.dotClass}`}
                aria-hidden="true"
              />
              <span>{modeDisplay.nodeLabel}</span>
            </span>
            <span className="block font-mono text-[10px] text-ink-muted">
              {modeDisplay.heroSubtitle}
            </span>
          </span>
          <ChevronDown
            className={`ml-0.5 h-3.5 w-3.5 shrink-0 text-ink-muted transition-transform duration-200 ${
              open ? 'rotate-180 text-accent-sky' : ''
            }`}
            aria-hidden="true"
          />
        </button>
      )}

      <div
        ref={panelRef}
        id={panelId}
        popover="auto"
        aria-label="Node and failover switcher"
        style={panelStyle}
        className={`pulse-popover ${alignClass} w-[min(calc(100dvw-1rem),20rem)] p-3.5`}
      >
        <div className="space-y-3">
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              Nodes &amp; Failover
            </span>
            <button
              type="button"
              onClick={() => void refreshStatus()}
              disabled={checking}
              className="inline-flex items-center gap-1 rounded-md border border-subtle bg-inset px-2 py-0.5 font-mono text-[10px] text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-accent-sky disabled:opacity-50"
            >
              <RefreshCw
                className={`h-2.5 w-2.5 ${checking ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{checking ? 'Checking…' : 'Re-check'}</span>
            </button>
          </div>

          <p className="text-[11px] leading-snug text-ink-muted">
            {modeDisplay.description}
          </p>

          {/* Node Cards */}
          <div className="space-y-2">
            {/* Primary VPS */}
            <div
              className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 ${
                primaryActive
                  ? 'border-emerald-500/35 bg-emerald-500/8'
                  : 'border-subtle bg-inset/60'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      failover?.primary.ok !== false
                        ? 'bg-emerald-500'
                        : 'bg-rose-500'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-ink">
                    Cloud VPS
                  </span>
                  <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] uppercase text-ink-muted">
                    Primary
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-ink-muted">
                  <span className="truncate">{hostFromUrl(primaryOrigin)}</span>
                  {failover && !primaryActive && failover.primary.latencyMs !== null && (
                    <span>&middot; {failover.primary.latencyMs}ms</span>
                  )}
                  {failover && !failover.primary.ok && (
                    <span className="text-accent-rose">&middot; offline</span>
                  )}
                </div>
              </div>

              {primaryActive ? (
                <span className="shrink-0 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-emerald">
                  Active
                </span>
              ) : (
                <a
                  href={primaryOrigin}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-strong bg-surface px-2 py-1 text-[11px] font-medium text-ink transition-colors hover:border-accent-sky/70 hover:text-accent-sky"
                >
                  <span>Switch</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>

            {/* Failover Mac mini */}
            <div
              className={`flex items-center justify-between gap-2 rounded-lg border p-2.5 ${
                failoverActive
                  ? 'border-amber-500/40 bg-amber-500/10'
                  : 'border-subtle bg-inset/60'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      failover?.failover.ok
                        ? 'bg-emerald-500'
                        : failover
                          ? 'bg-amber-500'
                          : 'bg-zinc-400'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs font-semibold text-ink">
                    Mac mini
                  </span>
                  <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[9px] uppercase text-ink-muted">
                    Failover
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-ink-muted">
                  <span className="truncate">{hostFromUrl(failoverOrigin)}</span>
                  {failover && !failoverActive && failover.failover.ok && failover.failover.latencyMs !== null && (
                    <span className="text-accent-emerald">
                      &middot; {failover.failover.latencyMs}ms
                    </span>
                  )}
                  {failover && !failover.failover.ok && (
                    <span className="text-accent-amber">&middot; offline</span>
                  )}
                </div>
              </div>

              {failoverActive ? (
                <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-amber">
                  Active
                </span>
              ) : (
                <a
                  href={failoverOrigin}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-strong bg-surface px-2 py-1 text-[11px] font-medium text-ink transition-colors hover:border-accent-sky/70 hover:text-accent-sky"
                >
                  <span>Switch</span>
                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>
          </div>

          {/* Auto-Failover URL shortcut */}
          <a
            href={autoOrigin}
            className="flex items-center justify-between gap-2 rounded-lg border border-subtle bg-elevated/60 px-2.5 py-2 text-xs transition-colors hover:border-accent-sky/60"
          >
            <span className="inline-flex items-center gap-2 text-ink-secondary">
              <PulseLogo className="h-3.5 w-3.5 shrink-0" />
              <span>
                <strong className="font-medium text-ink">Auto-Failover</strong>
                <span className="ml-1.5 font-mono text-[10px] text-ink-muted">
                  pulse.scheuber.dev
                </span>
              </span>
            </span>
            <ArrowRight className="h-3 w-3 text-ink-muted" aria-hidden="true" />
          </a>

          {/* Diagnostics & Debug Footer */}
          <div className="flex items-center justify-between gap-2 border-t border-subtle pt-2 font-mono text-[10px] text-ink-muted">
            <Link
              href="/failover"
              className="inline-flex items-center gap-1 font-medium text-accent-sky hover:underline"
            >
              <Activity className="h-3 w-3" aria-hidden="true" />
              <span>Failover Diagnostics</span>
            </Link>
            <a
              href="/_failover/status?format=json"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-ink-secondary"
            >
              <span>Raw JSON</span>
              <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
