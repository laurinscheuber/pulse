'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Copy,
  ExternalLink,
  RefreshCw,
  Server,
  ShieldAlert,
  ShieldCheck,
  XCircle,
  Zap,
} from 'lucide-react';
import type {
  FailoverDiagnosticsResponse,
  OriginProbeResult,
} from '@/app/api/failover/diagnostics/route';
import type { StatefulFailoverResponse } from '@/lib/stateful-failover';
import { SiteIcon } from '@/components/site-icon';
import { StatefulFailoverPanel } from '@/components/stateful-failover-panel';

interface FailoverDiagnosticsClientProps {
  initialData: FailoverDiagnosticsResponse;
  initialStateful: StatefulFailoverResponse;
}

function formatTimeCH(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return d.toLocaleTimeString('de-CH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'Europe/Zurich',
  });
}

function OriginTile({
  title,
  role,
  probe,
  isActive,
}: {
  title: string;
  role: string;
  probe: OriginProbeResult;
  isActive: boolean;
}) {
  return (
    <div
      className={`rounded-[var(--radius-control)] border p-3 transition-colors ${
        isActive
          ? 'border-accent-sky/45 bg-accent-sky/8'
          : probe.ok
            ? 'border-subtle bg-inset/55'
            : 'border-rose-500/30 bg-rose-500/6'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`h-2 w-2 shrink-0 rounded-full ${
              probe.ok ? 'bg-emerald-500' : 'bg-rose-500'
            }`}
            aria-hidden="true"
          />
          <span className="truncate text-xs font-semibold text-ink">
            {title}
          </span>
          <span className="rounded bg-surface/85 px-1.5 py-0.5 font-mono text-[9px] uppercase leading-none text-ink-muted ring-1 ring-subtle/70">
            {role}
          </span>
        </div>

        <span
          className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
            isActive
              ? 'border-accent-sky/40 bg-accent-sky/12 text-accent-sky'
              : probe.ok
                ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                : 'border-rose-500/30 bg-rose-500/10 text-accent-rose'
          }`}
        >
          {isActive ? 'Serving' : probe.ok ? 'Ready' : 'Offline'}
        </span>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums">
        <a
          href={probe.origin}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-w-0 items-center gap-1 truncate text-ink-muted hover:text-accent-sky"
        >
          <span className="truncate">
            {probe.origin.replace(/^https?:\/\//, '')}
          </span>
          <ExternalLink className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
        </a>

        <div className="flex shrink-0 items-center gap-2">
          <span
            className={
              probe.ok ? 'font-medium text-accent-emerald' : 'font-medium text-accent-rose'
            }
          >
            {probe.httpStatus ? `HTTP ${probe.httpStatus}` : 'Timeout'}
          </span>
          <span className="text-ink-muted">{probe.latencyMs}ms</span>
        </div>
      </div>

      {probe.payload?.database && (
        <p className="mt-1.5 font-mono text-[10px] text-ink-muted tabular-nums">
          DB: <strong className="text-ink-secondary">{probe.payload.database}</strong>
          {probe.payload.latencyMs !== undefined
            ? ` (${probe.payload.latencyMs}ms)`
            : ''}
          {probe.payload.node ? ` · Node: ${probe.payload.node}` : ''}
        </p>
      )}

      {probe.error && (
        <p className="mt-1.5 rounded border border-rose-500/25 bg-rose-500/8 px-2 py-1 font-mono text-[10px] text-accent-rose">
          {probe.error}
        </p>
      )}
    </div>
  );
}

export function FailoverDiagnosticsClient({
  initialData,
  initialStateful,
}: FailoverDiagnosticsClientProps) {
  const [data, setData] = useState<FailoverDiagnosticsResponse>(initialData);
  const [probing, setProbing] = useState(false);
  const [copied, setCopied] = useState(false);

  async function handleReprobe() {
    if (probing) return;
    setProbing(true);
    try {
      const res = await fetch('/api/failover/diagnostics', {
        cache: 'no-store',
      });
      if (res.ok) {
        const next = (await res.json()) as FailoverDiagnosticsResponse;
        setData(next);
      }
    } finally {
      setProbing(false);
    }
  }

  async function handleCopyJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(data, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  const readyCount = data.sites.filter((s) => s.haReady).length;
  const vpsHealthyCount = data.sites.filter((s) => s.primary.ok).length;
  const macHealthyCount = data.sites.filter((s) => s.failover.ok).length;
  const isFailoverActive = data.clusterMode === 'failover_active';

  return (
    <main className="pulse-main mx-auto flex max-w-[1200px] flex-col gap-5 pb-[max(2rem,env(safe-area-inset-bottom,0px))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] pt-4 sm:px-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-subtle bg-surface px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Dashboard</span>
          </Link>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-ink sm:text-lg">
              Failover &amp; HA Diagnostics
            </h1>
            <p className="font-mono text-[11px] text-ink-muted tabular-nums">
              Serving node: {data.currentNode} &middot; Checked{' '}
              {formatTimeCH(data.checkedAt)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href="/_failover/status?format=json"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border border-subtle bg-inset px-2.5 font-mono text-[11px] text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-ink"
          >
            <span>Edge Worker JSON</span>
            <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={() => void handleReprobe()}
            disabled={probing}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] bg-accent-sky px-3 text-xs font-medium text-accent-contrast transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent-sky disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${probing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{probing ? 'Probing…' : 'Re-probe All'}</span>
          </button>
        </div>
      </div>

      {/* Cluster Summary Strip */}
      <section
        aria-label="Failover cluster summary"
        className={`pulse-card border bg-surface p-4 sm:p-5 ${
          isFailoverActive ? 'border-amber-500/45' : 'border-subtle'
        }`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-control)] border ${
                isFailoverActive
                  ? 'border-amber-500/40 bg-amber-500/15 text-accent-amber'
                  : 'border-accent-sky/30 bg-accent-sky/12 text-accent-sky'
              }`}
              aria-hidden="true"
            >
              {isFailoverActive ? (
                <Zap className="h-5 w-5" />
              ) : (
                <ShieldCheck className="h-5 w-5" />
              )}
            </span>
            <div>
              <h2 className="text-sm font-semibold text-ink sm:text-base">
                {isFailoverActive
                  ? 'Failover Active — Traffic served via Mac mini'
                  : 'Normal Mode — Cloud VPS Primary active'}
              </h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Live probes test both Cloud VPS and Mac mini origins directly plus Cloudflare Edge Worker headers.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
            <div className="rounded-[var(--radius-control)] border border-subtle bg-inset/70 px-3 py-1.5">
              <span className="block text-[9px] uppercase text-ink-muted">
                Full HA Ready
              </span>
              <strong
                className={`text-sm font-semibold ${
                  readyCount === data.sites.length
                    ? 'text-accent-emerald'
                    : 'text-accent-sky'
                }`}
              >
                {readyCount}/{data.sites.length}
              </strong>
            </div>
            <div className="rounded-[var(--radius-control)] border border-subtle bg-inset/70 px-3 py-1.5">
              <span className="block text-[9px] uppercase text-ink-muted">
                VPS Origins
              </span>
              <strong
                className={`text-sm font-semibold ${
                  vpsHealthyCount === data.sites.length
                    ? 'text-accent-emerald'
                    : 'text-accent-amber'
                }`}
              >
                {vpsHealthyCount}/{data.sites.length}
              </strong>
            </div>
            <div className="rounded-[var(--radius-control)] border border-subtle bg-inset/70 px-3 py-1.5">
              <span className="block text-[9px] uppercase text-ink-muted">
                Mac Origins
              </span>
              <strong
                className={`text-sm font-semibold ${
                  macHealthyCount === data.sites.length
                    ? 'text-accent-emerald'
                    : 'text-accent-amber'
                }`}
              >
                {macHealthyCount}/{data.sites.length}
              </strong>
            </div>
          </div>
        </div>

        {data.tunnels.length > 0 && (
          <div className="mt-3.5 flex flex-wrap items-center gap-3 border-t border-subtle/80 pt-3 font-mono text-[11px] text-ink-muted">
            {data.tunnels.map((tun) => {
              const healthy = tun.status.toLowerCase() === 'healthy';
              return (
                <span
                  key={tun.id}
                  className="inline-flex items-center gap-1.5"
                >
                  <Cloud className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
                  <span>Tunnel:</span>
                  <strong className="font-medium text-ink">{tun.name}</strong>
                  <span
                    className={`rounded-full border px-1.5 py-0.5 text-[10px] ${
                      healthy
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                        : 'border-rose-500/30 bg-rose-500/10 text-accent-rose'
                    }`}
                  >
                    {tun.status} · {tun.connectionsCount} conns
                  </span>
                </span>
              );
            })}
          </div>
        )}
      </section>

      {/* Stateful Warm-Standby Manual Switch (Assessment SCS + Invoicy/Supabase) */}
      <StatefulFailoverPanel initialStateful={initialStateful} />

      {/* Per-Site HA Probe Cards */}
      <section aria-label="Per-site failover probes" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">
            Automatic Stateless Edge Failover ({data.sites.length} Sites)
          </h2>
          <span className="font-mono text-[10px] text-ink-muted">
            Cloudflare Worker · &lt;5s Auto-Switch
          </span>
        </div>
        {data.sites.map((site) => (
          <article
            key={site.id}
            className="pulse-card border border-subtle bg-surface p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-subtle/75 pb-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <SiteIcon host={site.domain} label={site.label} size="md" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-sm font-semibold text-ink">
                      {site.label}
                    </h3>
                    <a
                      href={`https://${site.domain}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-ink-muted hover:text-accent-sky"
                    >
                      <span>{site.domain}</span>
                      <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </div>

              {/* 3-Step HA Readiness Pills */}
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                    site.primary.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                      : 'border-rose-500/30 bg-rose-500/10 text-accent-rose'
                  }`}
                >
                  {site.primary.ok ? (
                    <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-2.5 w-2.5" aria-hidden="true" />
                  )}
                  VPS Origin
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                    site.failover.ok
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                      : 'border-amber-500/35 bg-amber-500/10 text-accent-amber'
                  }`}
                >
                  {site.failover.ok ? (
                    <CheckCircle2 className="h-2.5 w-2.5" aria-hidden="true" />
                  ) : (
                    <ShieldAlert className="h-2.5 w-2.5" aria-hidden="true" />
                  )}
                  Mac Tunnel
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                    site.edgeFailoverActive
                      ? 'border-accent-sky/35 bg-accent-sky/12 text-accent-sky'
                      : 'border-subtle bg-inset text-ink-muted'
                  }`}
                >
                  <Server className="h-2.5 w-2.5" aria-hidden="true" />
                  {site.edgeFailoverActive
                    ? `Worker (${site.publicRoute.workerOrigin})`
                    : site.publicRoute.cfProxied
                      ? 'CF Proxy · No Worker Route'
                      : 'Direct DNS (Gray Cloud)'}
                </span>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
              <OriginTile
                title="Cloud VPS"
                role="Primary"
                probe={site.primary}
                isActive={site.activeOrigin === 'vps-primary'}
              />
              <OriginTile
                title="Mac mini"
                role="Failover"
                probe={site.failover}
                isActive={site.activeOrigin === 'mac-mini-failover'}
              />
            </div>
          </article>
        ))}
      </section>

      {/* Collapsible Formatted Raw JSON */}
      <details className="pulse-card group overflow-hidden border border-subtle bg-surface">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-xs font-medium text-ink-secondary hover:bg-elevated/40 [&::-webkit-details-marker]:hidden">
          <span>Raw Diagnostic JSON Payload</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                void handleCopyJson();
              }}
              className="inline-flex items-center gap-1 rounded border border-subtle bg-inset px-2 py-0.5 font-mono text-[10px] text-ink-secondary hover:border-accent-sky/50 hover:text-accent-sky"
            >
              {copied ? (
                <>
                  <Check className="h-3 w-3 text-accent-emerald" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" aria-hidden="true" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>
            <ChevronDown
              className="h-3.5 w-3.5 text-ink-muted transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </div>
        </summary>
        <pre className="pulse-scroll-thin max-h-96 overflow-auto border-t border-subtle bg-inset/60 p-4 font-mono text-[11px] leading-relaxed text-ink-secondary">
          {JSON.stringify(data, null, 2)}
        </pre>
      </details>
    </main>
  );
}
