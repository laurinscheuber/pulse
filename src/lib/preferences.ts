'use client';

import type { SeoPeriodDays } from '@/lib/queries';

export type ThemePreference = 'system' | 'light' | 'dark';
export type AccentPreference =
  | 'sky'
  | 'emerald'
  | 'violet'
  | 'amber'
  | 'rose'
  | 'slate';
export type SurfacePreference = 'clean' | 'glass' | 'sharp';
export type DensityPreference = 'comfortable' | 'compact';
export type RadiusPreference = 'rounded' | 'sharp' | 'soft';

export const COLOR_SCHEME_STORAGE_KEY = 'color-scheme';
export const ACCENT_STORAGE_KEY = 'pulse:accent';
export const SURFACE_STORAGE_KEY = 'pulse:surface';
export const DENSITY_STORAGE_KEY = 'pulse:density';
export const RADIUS_STORAGE_KEY = 'pulse:radius';
export const BG_TINT_STORAGE_KEY = 'pulse:bg-tint';
export const DEFAULT_BG_TINT = 30;
export const SEO_PERIOD_STORAGE_KEY = 'pulse:seo-period';
export const CRITICAL_OVERRIDES_STORAGE_KEY = 'pulse:critical-overrides';
export const PREFS_CHANGE_EVENT = 'pulse:prefs-changed';

const VALID_ACCENTS: ReadonlySet<string> = new Set([
  'sky',
  'emerald',
  'violet',
  'amber',
  'rose',
  'slate',
]);
const VALID_SURFACES: ReadonlySet<string> = new Set([
  'clean',
  'glass',
  'sharp',
]);
const VALID_DENSITIES: ReadonlySet<string> = new Set([
  'comfortable',
  'compact',
]);
const VALID_RADII: ReadonlySet<string> = new Set(['rounded', 'sharp', 'soft']);

const ACCENT_FAVICON_COLORS: Record<AccentPreference, [string, string]> = {
  sky: ['#0ea5e9', '#14b8a6'],
  emerald: ['#10b981', '#0ea5e9'],
  violet: ['#8b5cf6', '#d946ef'],
  amber: ['#f59e0b', '#f97316'],
  rose: ['#f43f5e', '#ec4899'],
  slate: ['#52525b', '#a1a1aa'],
};

function syncFaviconToAccent(accent: AccentPreference): void {
  if (typeof document === 'undefined') return;
  const [c1, c2] = ACCENT_FAVICON_COLORS[accent] ?? ACCENT_FAVICON_COLORS.sky;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none"><defs><linearGradient id="g" x1="36" y1="256" x2="476" y2="256" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><path d="M44 266 H134 L184 116 L248 396 L314 168 L358 266 H468" stroke="url(#g)" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  let link = document.querySelector<HTMLLinkElement>('link[data-pulse-favicon]');
  if (!link) {
    link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    link.setAttribute('data-pulse-favicon', '1');
    document.head.appendChild(link);
  }
  link.href = href;
}

export function readStoredTheme(): ThemePreference {
  if (typeof window === 'undefined') return 'system';
  try {
    const val = localStorage.getItem(COLOR_SCHEME_STORAGE_KEY);
    if (val === 'light' || val === 'dark') return val;
  } catch {
    // Storage access blocked
  }
  return 'system';
}

export function applyThemePreference(pref: ThemePreference): void {
  if (typeof document === 'undefined') return;
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  if (meta) {
    meta.content = pref === 'system' ? 'light dark' : pref;
  }
  try {
    if (pref === 'system') {
      localStorage.removeItem(COLOR_SCHEME_STORAGE_KEY);
    } else {
      localStorage.setItem(COLOR_SCHEME_STORAGE_KEY, pref);
    }
  } catch {
    // Theme still applied even if persistence is blocked
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

export function readStoredAccent(): AccentPreference {
  if (typeof window === 'undefined') return 'sky';
  try {
    const val = localStorage.getItem(ACCENT_STORAGE_KEY);
    if (val && VALID_ACCENTS.has(val)) return val as AccentPreference;
  } catch {
    // Ignore
  }
  return 'sky';
}

export function applyAccentPreference(pref: AccentPreference): void {
  if (typeof document === 'undefined') return;
  if (pref === 'sky') {
    document.documentElement.removeAttribute('data-accent');
  } else {
    document.documentElement.setAttribute('data-accent', pref);
  }
  syncFaviconToAccent(pref);
  try {
    if (pref === 'sky') {
      localStorage.removeItem(ACCENT_STORAGE_KEY);
    } else {
      localStorage.setItem(ACCENT_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

export function readStoredSurface(): SurfacePreference {
  if (typeof window === 'undefined') return 'clean';
  try {
    const val = localStorage.getItem(SURFACE_STORAGE_KEY);
    if (val && VALID_SURFACES.has(val)) return val as SurfacePreference;
  } catch {
    // Ignore
  }
  return 'clean';
}

export function applySurfacePreference(pref: SurfacePreference): void {
  if (typeof document === 'undefined') return;
  if (pref === 'clean') {
    document.documentElement.removeAttribute('data-surface');
  } else {
    document.documentElement.setAttribute('data-surface', pref);
  }
  try {
    if (pref === 'clean') {
      localStorage.removeItem(SURFACE_STORAGE_KEY);
    } else {
      localStorage.setItem(SURFACE_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

export function readStoredDensity(): DensityPreference {
  if (typeof window === 'undefined') return 'comfortable';
  try {
    const val = localStorage.getItem(DENSITY_STORAGE_KEY);
    if (val && VALID_DENSITIES.has(val)) return val as DensityPreference;
  } catch {
    // Ignore
  }
  return 'comfortable';
}

export function applyDensityPreference(pref: DensityPreference): void {
  if (typeof document === 'undefined') return;
  if (pref === 'comfortable') {
    document.documentElement.removeAttribute('data-density');
  } else {
    document.documentElement.setAttribute('data-density', pref);
  }
  try {
    if (pref === 'comfortable') {
      localStorage.removeItem(DENSITY_STORAGE_KEY);
    } else {
      localStorage.setItem(DENSITY_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

export function readStoredRadius(): RadiusPreference {
  if (typeof window === 'undefined') return 'rounded';
  try {
    const val = localStorage.getItem(RADIUS_STORAGE_KEY);
    if (val && VALID_RADII.has(val)) return val as RadiusPreference;
  } catch {
    // Ignore
  }
  return 'rounded';
}

export function applyRadiusPreference(pref: RadiusPreference): void {
  if (typeof document === 'undefined') return;
  if (pref === 'rounded') {
    document.documentElement.removeAttribute('data-radius');
  } else {
    document.documentElement.setAttribute('data-radius', pref);
  }
  try {
    if (pref === 'rounded') {
      localStorage.removeItem(RADIUS_STORAGE_KEY);
    } else {
      localStorage.setItem(RADIUS_STORAGE_KEY, pref);
    }
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

export function readStoredBgTint(): number {
  if (typeof window === 'undefined') return DEFAULT_BG_TINT;
  try {
    const raw = localStorage.getItem(BG_TINT_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        return Math.min(100, Math.max(0, Math.round(parsed)));
      }
    }
  } catch {
    // Ignore
  }
  return DEFAULT_BG_TINT;
}

export function applyBgTintPreference(value: number): void {
  if (typeof document === 'undefined') return;
  const clamped = Math.min(100, Math.max(0, Math.round(value)));
  if (clamped === DEFAULT_BG_TINT) {
    document.documentElement.style.removeProperty('--bg-tint');
  } else {
    document.documentElement.style.setProperty('--bg-tint', String(clamped));
  }
  try {
    if (clamped === DEFAULT_BG_TINT) {
      localStorage.removeItem(BG_TINT_STORAGE_KEY);
    } else {
      localStorage.setItem(BG_TINT_STORAGE_KEY, String(clamped));
    }
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

export function syncDesignPrefsToDom(): void {
  if (typeof document === 'undefined') return;
  const theme = readStoredTheme();
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]'
  );
  if (meta) {
    meta.content = theme === 'system' ? 'light dark' : theme;
  }

  const root = document.documentElement;
  const accent = readStoredAccent();
  if (accent === 'sky') root.removeAttribute('data-accent');
  else root.setAttribute('data-accent', accent);
  syncFaviconToAccent(accent);

  const surface = readStoredSurface();
  if (surface === 'clean') root.removeAttribute('data-surface');
  else root.setAttribute('data-surface', surface);

  const density = readStoredDensity();
  if (density === 'comfortable') root.removeAttribute('data-density');
  else root.setAttribute('data-density', density);

  const radius = readStoredRadius();
  if (radius === 'rounded') root.removeAttribute('data-radius');
  else root.setAttribute('data-radius', radius);

  const bgTint = readStoredBgTint();
  if (bgTint === DEFAULT_BG_TINT) root.style.removeProperty('--bg-tint');
  else root.style.setProperty('--bg-tint', String(bgTint));
}

export function resetDesignPreferences(): void {
  applyThemePreference('system');
  applyAccentPreference('sky');
  applyBgTintPreference(DEFAULT_BG_TINT);
  applySurfacePreference('clean');
  applyDensityPreference('comfortable');
  applyRadiusPreference('rounded');
}

export function readStoredSeoPeriod(): SeoPeriodDays {
  if (typeof window === 'undefined') return 28;
  try {
    const raw = localStorage.getItem(SEO_PERIOD_STORAGE_KEY);
    if (raw === '7') return 7;
    if (raw === '90') return 90;
  } catch {
    // Ignore
  }
  return 28;
}

export function saveSeoPeriod(period: SeoPeriodDays): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SEO_PERIOD_STORAGE_KEY, String(period));
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}

let cachedOverridesRaw: string | null = null;
let cachedOverridesObj: Record<string, boolean> = {};

export function readCriticalOverrides(): Record<string, boolean> {
  if (typeof window === 'undefined') return cachedOverridesObj;
  try {
    const raw = localStorage.getItem(CRITICAL_OVERRIDES_STORAGE_KEY);
    if (raw === cachedOverridesRaw) return cachedOverridesObj;
    cachedOverridesRaw = raw;
    cachedOverridesObj = raw
      ? (JSON.parse(raw) as Record<string, boolean>)
      : {};
    return cachedOverridesObj;
  } catch {
    return cachedOverridesObj;
  }
}

export function toggleCriticalProject(
  projectKey: string,
  nextValue: boolean
): void {
  if (typeof window === 'undefined') return;
  try {
    const current = { ...readCriticalOverrides(), [projectKey]: nextValue };
    const serialized = JSON.stringify(current);
    localStorage.setItem(CRITICAL_OVERRIDES_STORAGE_KEY, serialized);
    cachedOverridesRaw = serialized;
    cachedOverridesObj = current;
  } catch {
    // Ignore
  }
  window.dispatchEvent(new Event(PREFS_CHANGE_EVENT));
}
