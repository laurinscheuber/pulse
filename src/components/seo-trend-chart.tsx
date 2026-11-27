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
    color: '#38bdf8',
    pillActive: 'border-sky-500/50 bg-sky-500/15 text-sky-300',
  },
  impressions: {
    label: 'Impressions',
    color: '#a78bfa',
    pillActive: 'border-violet-500/50 bg-violet-500/15 text-violet-300',
  },
  ctr: {
    label: 'CTR (%)',
    color: '#34d399',
    pillActive: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300',
  },
  position: {
    label: 'Avg. Position',
    color: '#fbbf24',
    pillActive: 'border-amber-500/50 bg-amber-500/15 text-amber-300',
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
    <div className="rounded-lg border border-zinc-700/90 bg-zinc-950/95 p-3 text-xs shadow-xl backdrop-blur">
      <p className="mb-2 border-b border-zinc-800 pb-1.5 font-mono text-[11px] font-medium text-zinc-300">
        {item.date}
      </p>
      <dl className="grid grid-cols-2 gap-x-5 gap-y-1 font-mono tabular-nums">
        <dt className="flex items-center gap-1.5 text-zinc-400">
          <span className="h-2 w-2 rounded-full bg-sky-400" />
          Clicks
        </dt>
        <dd className="text-right font-medium text-zinc-100">
          {formatFullNumber(item.clicks)}
        </dd>

        <dt className="flex items-center gap-1.5 text-zinc-400">
          <span className="h-2 w-2 rounded-full bg-violet-400" />
          Impressions
        </dt>
        <dd className="text-right font-medium text-zinc-100">
          {formatFullNumber(item.impressions)}
        </dd>

        <dt className="flex items-center gap-1.5 text-zinc-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          CTR
        </dt>
        <dd className="text-right font-medium text-zinc-100">
          {item.ctrPct.toFixed(2)}%
        </dd>

        <dt className="flex items-center gap-1.5 text-zinc-400">
          <span className="h-2 w-2 rounded-full bg-amber-400" />
          Position
        </dt>
        <dd className="text-right font-medium text-zinc-100">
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

  // Decide which axis handles secondary scale cleanly
  const useRightAxisForImpressions = showImpressions && showClicks;
  const showRightAxis = useRightAxisForImpressions || showCtr || showPosition;

  if (chartData.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center rounded-lg border border-dashed border-zinc-800 text-xs text-zinc-500">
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
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-sky-500 ${
                enabled
                  ? meta.pillActive
                  : 'border-zinc-800 bg-zinc-950 text-zinc-500 hover:border-zinc-700 hover:text-zinc-300'
              }`}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{
                  backgroundColor: enabled ? meta.color : '#52525b',
                }}
                aria-hidden="true"
              />
              {meta.label}
            </button>
          );
        })}
      </div>

      <div className="h-[300px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={chartData}
            margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
          >
            <defs>
              <linearGradient id="clicksFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.32} />
                <stop offset="95%" stopColor="#38bdf8" stopOpacity={0.0} />
              </linearGradient>
              <linearGradient id="impressionsFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#a78bfa" stopOpacity={0.22} />
                <stop offset="95%" stopColor="#a78bfa" stopOpacity={0.0} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="#27272a"
              strokeDasharray="3 3"
              vertical={false}
            />

            <XAxis
              dataKey="label"
              stroke="#71717a"
              tick={{ fill: '#71717a', fontSize: 11 }}
              tickLine={false}
              axisLine={{ stroke: '#27272a' }}
              minTickGap={24}
            />

            <YAxis
              yAxisId="left"
              stroke="#71717a"
              tick={{ fill: '#71717a', fontSize: 11 }}
              tickLine={false}
              axisLine={false}
              tickFormatter={(v: number) => formatCompactNumber(v)}
            />

            {showRightAxis && (
              <YAxis
                yAxisId="right"
                orientation="right"
                stroke="#71717a"
                tick={{ fill: '#71717a', fontSize: 11 }}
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
                stroke="#a78bfa"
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
                stroke="#38bdf8"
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
                stroke="#34d399"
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
                stroke="#fbbf24"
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
