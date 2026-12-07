'use client';

import { useEffect, useId, useState, useSyncExternalStore, type CSSProperties } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  Loader2,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  Send,
  Settings,
  Sun,
  XCircle,
} from 'lucide-react';
import type { AlertChannelConfig } from '@/lib/clients/ntfy';
import type { SeoPeriodDays } from '@/lib/queries';
import {
  ACCENT_STORAGE_KEY,
  applyAccentPreference,
  applyBgTintPreference,
  applyDensityPreference,
  applyRadiusPreference,
  applySurfacePreference,
  applyThemePreference,
  BG_TINT_STORAGE_KEY,
  COLOR_SCHEME_STORAGE_KEY,
  DEFAULT_BG_TINT,
  DENSITY_STORAGE_KEY,
  PREFS_CHANGE_EVENT,
  RADIUS_STORAGE_KEY,
  readStoredAccent,
  readStoredBgTint,
  readStoredDensity,
  readStoredRadius,
  readStoredSeoPeriod,
  readStoredSurface,
  readStoredTheme,
  resetDesignPreferences,
  saveSeoPeriod,
  SURFACE_STORAGE_KEY,
  syncDesignPrefsToDom,
  type AccentPreference,
  type DensityPreference,
  type RadiusPreference,
  type SurfacePreference,
  type ThemePreference,
} from '@/lib/preferences';
import { useAnchoredPopover } from '@/lib/use-anchored-popover';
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

const ACCENT_OPTIONS: ReadonlyArray<{
  id: AccentPreference;
  label: string;
  swatch: string;
}> = [
  { id: 'sky', label: 'Sky', swatch: '#0ea5e9' },
  { id: 'emerald', label: 'Emerald', swatch: '#10b981' },
  { id: 'violet', label: 'Violet', swatch: '#8b5cf6' },
  { id: 'amber', label: 'Amber', swatch: '#f59e0b' },
  { id: 'rose', label: 'Rose', swatch: '#f43f5e' },
  { id: 'slate', label: 'Mono', swatch: '#52525b' },
];

const SURFACE_OPTIONS: ReadonlyArray<{
  id: SurfacePreference;
  label: string;
}> = [
  { id: 'clean', label: 'Clean' },
  { id: 'glass', label: 'Glass' },
  { id: 'sharp', label: 'Contrast' },
];

const DENSITY_OPTIONS: ReadonlyArray<{
  id: DensityPreference;
  label: string;
}> = [
  { id: 'comfortable', label: 'Normal' },
  { id: 'compact', label: 'Compact' },
];

const RADIUS_OPTIONS: ReadonlyArray<{
  id: RadiusPreference;
  label: string;
}> = [
  { id: 'sharp', label: 'Sharp' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'soft', label: 'Soft' },
];

export function SettingsMenu({ alertChannels }: SettingsMenuProps) {
  const tintSliderId = useId();
  const {
    panelId,
    open,
    triggerRef,
    panelRef,
    triggerStyle,
    panelStyle,
    alignClass,
  } = useAnchoredPopover({ align: 'end' });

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
  const accent = useSyncExternalStore<AccentPreference>(
    subscribePrefs,
    readStoredAccent,
    () => 'sky'
  );
  const bgTint = useSyncExternalStore<number>(
    subscribePrefs,
    readStoredBgTint,
    () => DEFAULT_BG_TINT
  );
  const surface = useSyncExternalStore<SurfacePreference>(
    subscribePrefs,
    readStoredSurface,
    () => 'clean'
  );
  const density = useSyncExternalStore<DensityPreference>(
    subscribePrefs,
    readStoredDensity,
    () => 'comfortable'
  );
  const radius = useSyncExternalStore<RadiusPreference>(
    subscribePrefs,
    readStoredRadius,
    () => 'rounded'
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

  // Keep DOM theme & design attributes synchronized if another tab updates localStorage
  useEffect(() => {
    const designKeys = new Set<string | null>([
      null,
      COLOR_SCHEME_STORAGE_KEY,
      ACCENT_STORAGE_KEY,
      BG_TINT_STORAGE_KEY,
      SURFACE_STORAGE_KEY,
      DENSITY_STORAGE_KEY,
      RADIUS_STORAGE_KEY,
    ]);
    const onStorage = (event: StorageEvent) => {
      if (designKeys.has(event.key)) {
        syncDesignPrefsToDom();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const hasCustomDesign =
    theme !== 'system' ||
    accent !== 'sky' ||
    bgTint !== DEFAULT_BG_TINT ||
    surface !== 'clean' ||
    density !== 'comfortable' ||
    radius !== 'rounded';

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
    <div className="relative">
      <button
        ref={triggerRef}
        type="button"
        popoverTarget={panelId}
        aria-expanded={open}
        aria-controls={panelId}
        aria-label="Dashboard settings"
        title="Settings (design, theme, timeframe, alerts)"
        style={triggerStyle}
        className={`topbar-icon-btn inline-flex h-9 w-9 items-center justify-center rounded-[var(--radius-control)] border transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky sm:h-8 sm:w-8 ${
          open
            ? 'border-accent-sky/60 bg-accent-sky/12 text-accent-sky'
            : 'border-subtle bg-inset text-ink-secondary hover:border-accent-sky/50 hover:text-ink'
        }`}
      >
        <Settings
          className={`h-4 w-4 transition-transform duration-200 sm:h-3.5 sm:w-3.5 ${
            open ? 'rotate-45 text-accent-sky' : ''
          }`}
          aria-hidden="true"
        />
      </button>

      <div
        ref={panelRef}
        id={panelId}
        popover="auto"
        aria-label="Dashboard settings"
        style={panelStyle}
        className={`pulse-popover ${alignClass} w-[min(calc(100dvw-1rem),21rem)] p-4`}
      >
        <div className="space-y-4">
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              <Palette className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
              Design &amp; Theme
            </span>
            {hasCustomDesign && (
              <button
                type="button"
                onClick={resetDesignPreferences}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] text-ink-muted transition-colors hover:bg-inset hover:text-accent-sky focus-visible:outline-2 focus-visible:outline-accent-sky"
              >
                <RotateCcw className="h-2.5 w-2.5" aria-hidden="true" />
                <span>Reset</span>
              </button>
            )}
          </div>

          {/* Theme: Tri-state (System / Light / Dark) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-ink-secondary">
                Color Mode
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
                        ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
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

          {/* Accent Color Swatches */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-ink-secondary">
                Accent
              </span>
              <span className="font-mono text-[10px] capitalize text-ink-muted">
                {ACCENT_OPTIONS.find((a) => a.id === accent)?.label ?? accent}
              </span>
            </div>
            <div
              role="group"
              aria-label="Accent color"
              className="grid grid-cols-6 gap-1.5"
            >
              {ACCENT_OPTIONS.map((opt) => {
                const active = accent === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    title={opt.label}
                    aria-label={`${opt.label} accent`}
                    aria-pressed={active}
                    onClick={() => applyAccentPreference(opt.id)}
                    className={`group flex flex-col items-center justify-center gap-1 rounded-lg border py-1.5 transition-all focus-visible:outline-2 focus-visible:outline-accent-sky ${
                      active
                        ? 'border-accent-sky bg-accent-sky/12 shadow-xs'
                        : 'border-subtle bg-inset hover:border-strong'
                    }`}
                  >
                    <span
                      className="swatch-dot flex h-4 w-4 items-center justify-center rounded-full text-white shadow-inner"
                      style={{ backgroundColor: opt.swatch }}
                    >
                      {active && (
                        <Check
                          className="h-2.5 w-2.5 stroke-[3]"
                          aria-hidden="true"
                        />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Background Tint Strength Slider */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={tintSliderId}
                className="text-[11px] font-medium text-ink-secondary"
              >
                Background Tint
              </label>
              <span className="font-mono text-[10px] tabular-nums text-ink-muted">
                {surface === 'sharp'
                  ? 'Off in Contrast'
                  : bgTint === 0
                    ? '0% · Neutral'
                    : `${bgTint}%`}
              </span>
            </div>
            <input
              id={tintSliderId}
              type="range"
              min={0}
              max={100}
              step={5}
              value={bgTint}
              disabled={surface === 'sharp'}
              aria-valuetext={
                bgTint === 0 ? '0 percent, neutral' : `${bgTint} percent`
              }
              onChange={(e) => applyBgTintPreference(Number(e.target.value))}
              style={{ '--control-value': bgTint } as CSSProperties}
              className="pulse-range disabled:cursor-not-allowed disabled:opacity-40"
            />
            <div className="flex justify-between font-mono text-[9px] text-ink-muted/80">
              <span>Neutral</span>
              <span>Subtle</span>
              <span>Vivid</span>
            </div>
          </div>

          {/* Surface Style (Clean / Glass / Contrast) */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-ink-secondary">
              Surface Style
            </span>
            <div
              role="group"
              aria-label="Surface style"
              className="grid grid-cols-3 gap-1 rounded-lg border border-subtle bg-inset p-0.5"
            >
              {SURFACE_OPTIONS.map((opt) => {
                const active = surface === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applySurfacePreference(opt.id)}
                    className={`rounded-md py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                      active
                        ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Density & Corners side-by-side */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-ink-secondary">
                Density
              </span>
              <div
                role="group"
                aria-label="Interface density"
                className="grid grid-cols-2 gap-0.5 rounded-lg border border-subtle bg-inset p-0.5"
              >
                {DENSITY_OPTIONS.map((opt) => {
                  const active = density === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => applyDensityPreference(opt.id)}
                      className={`rounded-md py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                        active
                          ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="block text-[11px] font-medium text-ink-secondary">
                Corners
              </span>
              <div
                role="group"
                aria-label="Corner radius"
                className="grid grid-cols-3 gap-0.5 rounded-lg border border-subtle bg-inset p-0.5"
              >
                {RADIUS_OPTIONS.map((opt) => {
                  const active = radius === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => applyRadiusPreference(opt.id)}
                      className={`rounded-md py-1 text-[11px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                        active
                          ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Default SEO Overview Timeframe */}
          <div className="space-y-1.5 border-t border-subtle pt-3">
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
                        ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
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
                <Bell className="h-3 w-3 text-accent-sky" aria-hidden="true" />
                Incident Alerts
              </span>
              <span
                className="font-mono text-[10px] text-ink-muted"
                title="5m health checks · container alerts require 2–3 consecutive failures with 30–60m anti-flap cooldown"
              >
                5m · anti-flap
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
    </div>
  );
}
