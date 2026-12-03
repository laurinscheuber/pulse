'use client';

import type { SeoPeriodDays } from '@/lib/queries';

export type ThemePreference = 'system' | 'light' | 'dark';

export const COLOR_SCHEME_STORAGE_KEY = 'color-scheme';
export const SEO_PERIOD_STORAGE_KEY = 'pulse:seo-period';
export const CRITICAL_OVERRIDES_STORAGE_KEY = 'pulse:critical-overrides';
export const PREFS_CHANGE_EVENT = 'pulse:prefs-changed';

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
    cachedOverridesObj = raw ? (JSON.parse(raw) as Record<string, boolean>) : {};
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
