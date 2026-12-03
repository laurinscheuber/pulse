'use client';

import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import {
  Bell,
  CheckCircle2,
  Loader2,
  Monitor,
  Moon,
  Send,
  Settings,
  Sun,
  XCircle,
} from 'lucide-react';
import type { AlertChannelConfig } from '@/lib/clients/ntfy';
import type { SeoPeriodDays } from '@/lib/queries';
import {
  applyThemePreference,
  COLOR_SCHEME_STORAGE_KEY,
  PREFS_CHANGE_EVENT,
  readStoredSeoPeriod,
  readStoredTheme,
  saveSeoPeriod,
  type ThemePreference,
} from '@/lib/preferences';
import { InstallAppButton } from '@/components/install-app-button';

interface SettingsMenuProps {
  alertChannels?: AlertChannelConfig;
}

function subscribePrefs(callback: () => void) {
  window.addEventListener(PREFS_CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(PREFS_CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function subscribeSystemScheme(callback: () => void) {
  const mql = window.matchMedia('(prefers-color-scheme: dark)');
  mql.addEventListener('change', callback);
  return () => mql.removeEventListener('change', callback);
}

function getSystemDarkSnapshot(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

const PERIOD_OPTIONS: SeoPeriodDays[] = [7, 28, 90];

export function SettingsMenu({ alertChannels }: SettingsMenuProps) {
  const panelId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const theme = useSyncExternalStore<ThemePreference>(
    subscribePrefs,
    readStoredTheme,
    () => 'system'
  );
  const seoPeriod = useSyncExternalStore<SeoPeriodDays>(
    subscribePrefs,
    readStoredSeoPeriod,
    () => 28
  );
  const systemIsDark = useSyncExternalStore<boolean>(
    subscribeSystemScheme,
    getSystemDarkSnapshot,
    () => true
  );

  // Keep <meta name="color-scheme"> synchronized if another tab updates localStorage
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === COLOR_SCHEME_STORAGE_KEY || event.key === null) {
        const next = readStoredTheme();
        const meta = document.querySelector<HTMLMetaElement>(
          'meta[name="color-scheme"]'
        );
        if (meta) {
          meta.content = next === 'system' ? 'light dark' : next;
        }
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Dismiss on outside pointer click or Escape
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

  const hasAlerts = Boolean(
    alertChannels?.email || alertChannels?.ntfy || alertChannels?.discord
  );

  async function handleTestAlert() {
    if (testingAlert || !hasAlerts) return;
    setTestingAlert(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/alerts/test', { method: 'POST' });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
      };
      if (res.ok && data.ok) {
        setTestResult({ ok: true, message: 'Test alert sent.' });
      } else {
        setTestResult({
          ok: false,
          message: data.error ?? 'Failed to deliver test alert.',
        });
      }
    } catch {
      setTestResult({ ok: false, message: 'Network error sending test alert.' });
    } finally {
      setTestingAlert(false);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-haspopup="dialog"
        aria-label="Dashboard settings"
        title="Settings (theme, timeframe, alerts)"
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex items-center justify-center rounded-md border p-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
          open
            ? 'border-accent-sky/60 bg-elevated text-ink'
            : 'border-subtle bg-inset text-ink-secondary hover:border-strong hover:text-ink'
        }`}
      >
        <Settings className="h-3.5 w-3.5" aria-hidden="true" />
      </button>

      {open && (
        <div
          id={panelId}
          role="dialog"
          aria-label="Dashboard settings"
          className="absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-subtle bg-surface p-3.5 shadow-xl shadow-black/25"
        >
          <div className="space-y-4">
            {/* Theme: Tri-state (System / Light / Dark) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  Appearance
                </span>
                <span className="font-mono text-[10px] text-ink-muted">
                  {theme === 'system'
                    ? `System (${systemIsDark ? 'dark' : 'light'})`
                    : theme}
                </span>
              </div>
              <div
                role="group"
                aria-label="Color scheme"
                className="grid grid-cols-3 gap-1 rounded-lg border border-subtle bg-inset p-0.5"
              >
                {(
                  [
                    {
                      id: 'system',
                      label: 'System',
                      icon: Monitor,
                      title: `Follow system (${systemIsDark ? 'currently dark' : 'currently light'})`,
                    },
                    { id: 'light', label: 'Light', icon: Sun, title: 'Light mode' },
                    { id: 'dark', label: 'Dark', icon: Moon, title: 'Dark mode' },
                  ] as const
                ).map((opt) => {
                  const Icon = opt.icon;
                  const active = theme === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={opt.title}
                      aria-pressed={active}
                      onClick={() => applyThemePreference(opt.id)}
                      className={`inline-flex items-center justify-center gap-1 rounded-md px-2 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                        active
                          ? 'bg-surface text-ink shadow-xs ring-1 ring-subtle'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Default SEO Overview Timeframe */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Default SEO Timeframe
              </span>
              <div
                role="group"
                aria-label="Default SEO timeframe"
                className="grid grid-cols-3 gap-1 rounded-lg border border-subtle bg-inset p-0.5"
              >
                {PERIOD_OPTIONS.map((days) => {
                  const active = seoPeriod === days;
                  return (
                    <button
                      key={days}
                      type="button"
                      aria-pressed={active}
                      onClick={() => saveSeoPeriod(days)}
                      className={`rounded-md py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                        active
                          ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-subtle'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {days}d
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Incident Alert Channels */}
            <div className="space-y-2 border-t border-subtle pt-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  <Bell className="h-3 w-3" aria-hidden="true" />
                  Incident Alerts
                </span>
                <span className="font-mono text-[10px] text-ink-muted">
                  15m check
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 font-mono text-[10px]">
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                    alertChannels?.email
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                      : 'border-subtle bg-inset text-ink-muted'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      alertChannels?.email ? 'bg-emerald-500' : 'bg-zinc-400'
                    }`}
                  />
                  Email {alertChannels?.email ? 'on' : 'off'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                    alertChannels?.ntfy
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                      : 'border-subtle bg-inset text-ink-muted'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      alertChannels?.ntfy ? 'bg-emerald-500' : 'bg-zinc-400'
                    }`}
                  />
                  ntfy {alertChannels?.ntfy ? 'on' : 'off'}
                </span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${
                    alertChannels?.discord
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-accent-emerald'
                      : 'border-subtle bg-inset text-ink-muted'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      alertChannels?.discord ? 'bg-emerald-500' : 'bg-zinc-400'
                    }`}
                  />
                  Discord {alertChannels?.discord ? 'on' : 'off'}
                </span>
              </div>

              {hasAlerts ? (
                <button
                  type="button"
                  onClick={handleTestAlert}
                  disabled={testingAlert}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-subtle bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent-sky/60 disabled:opacity-50"
                >
                  {testingAlert ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="h-3 w-3 text-accent-sky" aria-hidden="true" />
                  )}
                  <span>Send Test Alert</span>
                </button>
              ) : (
                <p className="text-[11px] leading-snug text-ink-muted">
                  Set <code className="font-mono text-ink-secondary">SMTP_HOST</code> +{' '}
                  <code className="font-mono text-ink-secondary">ALERT_EMAIL_TO</code>,{' '}
                  <code className="font-mono text-ink-secondary">NTFY_URL</code>, or{' '}
                  <code className="font-mono text-ink-secondary">DISCORD_WEBHOOK_URL</code> in
                  Coolify to receive alerts on Up/Down changes.
                </p>
              )}

              {testResult && (
                <p
                  role="status"
                  className={`flex items-center gap-1.5 text-[11px] ${
                    testResult.ok ? 'text-accent-emerald' : 'text-accent-rose'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{testResult.message}</span>
                </p>
              )}
            </div>

            {/* PWA Install moved from TopBar into Settings to keep header clean */}
            <InstallAppButton variant="menu" />
          </div>
        </div>
      )}
    </div>
  );
}
