'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowRight,
  ExternalLink,
  Moon,
  RefreshCw,
  Search,
  Server,
  Sun,
  X,
} from 'lucide-react';
import { applyThemePreference } from '@/lib/preferences';
import { SiteIcon } from '@/components/site-icon';

const subscribePlatform = () => () => {};

function detectIsApplePlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const uaData = (
    navigator as Navigator & { userAgentData?: { platform?: string } }
  ).userAgentData;
  const raw =
    uaData?.platform || navigator.platform || navigator.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(raw);
}

function getServerPlatform(): boolean {
  return false;
}

export interface PaletteSearchItem {
  id: string;
  group: 'Projects' | 'Uptime' | 'SEO' | 'Actions';
  title: string;
  subtitle?: string;
  badge?: string;
  badgeTone?: 'emerald' | 'amber' | 'rose' | 'sky' | 'neutral';
  keywords?: string;
  href?: string;
  external?: boolean;
  action?: 'sync' | 'theme-light' | 'theme-dark' | 'theme-system';
}

interface CommandPaletteProps {
  items?: PaletteSearchItem[];
  onTriggerSync?: () => void;
}

function toneClass(tone?: PaletteSearchItem['badgeTone']): string {
  switch (tone) {
    case 'emerald':
      return 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald';
    case 'amber':
      return 'border-amber-500/35 bg-amber-500/10 text-accent-amber';
    case 'rose':
      return 'border-rose-500/35 bg-rose-500/10 text-accent-rose';
    case 'sky':
      return 'border-accent-sky/35 bg-accent-sky/12 text-accent-sky';
    default:
      return 'border-subtle bg-elevated text-ink-muted';
  }
}

export function CommandPalette({ items = [], onTriggerSync }: CommandPaletteProps) {
  const router = useRouter();
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const isMac = useSyncExternalStore(
    subscribePlatform,
    detectIsApplePlatform,
    getServerPlatform
  );
  const shortcutLabel = isMac ? '⌘F' : 'Ctrl+F';

  const openModal = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    setQuery('');
    setActiveIndex(0);
    dialog.showModal();
    requestAnimationFrame(() => inputRef.current?.focus());
  }, []);

  const closeModal = useCallback(() => {
    const dialog = dialogRef.current;
    if (dialog?.open) {
      dialog.close();
    }
  }, []);

  // Global keyboard shortcuts:
  // - Cmd+F (macOS) / Ctrl+F (Windows/Linux): opens Quick Search; pressing a 2nd time
  //   while open closes Quick Search and lets browser native Find-in-Page handle it.
  // - Cmd+K / Ctrl+K and "/" (outside inputs) also toggle Quick Search.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;

      if (mod && !e.altKey && !e.shiftKey && key === 'f') {
        if (dialogRef.current?.open) {
          closeModal();
          return;
        }
        e.preventDefault();
        openModal();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && !e.altKey && key === 'k') {
        e.preventDefault();
        if (dialogRef.current?.open) {
          closeModal();
        } else {
          openModal();
        }
        return;
      }

      if (
        e.key === '/' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !dialogRef.current?.open
      ) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        const editable = (e.target as HTMLElement | null)?.isContentEditable;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT' && !editable) {
          e.preventDefault();
          openModal();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeModal, isMac, openModal]);

  // Mandatory Safari light-dismiss fallback when `closedby="any"` is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return (
        e.clientX < r.left ||
        e.clientX > r.right ||
        e.clientY < r.top ||
        e.clientY > r.bottom
      );
    };

    let pressedOutside = false;
    const onPointerDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) {
        dialog.close();
      }
      pressedOutside = false;
    };

    dialog.addEventListener('pointerdown', onPointerDown);
    dialog.addEventListener('pointerup', onPointerUp);
    return () => {
      dialog.removeEventListener('pointerdown', onPointerDown);
      dialog.removeEventListener('pointerup', onPointerUp);
    };
  }, []);

  const allItems = useMemo<PaletteSearchItem[]>(() => {
    const quickActions: PaletteSearchItem[] = [
      {
        id: 'action:sync',
        group: 'Actions',
        title: 'Sync all data sources now',
        subtitle: 'Coolify, UptimeRobot & Search Console',
        keywords: 'refresh reload update sync',
        action: 'sync',
      },
      {
        id: 'action:diagnostics',
        group: 'Actions',
        title: 'Open Failover & HA Diagnostics',
        subtitle: 'Live probes for VPS Primary, Mac mini Tunnel & Edge Worker',
        badge: 'HA',
        badgeTone: 'sky',
        keywords: 'diagnostics failover status ha tunnel worker',
        href: '/failover',
        external: false,
      },
      {
        id: 'action:mac',
        group: 'Actions',
        title: 'Switch to Mac mini Failover',
        subtitle: 'pulse-mac.scheuber.dev',
        badge: 'Standby',
        badgeTone: 'sky',
        keywords: 'failover mac mini node switch',
        href: 'https://pulse-mac.scheuber.dev',
        external: false,
      },
      {
        id: 'action:vps',
        group: 'Actions',
        title: 'Switch to Cloud VPS Primary',
        subtitle: 'pulse-vps.scheuber.dev',
        badge: 'Primary',
        badgeTone: 'emerald',
        keywords: 'vps primary node switch',
        href: 'https://pulse-vps.scheuber.dev',
        external: false,
      },
      {
        id: 'action:light',
        group: 'Actions',
        title: 'Switch to Light Mode',
        keywords: 'theme appearance light bright',
        action: 'theme-light',
      },
      {
        id: 'action:dark',
        group: 'Actions',
        title: 'Switch to Dark Mode',
        keywords: 'theme appearance dark night',
        action: 'theme-dark',
      },
    ];
    return [...items, ...quickActions];
  }, [items]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      // Show top projects, top SEO, and actions when query is empty
      const projects = items.filter((i) => i.group === 'Projects').slice(0, 8);
      const seo = items.filter((i) => i.group === 'SEO').slice(0, 4);
      const actions = allItems.filter((i) => i.group === 'Actions').slice(0, 3);
      return [...projects, ...seo, ...actions];
    }

    const terms = q.split(/\s+/).filter(Boolean);
    return allItems
      .filter((item) => {
        const hay = `${item.title} ${item.subtitle ?? ''} ${item.badge ?? ''} ${item.keywords ?? ''} ${item.group}`.toLowerCase();
        return terms.every((t) => hay.includes(t));
      })
      .slice(0, 20);
  }, [allItems, items, query]);

  const safeIndex = filtered.length > 0 ? Math.min(activeIndex, filtered.length - 1) : 0;

  function executeItem(item: PaletteSearchItem) {
    closeModal();
    if (item.action === 'sync') {
      onTriggerSync?.();
      return;
    }
    if (item.action === 'theme-light') {
      applyThemePreference('light');
      return;
    }
    if (item.action === 'theme-dark') {
      applyThemePreference('dark');
      return;
    }
    if (item.action === 'theme-system') {
      applyThemePreference('system');
      return;
    }
    if (item.href) {
      if (item.external) {
        window.open(item.href, '_blank', 'noopener,noreferrer');
      } else if (/^https?:\/\//i.test(item.href)) {
        window.location.href = item.href;
      } else {
        router.push(item.href);
      }
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0
      );
    } else if (e.key === 'Enter' && filtered[safeIndex]) {
      e.preventDefault();
      executeItem(filtered[safeIndex]);
    }
  }

  function renderIcon(item: PaletteSearchItem) {
    if (item.action === 'sync') return <RefreshCw className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />;
    if (item.action === 'theme-light') return <Sun className="h-3.5 w-3.5 text-accent-amber" aria-hidden="true" />;
    if (item.action === 'theme-dark') return <Moon className="h-3.5 w-3.5 text-accent-violet" aria-hidden="true" />;
    if (item.group === 'SEO') {
      return <SiteIcon host={item.title} label={item.title} size="sm" />;
    }
    if (item.group === 'Projects' && item.href && /^https?:\/\//i.test(item.href)) {
      return <SiteIcon host={item.href} label={item.title} size="sm" />;
    }
    switch (item.group) {
      case 'Projects':
        return <Server className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />;
      case 'Uptime':
        return <Activity className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />;
      default:
        return <ArrowRight className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />;
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openModal}
        aria-label={`Search projects, monitors, and SEO properties (${shortcutLabel})`}
        title={`Quick Search (${shortcutLabel})`}
        className="topbar-icon-btn inline-flex h-9 w-9 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-subtle bg-inset text-xs text-ink-muted transition-colors hover:border-accent-sky/50 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky sm:h-8 sm:w-auto sm:px-2.5"
      >
        <Search className="h-4 w-4 shrink-0 text-accent-sky sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        <span className="hidden md:inline">Search…</span>
        <span
          className="hidden items-center gap-0.5 sm:inline-flex"
          aria-hidden="true"
        >
          <kbd className="pulse-kbd">{isMac ? '⌘' : 'Ctrl'}</kbd>
          <kbd className="pulse-kbd">F</kbd>
        </span>
      </button>

      {/* Native modal <dialog> with closedby="any" + Safari fallback (Modern Web Guidance) */}
      <dialog
        ref={dialogRef}
        {...({ closedby: 'any' } as Record<string, string>)}
        aria-labelledby={titleId}
        className="pulse-dialog m-auto mt-[max(0.75rem,env(safe-area-inset-top,0px))] w-[min(calc(100dvw-1rem),34rem)] overflow-hidden p-0 text-ink sm:mt-[12dvh]"
      >
        <h1 id={titleId} className="sr-status">
          Quick search across projects, monitors, and SEO properties
        </h1>

        <div className="flex items-center gap-2.5 border-b border-subtle px-3.5 py-2.5">
          <Search className="h-4 w-4 shrink-0 text-accent-sky" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            autoFocus
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search projects, domains, servers, SEO, or actions…"
            aria-label="Search query"
            className="w-full appearance-none rounded-none border-0 bg-transparent text-base text-ink shadow-none placeholder:text-ink-muted focus:outline-none sm:text-sm"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setActiveIndex(0);
                inputRef.current?.focus();
              }}
              aria-label="Clear search query"
              className="rounded px-1.5 py-0.5 font-mono text-[10px] text-ink-muted hover:bg-elevated hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky"
            >
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close search"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[var(--radius-control)] text-ink-muted hover:bg-elevated hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky sm:h-6 sm:w-6"
          >
            <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          </button>
        </div>

        <div className="pulse-scroll-thin max-h-[min(55dvh,420px)] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-ink-muted">
              No matches for &ldquo;{query}&rdquo;
            </p>
          ) : (
            <ul className="space-y-0.5">
              {filtered.map((item, idx) => {
                const isSelected = idx === safeIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => executeItem(item)}
                      className={`flex w-full items-center justify-between gap-3 rounded-[var(--radius-control)] px-2.5 py-2 text-left transition-colors ${
                        isSelected
                          ? 'bg-accent-sky/12 text-ink ring-1 ring-accent-sky/35'
                          : 'text-ink-secondary hover:bg-elevated/60'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-subtle bg-inset">
                          {renderIcon(item)}
                        </span>
                        <div className="min-w-0">
                          <span className="block truncate text-xs font-medium text-ink">
                            {item.title}
                          </span>
                          {item.subtitle && (
                            <span className="block truncate font-mono text-[10px] text-ink-muted">
                              {item.subtitle}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.badge && (
                          <span
                            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${toneClass(item.badgeTone)}`}
                          >
                            {item.badge}
                          </span>
                        )}
                        <span className="font-mono text-[10px] text-ink-muted">
                          {item.group}
                        </span>
                        {item.external && (
                          <ExternalLink className="h-3 w-3 text-ink-muted" aria-hidden="true" />
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="hidden items-center justify-between border-t border-subtle/80 bg-elevated/50 px-3.5 py-2 text-[11px] text-ink-muted sm:flex">
          <span className="inline-flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <kbd className="pulse-kbd">↑↓</kbd>
              <span>navigate</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="pulse-kbd">↵</kbd>
              <span>open</span>
            </span>
            <span className="inline-flex items-center gap-1">
              <kbd className="pulse-kbd">Esc</kbd>
              <span>close</span>
            </span>
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="pulse-kbd">{isMac ? '⌘' : 'Ctrl'}</kbd>
            <kbd className="pulse-kbd">F</kbd>
            <span>again for browser find</span>
          </span>
        </div>
      </dialog>
    </>
  );
}
