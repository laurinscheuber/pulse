'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  LogOut,
  RefreshCw,
  Server,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import type { AlertChannelConfig } from '@/lib/clients/ntfy';
import { formatRelativeTime } from '@/lib/format';
import { PulseLogo } from '@/components/pulse-logo';
import { InstallAppButton } from '@/components/install-app-button';
import { SettingsMenu } from '@/components/settings-menu';

interface TopBarProps {
  nodeName: string;
  lastSyncAt: string | null;
  alertChannels?: AlertChannelConfig;
  failoverMode?: string;
}

export function TopBar({
  nodeName,
  lastSyncAt,
  alertChannels,
  failoverMode,
}: TopBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [syncing, setSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{
    type: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  async function handleSyncNow() {
    if (syncing) return;
    setSyncing(true);
    setSyncFeedback(null);

    try {
      const res = await fetch('/api/sync', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        status?: string;
        durationMs?: number;
        error?: string;
      };

      if (res.status === 401) {
        router.replace('/login');
        return;
      }

      if (!res.ok && data.status !== 'partial') {
        setSyncFeedback({
          type: 'error',
          text: data.error ?? 'Sync failed — check logs',
        });
      } else if (data.status === 'partial') {
        setSyncFeedback({
          type: 'warn',
          text: `Partial sync (${data.durationMs ?? 0}ms)`,
        });
      } else {
        setSyncFeedback({
          type: 'ok',
          text: `Synced (${data.durationMs ?? 0}ms)`,
        });
      }

      router.refresh();
    } catch {
      setSyncFeedback({ type: 'error', text: 'Network error during sync' });
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncFeedback(null), 5000);
    }
  }

  async function handleLogout() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/login');
      router.refresh();
    }
  }

  const isHome = pathname === '/';
  const isSeo = pathname.startsWith('/seo');

  return (
    <header className="sticky top-0 z-30 border-b border-subtle bg-canvas/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 text-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-sky"
          >
            <PulseLogo className="h-6 w-6 shrink-0" />
            <span className="text-sm font-semibold tracking-tight">Pulse</span>
          </Link>

          <a
            href="/api/health"
            target="_blank"
            rel="noopener noreferrer"
            title={`Active node: ${nodeName} — click to inspect /api/health`}
            className={`hidden items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors sm:inline-flex ${
              failoverMode === 'failover_active'
                ? 'border-amber-500/45 bg-amber-500/12 text-accent-amber'
                : 'border-subtle bg-surface text-ink-secondary hover:border-strong hover:text-ink'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                failoverMode === 'failover_active'
                  ? 'bg-amber-500 animate-pulse'
                  : 'bg-emerald-500'
              }`}
              aria-hidden="true"
            />
            <Server className="h-3 w-3 opacity-70" aria-hidden="true" />
            <span>
              {failoverMode === 'failover_active'
                ? 'Failover · Mac mini'
                : failoverMode === 'normal'
                  ? 'Normal · VPS'
                  : nodeName}
            </span>
          </a>

          <nav aria-label="Primary sections" className="hidden items-center gap-1 md:flex">
            <Link
              href="/"
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                isHome
                  ? 'bg-elevated text-ink ring-1 ring-subtle'
                  : 'text-ink-secondary hover:bg-elevated hover:text-ink'
              }`}
            >
              Overview
            </Link>
            <Link
              href="/#seo"
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                isSeo
                  ? 'bg-elevated text-ink ring-1 ring-subtle'
                  : 'text-ink-secondary hover:bg-elevated hover:text-ink'
              }`}
            >
              SEO / GSC
            </Link>
            <Link
              href="/#uptime"
              className="rounded-md px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-elevated hover:text-ink"
            >
              Uptime
            </Link>
            <Link
              href="/#servers"
              className="rounded-md px-2.5 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-elevated hover:text-ink"
            >
              Servers
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          {syncFeedback ? (
            <span
              role="status"
              className={`hidden items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium sm:inline-flex ${
                syncFeedback.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                  : syncFeedback.type === 'warn'
                    ? 'border-amber-500/30 bg-amber-500/10 text-accent-amber'
                    : 'border-rose-500/30 bg-rose-500/10 text-accent-rose'
              }`}
            >
              {syncFeedback.type === 'ok' ? (
                <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              )}
              {syncFeedback.text}
            </span>
          ) : (
            <span
              title={lastSyncAt ? `Last sync: ${lastSyncAt}` : 'Not synced yet'}
              className="hidden font-mono text-[11px] text-ink-muted lg:inline"
            >
              Synced {formatRelativeTime(lastSyncAt)}
            </span>
          )}

          <InstallAppButton />

          <button
            type="button"
            onClick={handleSyncNow}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-md border border-strong bg-surface px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent-sky/70 hover:bg-elevated focus-visible:outline-2 focus-visible:outline-accent-sky disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-accent-sky ${syncing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{syncing ? 'Syncing…' : 'Sync Now'}</span>
          </button>

          <SettingsMenu alertChannels={alertChannels} />

          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex items-center justify-center rounded-md border border-subtle bg-inset p-1.5 text-ink-secondary transition-colors hover:border-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
