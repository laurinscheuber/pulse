'use client';

import { useEffect, useId, useRef, useState } from 'react';
import {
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
  const panelId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [liveFailover, setLiveFailover] = useState<FailoverStatusSummary | null>(
    null
  );
  const [checking, setChecking] = useState(false);

  const failover =
    liveFailover &&
    (!initialFailover || liveFailover.checkedAt >= initialFailover.checkedAt)
      ? liveFailover
      : initialFailover;

  // Dismiss on outside click or Escape
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  async function refreshStatus() {
    if (checking) return;
    setChecking(true);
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
  }

  function handleToggle() {
    const nextOpen = !open;
    setOpen(nextOpen);
    if (nextOpen && !failover) {
      void refreshStatus();
    }
  }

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
          heroLabel: 'Normal Mode · VPS Primary',
          compactLabel: 'Normal · VPS',
          dotClass: 'bg-emerald-500',
          heroClass: 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald',
          compactClass:
            'border-subtle bg-surface text-ink-secondary hover:border-strong hover:text-ink',
          description:
            'Cloudflare routes traffic to Cloud VPS. Switch directly to Mac mini anytime to inspect or test standby.',
        };
      case 'failover_active':
        return {
          icon: Zap,
          heroLabel: 'FAILOVER ACTIVE · Mac mini',
          compactLabel: 'Failover · Mac mini',
          dotClass: 'bg-amber-500 animate-pulse',
          heroClass: 'border-amber-500/45 bg-amber-500/15 text-accent-amber',
          compactClass:
            'border-amber-500/45 bg-amber-500/12 text-accent-amber hover:border-amber-500/70',
          description:
            'Primary Cloud VPS is unreachable — Mac mini is actively serving Pulse.',
        };
      case 'degraded_standby':
        return {
          icon: ShieldAlert,
          heroLabel: 'Primary VPS · Standby Offline',
          compactLabel: 'VPS · Standby Off',
          dotClass: 'bg-amber-500',
          heroClass: 'border-amber-500/35 bg-amber-500/10 text-accent-amber',
          compactClass:
            'border-amber-500/35 bg-amber-500/10 text-accent-amber hover:border-amber-500/60',
          description:
            'Primary VPS is healthy, but Mac mini failover did not respond to health checks.',
        };
      case 'failover_standby_direct':
        return {
          icon: Server,
          heroLabel: 'Direct Standby · Mac mini',
          compactLabel: 'Mac mini · Direct',
          dotClass: 'bg-sky-500',
          heroClass: 'border-sky-500/35 bg-sky-500/10 text-accent-sky',
          compactClass:
            'border-sky-500/35 bg-sky-500/10 text-accent-sky hover:border-sky-500/60',
          description:
            'You are viewing the Mac mini standby directly while Cloud VPS is healthy.',
        };
      default:
        return {
          icon: CheckCircle2,
          heroLabel: `Standalone · ${failover?.currentNode ?? nodeName}`,
          compactLabel: failover?.currentNode ?? nodeName,
          dotClass: 'bg-emerald-500',
          heroClass: 'border-subtle bg-elevated text-ink-secondary',
          compactClass:
            'border-subtle bg-surface text-ink-secondary hover:border-strong hover:text-ink',
          description: 'Single-node mode. Configure peer health URLs to monitor failover.',
        };
    }
  })();

  const ModeIcon = modeDisplay.icon;
  const primaryActive = failover ? failover.primary.isCurrent : true;
  const failoverActive = failover ? failover.failover.isCurrent : false;

  return (
    <div ref={containerRef} className="relative">
      {variant === 'topbar' ? (
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-haspopup="dialog"
          title="Switch Pulse node or inspect failover status"
          onClick={handleToggle}
          className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky sm:inline-flex ${modeDisplay.compactClass}`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${modeDisplay.dotClass}`}
            aria-hidden="true"
          />
          <Server className="h-3 w-3 opacity-70" aria-hidden="true" />
          <span>{modeDisplay.compactLabel}</span>
          <ChevronDown
            className={`h-3 w-3 opacity-60 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          aria-haspopup="dialog"
          title="Switch Pulse node or inspect failover status"
          onClick={handleToggle}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent-sky ${modeDisplay.heroClass}`}
        >
          <ModeIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{modeDisplay.heroLabel}</span>
          <ChevronDown
            className={`h-3 w-3 opacity-75 transition-transform ${open ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      )}

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Node and failover switcher"
          className={`absolute top-full z-50 mt-2 w-80 rounded-xl border border-subtle bg-surface p-3.5 shadow-xl shadow-black/25 ${
            variant === 'topbar' ? 'left-0' : 'left-0 sm:left-auto sm:right-0'
          }`}
        >
          <div className="space-y-3">
            {/* Header */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Nodes &amp; Failover
              </span>
              <button
                type="button"
                onClick={refreshStatus}
                disabled={checking}
                className="inline-flex items-center gap-1 rounded-md border border-subtle bg-inset px-2 py-0.5 font-mono text-[10px] text-ink-secondary transition-colors hover:border-strong hover:text-ink disabled:opacity-50"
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

            {/* Subtle debug footer */}
            <div className="flex items-center justify-between border-t border-subtle pt-2 font-mono text-[10px] text-ink-muted">
              <span>Node: {failover?.currentNode ?? nodeName}</span>
              <a
                href="/_failover/status"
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
      )}
    </div>
  );
}
