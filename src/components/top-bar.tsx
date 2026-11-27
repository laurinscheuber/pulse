'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity,
  LogOut,
  RefreshCw,
  Server,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { formatRelativeTime } from '@/lib/format';

interface TopBarProps {
  nodeName: string;
  lastSyncAt: string | null;
}

export function TopBar({ nodeName, lastSyncAt }: TopBarProps) {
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
    <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-[#09090b]/90 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="flex items-center gap-2 text-zinc-100 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-500"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900 text-sky-400">
              <Activity className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="text-sm font-semibold tracking-tight">Pulse</span>
          </Link>

          <a
            href="/api/health"
            target="_blank"
            rel="noopener noreferrer"
            title="Inspect failover health endpoint (/api/health)"
            className="hidden items-center gap-1.5 rounded-full border border-zinc-800 bg-zinc-900/80 px-2.5 py-0.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-zinc-700 hover:text-zinc-100 sm:inline-flex"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
            <Server className="h-3 w-3 text-zinc-500" aria-hidden="true" />
            <span>{nodeName}</span>
          </a>

          <nav aria-label="Primary sections" className="hidden items-center gap-1 md:flex">
            <Link
              href="/"
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                isHome
                  ? 'bg-zinc-800/90 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              Overview
            </Link>
            <Link
              href="/#seo"
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                isSeo
                  ? 'bg-zinc-800/90 text-zinc-100'
                  : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              SEO / GSC
            </Link>
            <Link
              href="/#servers"
              className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-200"
            >
              Servers
            </Link>
            <Link
              href="/#uptime"
              className="rounded-md px-2.5 py-1 text-xs font-medium text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-zinc-200"
            >
              Uptime
            </Link>
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {syncFeedback ? (
            <span
              role="status"
              className={`hidden items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium sm:inline-flex ${
                syncFeedback.type === 'ok'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                  : syncFeedback.type === 'warn'
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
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
              className="hidden font-mono text-[11px] text-zinc-500 lg:inline"
            >
              Synced {formatRelativeTime(lastSyncAt)}
            </span>
          )}

          <button
            type="button"
            onClick={handleSyncNow}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-900 px-2.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:border-sky-500/60 hover:bg-zinc-800 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-sky-400 ${syncing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{syncing ? 'Syncing…' : 'Sync Now'}</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            aria-label="Sign out"
            title="Sign out"
            className="inline-flex items-center justify-center rounded-md border border-zinc-800 bg-zinc-950 p-1.5 text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-50"
          >
            <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
