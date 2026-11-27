import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';

interface TrendBadgeProps {
  delta: number | null;
  suffix?: string;
  /** For Avg Position, a negative delta (e.g. -1.2) means moving closer to #1 (good). */
  invertPolarity?: boolean;
  compact?: boolean;
}

export function TrendBadge({
  delta,
  suffix = '%',
  invertPolarity = false,
  compact = false,
}: TrendBadgeProps) {
  if (delta === null || !Number.isFinite(delta)) {
    return (
      <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-zinc-500 tabular-nums">
        <Minus className="h-3 w-3" aria-hidden="true" />
        <span>—</span>
      </span>
    );
  }

  const isNeutral = Math.abs(delta) < 0.05;
  const isPositive = invertPolarity ? delta < 0 : delta > 0;
  const sign = delta > 0 ? '+' : '';
  const formatted = `${sign}${delta.toFixed(1)}${suffix}`;

  if (isNeutral) {
    return (
      <span className="inline-flex items-center gap-0.5 font-mono text-[11px] text-zinc-400 tabular-nums">
        <Minus className="h-3 w-3" aria-hidden="true" />
        <span>0.0{suffix}</span>
      </span>
    );
  }

  const colorClass = isPositive ? 'text-emerald-400' : 'text-rose-400';
  const bgClass = compact
    ? ''
    : isPositive
      ? 'rounded bg-emerald-500/10 px-1.5 py-0.5'
      : 'rounded bg-rose-500/10 px-1.5 py-0.5';

  return (
    <span
      className={`inline-flex items-center gap-0.5 font-mono text-[11px] font-medium tabular-nums ${colorClass} ${bgClass}`}
    >
      {delta > 0 ? (
        <ArrowUpRight className="h-3 w-3 shrink-0" aria-hidden="true" />
      ) : (
        <ArrowDownRight className="h-3 w-3 shrink-0" aria-hidden="true" />
      )}
      <span>{formatted}</span>
    </span>
  );
}
