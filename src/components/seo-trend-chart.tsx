'use client';

import { useMemo, useState } from 'react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { GscDailyMetricRow } from '@/db/schema';
import {
  formatCompactNumber,
  formatFullNumber,
  formatShortDate,
} from '@/lib/format';

interface SeoTrendChartProps {
  data: GscDailyMetricRow[];
}

type MetricSeries = 'clicks' | 'impressions' | 'ctr' | 'position';

interface ChartDatum {
  date: string;
  label: string;
  clicks: number;
  impressions: number;
  ctrPct: number;
  position: number;
}

const SERIES_META: Record<
  MetricSeries,
  { label: string; color: string; pillActive: string }
> = {
  clicks: {
    label: 'Clicks',
    color: 'var(--accent-sky)',
    pillActive: 'border-accent-sky/45 bg-accent-sky/12 text-accent-sky',
  },
  impressions: {
    label: 'Impressions',
    color: '#8b5cf6',
    pillActive: 'border-violet-500/45 bg-violet-500/12 text-accent-violet',
  },
  ctr: {
    label: 'CTR (%)',
    color: '#10b981',
    pillActive: 'border-emerald-500/45 bg-emerald-500/12 text-accent-emerald',
  },
  position: {
    label: 'Avg. Position',
    color: '#f59e0b',
    pillActive: 'border-amber-500/45 bg-amber-500/12 text-accent-amber',
  },
};

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: ChartDatum }>;
}

function CustomChartTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const item = payload[0]?.payload;
  if (!item) return null;

  return (
    <div className="rounded-lg border border-strong bg-surface/95 p-3 text-xs shadow-xl backdrop-blur">
      <p className="mb-2 border-b border-subtle pb-1.5 font-mono text-[11px] font-medium text-ink-secondary">
        {item.date}
      </p>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-1 font-mono tabular-nums">
        <dt className="flex items-center gap-1.5 text-ink-secondary">
          <span className="h-2 w-2 rounded-full bg-accent-sky" />
          Clicks
        </dt>
        <dd className="text-right font-medium text-ink">
          {formatFullNumber(item.clicks)}
        </dd>

        <dt className="flex items-center gap-1.5 text-ink-secondary">
          <span className="h-2 w-2 rounded-full bg-violet-500" />
          Impressions
        </dt>
        <dd className="text-right font-medium text-ink">
          {formatFullNumber(item.impressions)}
        </dd>

        <dt className="flex items-center gap-1.5 text-ink-secondary">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          CTR
        </dt>
        <dd className="text-right font-medium text-ink">
          {item.ctrPct.toFixed(2)}%
        </dd>

        <dt className="flex items-center gap-1.5 text-ink-secondary">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          Position
        </dt>
        <dd className="text-right font-medium text-ink">
          #{item.position.toFixed(1)}
        </dd>
      </dl>
    </div>
  );
}

export function SeoTrendChart({ data }: SeoTrendChartProps) {
  const [activeSeries, setActiveSeries] = useState<Set<MetricSeries>>(
    () => new Set<MetricSeries>(['clicks', 'impressions'])
  );

  const chartData = useMemo<ChartDatum[]>(
    () =>
      data.map((row) => ({
        date: row.date,
        label: formatShortDate(row.date),
        clicks: row.clicks,
        impressions: row.impressions,
        ctrPct: Math.round(row.ctr * 10000) / 100,
        position: row.position,
      })),
    [data]
  );

  function toggleSeries(series: MetricSeries) {
    setActiveSeries((prev) => {
      const next = new Set(prev);
      if (next.has(series)) {
        if (next.size > 1) {
          next.delete(series);
        }
      } else {
        next.add(series);
      }
      return next;
    });
  }

  const showClicks = activeSeries.has('clicks');
  const showImpressions = activeSeries.has('impressions');
  const showCtr = activeSeries.has('ctr');
  const showPosition = activeSeries.has('position');

  const useRightAxisForImpressions = showImpressions && showClicks;
  const showRightAxis = useRightAxisForImpressions || showCtr || showPosition;

  if (chartData.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-subtle text-xs text-ink-muted">
        No daily Search Console metrics recorded for this timeframe.
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div
        role="group"
        aria-label="Toggle chart metrics"
        className="flex flex-wrap items-center gap-1.5"
      >
        {(Object.keys(SERIES_META) as MetricSeries[]).map((key) => {
          const meta = SERIES_META[key];
          const enabled = activeSeries.has(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={enabled}
              onClick={() => toggleSeries(key)}
              className={`inline-flex min-h-8 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky sm:min-h-0 ${
                enabled
                  ? meta.pillActive
                  : 'border-subtle bg-inset text-ink-muted hover:border-strong hover:text-ink-secondary'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: enabled ? meta.color : 'var(--text-muted)',
                }}
                aria-hidden="true"
              />
              {meta.label}
            </button>
          );
        })}
      </div>

      <div className="h-[230px] w-full sm:h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
          >
            <defs>
              <linearGradient id="clicksFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--accent-sky)" stopOpacity={0.28} />
                <stop offset="95%" stopColor="var(--accent-sky)" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="impressionsFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#8b5cf6" stopOpacity={0.2} />
                <stop offset="95%" stopColor="#8b5cf6" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
              vertical={false}
            />

            <XAxis
              dataKey="label"
              stroke="var(--text-muted)"
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: 'var(--border-subtle)' }}
              minTickGap={24}
            />

            <YAxis
              yAxisId="left"
              stroke="var(--text-muted)"
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => formatCompactNumber(v)}
            />

            {showRightAxis && (
              <YAxis
                yAxisId="right"
                orientation="right"
                stroke="var(--text-muted)"
                tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                reversed={showPosition && !useRightAxisForImpressions && !showCtr}
                tickFormatter={(v: number) =>
                  useRightAxisForImpressions
                    ? formatCompactNumber(v)
                    : showCtr && !showPosition
                      ? `${v}%`
                      : String(v)
                }
              />
            )}

            <Tooltip content={<CustomChartTooltip />} />

            {showImpressions && (
              <Area
                yAxisId={useRightAxisForImpressions ? 'right' : 'left'}
                type="monotone"
                dataKey="impressions"
                stroke="#8b5cf6"
                strokeWidth={1.75}
                fill="url(#impressionsFill)"
                isAnimationActive={false}
              />
            )}

            {showClicks && (
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="clicks"
                stroke="var(--accent-sky)"
                strokeWidth={2}
                fill="url(#clicksFill)"
                isAnimationActive={false}
              />
            )}

            {showCtr && (
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="ctrPct"
                stroke="#10b981"
                strokeWidth={1.75}
                dot={false}
                isAnimationActive={false}
              />
            )}

            {showPosition && (
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="position"
                stroke="#f59e0b"
                strokeWidth={1.75}
                strokeDasharray="4 3"
                dot={false}
                isAnimationActive={false}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
