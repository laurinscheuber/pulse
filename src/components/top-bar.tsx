'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import type { AlertChannelConfig } from '@/lib/clients/ntfy';
import type { FailoverStatusSummary } from '@/lib/failover';
import { formatRelativeTime } from '@/lib/format';
import { PulseLogo } from '@/components/pulse-logo';
import { NodeSwitcher } from '@/components/node-switcher';
import { SettingsMenu } from '@/components/settings-menu';
import {
  CommandPalette,
  type PaletteSearchItem,
} from '@/components/command-palette';

interface TopBarProps {
  nodeName: string;
  lastSyncAt: string | null;
  alertChannels?: AlertChannelConfig;
  failover?: FailoverStatusSummary;
  searchItems?: PaletteSearchItem[];
}

const SECTION_LINKS = [
  { id: 'fleet', label: 'Projects', href: '/#fleet' },
  { id: 'uptime', label: 'Uptime', href: '/#uptime' },
  { id: 'domains', label: 'Domains', href: '/#domains' },
  { id: 'seo', label: 'SEO', href: '/#seo' },
] as const;

type SectionId = (typeof SECTION_LINKS)[number]['id'];

export function TopBar({
  nodeName,
  lastSyncAt,
  alertChannels,
  failover,
  searchItems = [],
}: TopBarProps) {
  const router = useRouter();
  const pathname = usePathname();
  const navRef = useRef<HTMLElement>(null);
  const manualPickLockUntilRef = useRef<number>(0);
  const lastScrollYRef = useRef<number>(0);
  const [activeSection, setActiveSection] = useState<SectionId>('fleet');
  const [syncing, setSyncing] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{
    type: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  const isHome = pathname === '/';
  const isSeo = pathname.startsWith('/seo');

  // Click-aware scroll-spy: respects explicit tab clicks (even near bottom of short pages)
  // and tracks whichever section header sits in the upper viewport while scrolling manually.
  useEffect(() => {
    if (!isHome) return;

    const computeVisibleSection = (): SectionId => {
      const headerOffset = 140;
      let current: SectionId = 'fleet';
      for (const item of SECTION_LINKS) {
        const el = document.getElementById(item.id);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        if (rect.top <= headerOffset) {
          current = item.id;
        }
      }
      return current;
    };

    const syncFromHashOrScroll = () => {
      const hash = window.location.hash.replace('#', '');
      if (
        hash === 'fleet' ||
        hash === 'uptime' ||
        hash === 'domains' ||
        hash === 'seo'
      ) {
        setActiveSection(hash);
      } else {
        setActiveSection(computeVisibleSection());
      }
    };

    syncFromHashOrScroll();
    lastScrollYRef.current = window.scrollY;

    let rafId = 0;
    const onScroll = () => {
      if (Date.now() < manualPickLockUntilRef.current) {
        lastScrollYRef.current = window.scrollY;
        return;
      }
      // Only re-evaluate when user actually scrolled meaningfully
      if (Math.abs(window.scrollY - lastScrollYRef.current) < 8) return;
      lastScrollYRef.current = window.scrollY;

      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        setActiveSection(computeVisibleSection());
      });
    };

    const onHashChange = () => {
      manualPickLockUntilRef.current = Date.now() + 800;
      syncFromHashOrScroll();
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('hashchange', onHashChange);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, [isHome]);

  const handleSyncNow = useCallback(async () => {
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
          text: data.error ?? 'Sync failed',
        });
      } else if (data.status === 'partial') {
        setSyncFeedback({
          type: 'warn',
          text: `Partial (${data.durationMs ?? 0}ms)`,
        });
      } else {
        setSyncFeedback({
          type: 'ok',
          text: `Synced (${data.durationMs ?? 0}ms)`,
        });
      }

      router.refresh();
    } catch {
      setSyncFeedback({ type: 'error', text: 'Sync network error' });
    } finally {
      setSyncing(false);
      setTimeout(() => setSyncFeedback(null), 4000);
    }
  }, [router, syncing]);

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

  return (
    <header className="pulse-header sticky top-0 z-30 border-b border-subtle pt-[env(safe-area-inset-top,0px)]">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-3 gap-y-0 pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] sm:px-6 md:min-h-13 md:flex-nowrap">
        {/* Left: Brand + Node Switcher */}
        <div className="flex min-h-12 items-center gap-2.5 sm:gap-3">
          <Link
            href="/"
            className="flex items-center gap-2 text-ink hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent-sky"
          >
            <PulseLogo className="h-5 w-5 shrink-0" />
            <span className="text-sm font-semibold tracking-tight">Pulse</span>
          </Link>

          <span
            className="hidden h-4 w-px bg-subtle/80 sm:block"
            aria-hidden="true"
          />

          <NodeSwitcher
            failover={failover}
            nodeName={nodeName}
            variant="topbar"
          />
        </div>

        {/* Single Semantic Navigation: 4-tab strip on mobile, centered inline nav on md+ */}
        <nav
          ref={navRef}
          aria-label="Dashboard sections"
          className="scrollspy-nav order-last grid w-full grid-cols-4 gap-1 border-t border-subtle/70 py-1.5 md:order-none md:flex md:w-auto md:items-center md:border-t-0 md:py-0"
        >
          {SECTION_LINKS.map((item) => {
            const isSeoPageActive = isSeo && item.id === 'seo';
            if (isHome) {
              const isActive = activeSection === item.id;
              return (
                <a
                  key={item.id}
                  href={`#${item.id}`}
                  data-section={item.id}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={() => {
                    manualPickLockUntilRef.current = Date.now() + 900;
                    setActiveSection(item.id);
                  }}
                  className="inline-flex min-h-9 items-center justify-center rounded-[var(--radius-control)] px-2 py-1.5 text-center text-xs font-medium text-ink-secondary transition-colors hover:bg-elevated/80 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky md:min-h-0 md:px-3"
                >
                  {item.label}
                </a>
              );
            }
            return (
              <Link
                key={item.id}
                href={item.href}
                aria-current={isSeoPageActive ? 'page' : undefined}
                className={`inline-flex min-h-9 items-center justify-center rounded-[var(--radius-control)] px-2 py-1.5 text-center text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky md:min-h-0 md:px-3 ${
                  isSeoPageActive
                    ? 'bg-accent-sky/12 font-semibold text-accent-sky ring-1 ring-accent-sky/30'
                    : 'text-ink-secondary hover:bg-elevated/80 hover:text-ink'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        {/* Right: Quick Search (Cmd+K), Icon-Only Sync, Settings (incl. Install), Logout */}
        <div className="flex min-h-12 items-center gap-1.5">
          {syncFeedback && (
            <span
              role="status"
              className={`hidden items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium lg:inline-flex ${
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
          )}

          <CommandPalette items={searchItems} onTriggerSync={handleSyncNow} />

          <button
            type="button"
            onClick={handleSyncNow}
            disabled={syncing}
            aria-label={syncing ? 'Syncing data sources' : 'Sync now'}
            title={`Sync now · Last synced ${formatRelativeTime(lastSyncAt)}`}
            className="topbar-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-subtle bg-inset text-ink-secondary transition-colors hover:border-accent-sky/60 hover:text-accent-sky focus-visible:outline-2 focus-visible:outline-accent-sky disabled:cursor-not-allowed disabled:opacity-60 sm:h-8 sm:w-8"
          >
            <RefreshCw
              className={`h-4 w-4 sm:h-3.5 sm:w-3.5 ${syncing ? 'animate-spin text-accent-sky' : ''}`}
              aria-hidden="true"
            />
          </button>

          <SettingsMenu alertChannels={alertChannels} />

          <button
            type="button"
            onClick={handleLogout}
            disabled={signingOut}
            aria-label="Sign out"
            title="Sign out"
            className="topbar-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border border-subtle bg-inset text-ink-secondary transition-colors hover:border-accent-sky/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky disabled:opacity-50 sm:h-8 sm:w-8"
          >
            <LogOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Mobile sync status toast bar (visible below lg so phone users get feedback on Sync) */}
      {syncFeedback && (
        <div
          role="status"
          className={`flex items-center justify-center gap-1.5 border-t px-3 py-1 text-[11px] font-medium lg:hidden ${
            syncFeedback.type === 'ok'
              ? 'border-emerald-500/25 bg-emerald-500/10 text-accent-emerald'
              : syncFeedback.type === 'warn'
                ? 'border-amber-500/25 bg-amber-500/10 text-accent-amber'
                : 'border-rose-500/25 bg-rose-500/10 text-accent-rose'
          }`}
        >
          {syncFeedback.type === 'ok' ? (
            <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
          ) : (
            <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
          )}
          <span>{syncFeedback.text}</span>
        </div>
      )}
    </header>
  );
}
