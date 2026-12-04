'use client';

import { useId, useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  Calendar,
  ChevronDown,
  ExternalLink,
  FileText,
  RotateCcw,
  Search,
  Tag,
  X,
} from 'lucide-react';
import type {
  GscDailyMetricRow,
  GscTopKeywordRow,
  GscTopPageRow,
} from '@/db/schema';
import type {
  GscPropertyDetailData,
  GscWindowSummary,
  SeoPeriodDays,
} from '@/lib/queries';
import {
  extractUrlPath,
  formatCompactNumber,
  formatDeltaPercent,
  formatFullNumber,
  formatPercent,
  formatPosition,
  formatRelativeTime,
  formatShortDate,
} from '@/lib/format';
import {
  PREFS_CHANGE_EVENT,
  readStoredSeoPeriod,
  saveSeoPeriod,
} from '@/lib/preferences';
import { useAnchoredPopover } from '@/lib/use-anchored-popover';
import { SeoTrendChart } from '@/components/seo-trend-chart';
import { TrendBadge } from '@/components/trend-badge';
import { SortableTable, type TableColumn } from '@/components/sortable-table';
import { SiteIcon } from '@/components/site-icon';

interface SeoDetailClientProps {
  detail: GscPropertyDetailData;
}

interface CustomDateRange {
  start: string;
  end: string;
}

const PERIOD_OPTIONS: SeoPeriodDays[] = [7, 28, 90];

function subscribePrefs(callback: () => void) {
  window.addEventListener(PREFS_CHANGE_EVENT, callback);
  window.addEventListener('storage', callback);
  return () => {
    window.removeEventListener(PREFS_CHANGE_EVENT, callback);
    window.removeEventListener('storage', callback);
  };
}

function subscribeStatic() {
  return () => {};
}

function readSupportsBaseSelect(): boolean {
  return (
    typeof CSS !== 'undefined' && CSS.supports('appearance', 'base-select')
  );
}

function aggregateDailyRows(rows: GscDailyMetricRow[]) {
  if (rows.length === 0) {
    return { clicks: 0, impressions: 0, ctr: 0, avgPosition: 0 };
  }
  let clicks = 0;
  let impressions = 0;
  let weightedPos = 0;
  let totalWeight = 0;

  for (const r of rows) {
    clicks += r.clicks;
    impressions += r.impressions;
    const w = Math.max(1, r.impressions);
    weightedPos += r.position * w;
    totalWeight += w;
  }

  return {
    clicks,
    impressions,
    ctr: impressions > 0 ? clicks / impressions : 0,
    avgPosition:
      totalWeight > 0 ? Math.round((weightedPos / totalWeight) * 10) / 10 : 0,
  };
}

function computeCustomRangeSummary(
  sortedDaily: GscDailyMetricRow[],
  start: string,
  end: string
): { rows: GscDailyMetricRow[]; summary: GscWindowSummary } {
  const startIdx = sortedDaily.findIndex((r) => r.date >= start);
  let endIdx = -1;
  for (let i = sortedDaily.length - 1; i >= 0; i--) {
    if (sortedDaily[i].date <= end) {
      endIdx = i;
      break;
    }
  }

  if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) {
    return {
      rows: [],
      summary: {
        clicks: 0,
        impressions: 0,
        ctr: 0,
        avgPosition: 0,
        clicksDeltaPct: null,
        impressionsDeltaPct: null,
        ctrDeltaPct: null,
        positionDelta: null,
      },
    };
  }

  const currentSlice = sortedDaily.slice(startIdx, endIdx + 1);
  const windowLen = currentSlice.length;
  const prevStartIdx = Math.max(0, startIdx - windowLen);
  const previousSlice = sortedDaily.slice(prevStartIdx, startIdx);

  const cur = aggregateDailyRows(currentSlice);
  const hasPrev = previousSlice.length >= Math.min(windowLen, 3);
  const prev = hasPrev ? aggregateDailyRows(previousSlice) : null;

  return {
    rows: currentSlice,
    summary: {
      clicks: cur.clicks,
      impressions: cur.impressions,
      ctr: cur.ctr,
      avgPosition: cur.avgPosition,
      clicksDeltaPct: prev ? formatDeltaPercent(cur.clicks, prev.clicks) : null,
      impressionsDeltaPct: prev
        ? formatDeltaPercent(cur.impressions, prev.impressions)
        : null,
      ctrDeltaPct: prev ? formatDeltaPercent(cur.ctr, prev.ctr) : null,
      positionDelta:
        prev && prev.avgPosition > 0 && cur.avgPosition > 0
          ? Math.round((cur.avgPosition - prev.avgPosition) * 10) / 10
          : null,
    },
  };
}

function nearestSnapshotPeriod(dayCount: number): SeoPeriodDays {
  if (dayCount <= 12) return 7;
  if (dayCount <= 45) return 28;
  return 90;
}

function countInclusiveDays(start: string, end: string): number {
  const s = Date.parse(`${start}T00:00:00Z`);
  const e = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 0;
  return Math.round((e - s) / (24 * 60 * 60 * 1000)) + 1;
}

export function SeoDetailClient({ detail }: SeoDetailClientProps) {
  const router = useRouter();
  const propertySelectId = useId();
  const startDateId = useId();
  const endDateId = useId();

  const period = useSyncExternalStore<SeoPeriodDays>(
    subscribePrefs,
    readStoredSeoPeriod,
    () => 28
  );
  const supportsBaseSelect = useSyncExternalStore<boolean>(
    subscribeStatic,
    readSupportsBaseSelect,
    () => false
  );

  const minDate = detail.dailyMetrics[0]?.date ?? '';
  const maxDate =
    detail.dailyMetrics[detail.dailyMetrics.length - 1]?.date ?? '';

  const [customRange, setCustomRange] = useState<CustomDateRange | null>(null);
  const [draftStart, setDraftStart] = useState<string>(() => {
    const slice = detail.dailyMetrics.slice(-28);
    return slice[0]?.date ?? minDate;
  });
  const [draftEnd, setDraftEnd] = useState<string>(maxDate);
  const [keywordFilter, setKeywordFilter] = useState('');

  const {
    panelId: datePanelId,
    open: dateOpen,
    close: closeDatePopover,
    triggerRef: dateTriggerRef,
    panelRef: datePanelRef,
    triggerStyle: dateTriggerStyle,
    panelStyle: datePanelStyle,
    alignClass: dateAlignClass,
  } = useAnchoredPopover({
    align: 'end',
    onOpen: () => {
      if (customRange) {
        setDraftStart(customRange.start);
        setDraftEnd(customRange.end);
      } else {
        const slice = detail.dailyMetrics.slice(-period);
        setDraftStart(slice[0]?.date ?? minDate);
        setDraftEnd(slice[slice.length - 1]?.date ?? maxDate);
      }
    },
  });

  const customResult = useMemo(() => {
    if (!customRange) return null;
    return computeCustomRangeSummary(
      detail.dailyMetrics,
      customRange.start,
      customRange.end
    );
  }, [customRange, detail.dailyMetrics]);

  const summary = customResult
    ? customResult.summary
    : detail.summaries[period];
  const filteredDaily = useMemo(
    () =>
      customResult ? customResult.rows : detail.dailyMetrics.slice(-period),
    [customResult, detail.dailyMetrics, period]
  );

  const activeDayCount = customRange ? filteredDaily.length : period;
  const activeRangeLabel = customRange ? `${activeDayCount}d` : `${period}d`;
  const snapshotPeriod: SeoPeriodDays = customRange
    ? nearestSnapshotPeriod(Math.max(1, activeDayCount))
    : period;

  const draftDayCount = countInclusiveDays(draftStart, draftEnd);
  const draftInvalid =
    Boolean(draftStart && draftEnd) && draftStart > draftEnd;

  const keywords = useMemo(() => {
    const raw = detail.keywordsByPeriod[snapshotPeriod] ?? [];
    const term = keywordFilter.trim().toLowerCase();
    if (!term) return raw;
    return raw.filter((k) => k.query.toLowerCase().includes(term));
  }, [detail.keywordsByPeriod, keywordFilter, snapshotPeriod]);

  const pages = useMemo(
    () => detail.pagesByPeriod[snapshotPeriod] ?? [],
    [detail.pagesByPeriod, snapshotPeriod]
  );

  function applyQuickDays(days: number | 'all') {
    if (detail.dailyMetrics.length === 0) return;
    if (days === 7 || days === 28 || days === 90) {
      setCustomRange(null);
      saveSeoPeriod(days);
      closeDatePopover();
      return;
    }
    const slice =
      days === 'all' ? detail.dailyMetrics : detail.dailyMetrics.slice(-days);
    const start = slice[0]?.date;
    const end = slice[slice.length - 1]?.date;
    if (start && end) {
      setDraftStart(start);
      setDraftEnd(end);
      setCustomRange({ start, end });
      closeDatePopover();
    }
  }

  function handleApplyCustomRange() {
    if (!draftStart || !draftEnd || draftStart > draftEnd) return;
    setCustomRange({ start: draftStart, end: draftEnd });
    closeDatePopover();
  }

  function handleResetRange() {
    setCustomRange(null);
    closeDatePopover();
  }

  const keywordColumns = useMemo<TableColumn<GscTopKeywordRow>[]>(
    () => [
      {
        key: 'query',
        label: 'Keyword Query',
        sortable: true,
        sortType: 'string',
        isRowHeader: true,
        sortValue: (row) => row.query,
        render: (row) => (
          <span
            className="block max-w-full truncate font-medium text-ink sm:max-w-[320px]"
            title={row.query}
          >
            {row.query}
          </span>
        ),
      },
      {
        key: 'clicks',
        label: 'Clicks',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.clicks,
        render: (row) => (
          <span className="font-mono font-medium text-accent-sky tabular-nums">
            {formatFullNumber(row.clicks)}
          </span>
        ),
      },
      {
        key: 'impressions',
        label: 'Impr.',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.impressions,
        render: (row) => (
          <span className="font-mono text-ink-secondary tabular-nums">
            {formatCompactNumber(row.impressions)}
          </span>
        ),
      },
      {
        key: 'ctr',
        label: 'CTR',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.ctr,
        render: (row) => (
          <span className="font-mono text-ink-secondary tabular-nums">
            {formatPercent(row.ctr)}
          </span>
        ),
      },
      {
        key: 'position',
        label: 'Pos',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.position,
        render: (row) => (
          <span className="font-mono text-ink tabular-nums">
            {formatPosition(row.position)}
          </span>
        ),
      },
    ],
    []
  );

  const pageColumns = useMemo<TableColumn<GscTopPageRow>[]>(
    () => [
      {
        key: 'page',
        label: 'Landing Page',
        sortable: true,
        sortType: 'string',
        isRowHeader: true,
        sortValue: (row) => extractUrlPath(row.page),
        render: (row) => (
          <a
            href={row.page}
            target="_blank"
            rel="noopener noreferrer"
            title={row.page}
            className="inline-flex max-w-full items-center gap-1.5 font-mono text-xs text-ink-secondary hover:text-accent-sky sm:max-w-[300px]"
          >
            <span className="truncate">{extractUrlPath(row.page)}</span>
            <ExternalLink
              className="h-3 w-3 shrink-0 text-ink-muted"
              aria-hidden="true"
            />
          </a>
        ),
      },
      {
        key: 'clicks',
        label: 'Clicks',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.clicks,
        render: (row) => (
          <span className="font-mono font-medium text-accent-sky tabular-nums">
            {formatFullNumber(row.clicks)}
          </span>
        ),
      },
      {
        key: 'impressions',
        label: 'Impr.',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.impressions,
        render: (row) => (
          <span className="font-mono text-ink-secondary tabular-nums">
            {formatCompactNumber(row.impressions)}
          </span>
        ),
      },
      {
        key: 'ctr',
        label: 'CTR',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.ctr,
        render: (row) => (
          <span className="font-mono text-ink-secondary tabular-nums">
            {formatPercent(row.ctr)}
          </span>
        ),
      },
      {
        key: 'position',
        label: 'Pos',
        align: 'right',
        sortable: true,
        sortType: 'number',
        sortValue: (row) => row.position,
        render: (row) => (
          <span className="font-mono text-ink tabular-nums">
            {formatPosition(row.position)}
          </span>
        ),
      },
    ],
    []
  );

  return (
    <main className="pulse-main mx-auto flex max-w-[1440px] flex-col gap-5 pb-[max(1.5rem,env(safe-area-inset-bottom,0px))] pl-[max(0.75rem,env(safe-area-inset-left,0px))] pr-[max(0.75rem,env(safe-area-inset-right,0px))] pt-4 sm:gap-6 sm:px-6 sm:py-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 space-y-1">
          <Link
            href="/"
            className="inline-flex min-h-8 items-center gap-1.5 text-xs text-ink-secondary transition-colors hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back to Overview</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <SiteIcon
              host={detail.property.siteUrl}
              label={detail.property.displayName}
              size="md"
            />
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              {detail.property.displayName}
            </h1>
            {detail.property.isMock && (
              <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-accent-amber">
                MOCK
              </span>
            )}
          </div>
          <p className="truncate font-mono text-[11px] text-ink-muted">
            {detail.property.siteUrl} &middot; Synced{' '}
            {formatRelativeTime(detail.property.lastSyncedAt)}
          </p>
        </div>

        <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
          {detail.allProperties.length > 1 && (
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <label
                htmlFor={propertySelectId}
                className="sr-only"
              >
                Switch Search Console property
              </label>
              <select
                id={propertySelectId}
                name="seo-property"
                value={detail.property.id}
                onChange={(e) => router.push(`/seo/${e.target.value}`)}
                className="pulse-select w-full sm:w-auto"
              >
                {supportsBaseSelect && (
                  <button>
                    <selectedcontent />
                  </button>
                )}
                {detail.allProperties.map((prop) =>
                  supportsBaseSelect ? (
                    <option key={prop.id} value={prop.id}>
                      <SiteIcon
                        host={prop.siteUrl}
                        label={prop.displayName}
                        size="sm"
                      />
                      <span className="min-w-0 flex-1 truncate">
                        <span className="block truncate">
                          {prop.displayName}
                        </span>
                        <span className="sr-only"> — </span>
                        <span className="pulse-option-meta block truncate font-mono text-[10px] font-normal text-ink-muted">
                          {prop.siteUrl.startsWith('sc-domain:')
                            ? 'Domain property'
                            : 'URL prefix'}
                        </span>
                      </span>
                    </option>
                  ) : (
                    <option key={prop.id} value={prop.id}>
                      {prop.displayName}
                    </option>
                  )
                )}
              </select>
            </div>
          )}

          {/* Preset + Custom Date Range Control */}
          <div className="relative w-full sm:w-auto">
            <div
              role="group"
              aria-label="Select date range"
              className="flex w-full items-center justify-between rounded-lg border border-subtle bg-inset p-0.5 sm:inline-flex sm:w-auto"
            >
              {PERIOD_OPTIONS.map((days) => {
                const active = !customRange && period === days;
                return (
                  <button
                    key={days}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setCustomRange(null);
                      saveSeoPeriod(days);
                    }}
                    className={`min-h-8 flex-1 rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky sm:min-h-0 sm:flex-none ${
                      active
                        ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {days}d
                  </button>
                );
              })}

              {minDate && maxDate && (
                <>
                  <span
                    className="mx-0.5 h-3.5 w-px shrink-0 bg-subtle"
                    aria-hidden="true"
                  />
                  <button
                    ref={dateTriggerRef}
                    type="button"
                    popoverTarget={datePanelId}
                    aria-expanded={dateOpen}
                    aria-controls={datePanelId}
                    title="Pick a custom date range"
                    style={dateTriggerStyle}
                    className={`inline-flex min-h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky sm:min-h-0 ${
                      customRange || dateOpen
                        ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-accent-sky/35'
                        : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Calendar
                      className="h-3.5 w-3.5 shrink-0"
                      aria-hidden="true"
                    />
                    <span className="tabular-nums">
                      {customRange
                        ? `${formatShortDate(customRange.start)} – ${formatShortDate(customRange.end)}`
                        : 'Custom'}
                    </span>
                    <ChevronDown
                      className={`h-3 w-3 opacity-65 transition-transform duration-200 ${
                        dateOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </>
              )}
            </div>

            {minDate && maxDate && (
              <div
                ref={datePanelRef}
                id={datePanelId}
                popover="auto"
                aria-label="Custom date range picker"
                style={datePanelStyle}
                className={`pulse-popover ${dateAlignClass} w-[min(calc(100dvw-1rem),20rem)] p-3.5`}
              >
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      <Calendar
                        className="h-3 w-3 text-accent-sky"
                        aria-hidden="true"
                      />
                      Date Range
                    </span>
                    <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                      {detail.dailyMetrics.length}d available
                    </span>
                  </div>

                  {/* Quick Presets */}
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        { label: 'Last 7d', value: 7 },
                        { label: 'Last 14d', value: 14 },
                        { label: 'Last 28d', value: 28 },
                        { label: 'Last 90d', value: 90 },
                        { label: 'All synced', value: 'all' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => applyQuickDays(preset.value)}
                        className="rounded-md border border-subtle bg-inset px-2 py-1 font-mono text-[11px] text-ink-secondary transition-colors hover:border-strong hover:bg-elevated hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {/* Native themed From / To date inputs */}
                  <div className="grid grid-cols-1 gap-2.5 border-t border-subtle pt-3 min-[340px]:grid-cols-2">
                    <div className="space-y-1">
                      <label
                        htmlFor={startDateId}
                        className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted"
                      >
                        From
                      </label>
                      <input
                        id={startDateId}
                        type="date"
                        name="seo-start-date"
                        min={minDate}
                        max={draftEnd || maxDate}
                        value={draftStart}
                        onChange={(e) => setDraftStart(e.target.value)}
                        className="pulse-date-input"
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor={endDateId}
                        className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted"
                      >
                        To
                      </label>
                      <input
                        id={endDateId}
                        type="date"
                        name="seo-end-date"
                        min={draftStart || minDate}
                        max={maxDate}
                        value={draftEnd}
                        onChange={(e) => setDraftEnd(e.target.value)}
                        className="pulse-date-input"
                      />
                    </div>
                  </div>

                  {/* Validation / Span preview */}
                  <div className="flex items-center justify-between font-mono text-[10px] tabular-nums">
                    {draftInvalid ? (
                      <span role="alert" className="text-accent-rose">
                        Start date must be before end date
                      </span>
                    ) : (
                      <span className="text-ink-muted">
                        {draftDayCount > 0
                          ? `${draftDayCount} day${draftDayCount === 1 ? '' : 's'} selected`
                          : 'Select start and end dates'}
                      </span>
                    )}
                    <span className="text-ink-muted">
                      {formatShortDate(minDate)}–{formatShortDate(maxDate)}
                    </span>
                  </div>

                  {/* Footer Actions */}
                  <div className="flex items-center justify-between gap-2 border-t border-subtle pt-2.5">
                    <button
                      type="button"
                      onClick={handleResetRange}
                      className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-ink-secondary transition-colors hover:bg-inset hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      <span>Reset ({period}d)</span>
                    </button>
                    <button
                      type="button"
                      disabled={!draftStart || !draftEnd || draftInvalid}
                      onClick={handleApplyCustomRange}
                      className="rounded-[var(--radius-control)] bg-accent-sky px-3 py-1 text-xs font-medium text-accent-contrast transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent-sky disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      Apply range
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Period KPI Cards */}
      <section
        aria-label={`${activeDayCount}-day performance summary`}
        className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-4"
      >
        <div className="pulse-card pulse-card-pad border border-subtle bg-surface p-3 sm:p-4">
          <p className="text-xs text-ink-secondary">
            Clicks ({activeRangeLabel})
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <span className="font-mono text-xl font-semibold text-accent-sky tabular-nums sm:text-2xl">
              {formatFullNumber(summary.clicks)}
            </span>
            <TrendBadge delta={summary.clicksDeltaPct} />
          </div>
        </div>

        <div className="pulse-card pulse-card-pad border border-subtle bg-surface p-3 sm:p-4">
          <p className="text-xs text-ink-secondary">
            Impressions ({activeRangeLabel})
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <span className="font-mono text-xl font-semibold text-accent-violet tabular-nums sm:text-2xl">
              {formatCompactNumber(summary.impressions)}
            </span>
            <TrendBadge delta={summary.impressionsDeltaPct} />
          </div>
        </div>

        <div className="pulse-card pulse-card-pad border border-subtle bg-surface p-3 sm:p-4">
          <p className="text-xs text-ink-secondary">Average CTR</p>
          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <span className="font-mono text-xl font-semibold text-accent-emerald tabular-nums sm:text-2xl">
              {formatPercent(summary.ctr)}
            </span>
            <TrendBadge delta={summary.ctrDeltaPct} />
          </div>
        </div>

        <div className="pulse-card pulse-card-pad border border-subtle bg-surface p-3 sm:p-4">
          <p className="text-xs text-ink-secondary">Average Position</p>
          <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
            <span className="font-mono text-xl font-semibold text-accent-amber tabular-nums sm:text-2xl">
              {formatPosition(summary.avgPosition)}
            </span>
            <TrendBadge delta={summary.positionDelta} suffix="" invertPolarity />
          </div>
        </div>
      </section>

      {/* Interactive Recharts Trend */}
      <section
        aria-labelledby="chart-heading"
        className="pulse-card pulse-card-pad border border-subtle bg-surface p-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2
              id="chart-heading"
              className="text-sm font-semibold tracking-tight text-ink"
            >
              Search Performance ({activeDayCount} Days)
            </h2>
            {customRange && (
              <span className="rounded-full border border-accent-sky/35 bg-accent-sky/12 px-2 py-0.5 font-mono text-[10px] font-medium text-accent-sky">
                Custom
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-ink-muted tabular-nums">
            {filteredDaily[0]?.date ?? '—'} →{' '}
            {filteredDaily[filteredDaily.length - 1]?.date ?? '—'}
          </span>
        </div>
        <SeoTrendChart data={filteredDaily} />
      </section>

      {/* Top 20 Keywords & Top 10 Pages */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <section
          aria-labelledby="keywords-heading"
          className="pulse-card overflow-hidden border border-subtle bg-surface xl:col-span-7"
        >
          <div className="flex flex-col gap-2 border-b border-subtle px-3.5 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-4">
            <div className="flex items-center gap-2">
              <span className="pulse-icon-badge" aria-hidden="true">
                <Tag className="h-3.5 w-3.5" />
              </span>
              <h2
                id="keywords-heading"
                className="text-sm font-semibold tracking-tight text-ink"
              >
                Top 20 Keywords ({snapshotPeriod}d)
              </h2>
              {customRange && (
                <span className="font-mono text-[10px] text-ink-muted">
                  nearest snapshot
                </span>
              )}
            </div>

            <div className="relative w-full sm:w-auto">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-accent-sky/75"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter keywords"
                enterKeyHint="search"
                value={keywordFilter}
                onChange={(e) => setKeywordFilter(e.target.value)}
                placeholder="Filter queries…"
                className="w-full appearance-none rounded-[var(--radius-control)] border border-subtle bg-inset py-1.5 pl-8 pr-7 text-base text-ink placeholder:text-ink-muted focus:border-accent-sky focus:outline-none sm:w-52 sm:py-1 sm:text-xs"
              />
              {keywordFilter && (
                <button
                  type="button"
                  onClick={() => setKeywordFilter('')}
                  aria-label="Clear keyword filter"
                  className="absolute right-1.5 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-ink-muted hover:bg-elevated hover:text-ink"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          <SortableTable
            caption={`Top 20 keywords for ${detail.property.displayName} over the last ${snapshotPeriod} days`}
            columns={keywordColumns}
            rows={keywords}
            rowKey={(row) => `${row.periodDays}-${row.query}`}
            defaultSortKey="clicks"
            defaultSortDirection="descending"
            emptyMessage="No matching keywords found for this period."
          />
        </section>

        <section
          aria-labelledby="pages-heading"
          className="pulse-card overflow-hidden border border-subtle bg-surface xl:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-subtle px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="pulse-icon-badge" aria-hidden="true">
                <FileText className="h-3.5 w-3.5" />
              </span>
              <h2
                id="pages-heading"
                className="text-sm font-semibold tracking-tight text-ink"
              >
                Top 10 Pages ({snapshotPeriod}d)
              </h2>
            </div>
            <span className="font-mono text-[11px] text-ink-muted">
              {pages.length} URLs
            </span>
          </div>

          <SortableTable
            caption={`Top 10 pages for ${detail.property.displayName} over the last ${snapshotPeriod} days`}
            columns={pageColumns}
            rows={pages}
            rowKey={(row) => `${row.periodDays}-${row.page}`}
            defaultSortKey="clicks"
            defaultSortDirection="descending"
            emptyMessage="No page metrics available for this period."
          />
        </section>
      </div>
    </main>
  );
}
