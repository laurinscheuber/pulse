'use client';

import { useState } from 'react';
import { Database } from 'lucide-react';
import { PulseLogo } from '@/components/pulse-logo';

interface SiteIconProps {
  host?: string | null;
  label: string;
  kind?: 'site' | 'service';
  size?: 'sm' | 'md';
}

const PALETTE = [
  'bg-accent-sky/15 text-accent-sky border-accent-sky/25',
  'bg-emerald-500/15 text-accent-emerald border-emerald-500/25',
  'bg-violet-500/15 text-accent-violet border-violet-500/25',
  'bg-amber-500/15 text-accent-amber border-amber-500/25',
  'bg-rose-500/15 text-accent-rose border-rose-500/25',
] as const;

function colorForSeed(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTE[hash % PALETTE.length];
}

function cleanHost(raw?: string | null): string | null {
  if (!raw) return null;
  try {
    const normalized = raw.startsWith('sc-domain:')
      ? `https://${raw.slice('sc-domain:'.length)}`
      : /^https?:\/\//i.test(raw)
        ? raw
        : `https://${raw}`;
    return new URL(normalized).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

export function SiteIcon({
  host,
  label,
  kind = 'site',
  size = 'sm',
}: SiteIconProps) {
  const [failed, setFailed] = useState(false);
  const hostname = cleanHost(host);
  const dim = size === 'md' ? 'h-5 w-5 text-[10px]' : 'h-4 w-4 text-[9px]';

  // Use Pulse's own brand logo for Pulse itself
  if (
    hostname === 'pulse.scheuber.dev' ||
    hostname === 'pulse-vps.scheuber.dev' ||
    hostname === 'pulse-mac.scheuber.dev' ||
    /^pulse(?:-dashboard)?$/i.test(label)
  ) {
    return (
      <PulseLogo
        className={size === 'md' ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0'}
      />
    );
  }

  // Services / Databases without a web frontend get a clean DB glyph
  if (kind === 'service' && !hostname) {
    return (
      <span
        aria-hidden="true"
        className={`inline-flex shrink-0 items-center justify-center rounded border border-subtle bg-elevated text-ink-muted ${dim}`}
      >
        <Database className="h-2.5 w-2.5" />
      </span>
    );
  }

  const initial = (hostname ?? label).replace(/^[^a-z0-9]+/i, '').charAt(0).toUpperCase() || '?';
  const tone = colorForSeed(hostname ?? label);

  if (!hostname || failed) {
    return (
      <span
        aria-hidden="true"
        data-initial={initial}
        className={`site-monogram inline-flex shrink-0 items-center justify-center rounded border font-mono font-semibold leading-none select-none ${dim} ${tone}`}
      />
    );
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={`/api/favicon?host=${encodeURIComponent(hostname)}`}
      alt=""
      aria-hidden="true"
      width={size === 'md' ? 20 : 16}
      height={size === 'md' ? 20 : 16}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={`${dim} shrink-0 rounded object-contain`}
    />
  );
}
