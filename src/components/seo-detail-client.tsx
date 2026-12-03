'use client';

import { useMemo, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ExternalLink,
  FileText,
  Search,
  Tag,
} from 'lucide-react';
import type { GscTopKeywordRow, GscTopPageRow } from '@/db/schema';
import type { GscPropertyDetailData, SeoPeriodDays } from '@/lib/queries';
import {
  extractUrlPath,
  formatCompactNumber,
  formatFullNumber,
  formatPercent,
  formatPosition,
  formatRelativeTime,
} from '@/lib/format';
import {
  PREFS_CHANGE_EVENT,
  readStoredSeoPeriod,
  saveSeoPeriod,
} from '@/lib/preferences';
import { SeoTrendChart } from '@/components/seo-trend-chart';
import { TrendBadge } from '@/components/trend-badge';
import { SortableTable, type TableColumn } from '@/components/sortable-table';
import { SiteIcon } from '@/components/site-icon';

interface SeoDetailClientProps {
  detail: GscPropertyDetailData;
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

export function SeoDetailClient({ detail }: SeoDetailClientProps) {
  const router = useRouter();
  const period = useSyncExternalStore<SeoPeriodDays>(
    subscribePrefs,
    readStoredSeoPeriod,
    () => 28
  );
  const [keywordFilter, setKeywordFilter] = useState('');

  const summary = detail.summaries[period];
  const filteredDaily = useMemo(
    () => detail.dailyMetrics.slice(-period),
    [detail.dailyMetrics, period]
  );

  const keywords = useMemo(() => {
    const raw = detail.keywordsByPeriod[period] ?? [];
    const term = keywordFilter.trim().toLowerCase();
    if (!term) return raw;
    return raw.filter((k) => k.query.toLowerCase().includes(term));
  }, [detail.keywordsByPeriod, keywordFilter, period]);

  const pages = useMemo(
    () => detail.pagesByPeriod[period] ?? [],
    [detail.pagesByPeriod, period]
  );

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
            className="block max-w-[320px] truncate font-medium text-ink"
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
            className="inline-flex max-w-[300px] items-center gap-1.5 font-mono text-xs text-ink-secondary hover:text-accent-sky"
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
    <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs text-ink-secondary transition-colors hover:text-ink"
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
          <p className="font-mono text-[11px] text-ink-muted">
            {detail.property.siteUrl} &middot; Synced{' '}
            {formatRelativeTime(detail.property.lastSyncedAt)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {detail.allProperties.length > 1 && (
            <label className="flex items-center gap-2 text-xs text-ink-secondary">
              <span className="sr-only">Switch property</span>
              <select
                aria-label="Switch Search Console property"
                value={detail.property.id}
                onChange={(e) => router.push(`/seo/${e.target.value}`)}
                className="rounded-lg border border-subtle bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-accent-sky focus:outline-none"
              >
                {detail.allProperties.map((prop) => (
                  <option key={prop.id} value={prop.id}>
                    {prop.displayName}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div
            role="group"
            aria-label="Select date range"
            className="inline-flex rounded-lg border border-subtle bg-inset p-0.5"
          >
            {PERIOD_OPTIONS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={period === days}
                onClick={() => saveSeoPeriod(days)}
                className={`rounded-md px-3 py-1 font-mono text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-accent-sky ${
                  period === days
                    ? 'bg-surface text-accent-sky shadow-xs ring-1 ring-subtle'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {days}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Period KPI Cards */}
      <section
        aria-label={`${period}-day performance summary`}
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        <div className="rounded-xl border border-subtle bg-surface p-4">
          <p className="text-xs text-ink-secondary">Clicks ({period}d)</p>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-accent-sky tabular-nums">
              {formatFullNumber(summary.clicks)}
            </span>
            <TrendBadge delta={summary.clicksDeltaPct} />
          </div>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <p className="text-xs text-ink-secondary">Impressions ({period}d)</p>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-accent-violet tabular-nums">
              {formatCompactNumber(summary.impressions)}
            </span>
            <TrendBadge delta={summary.impressionsDeltaPct} />
          </div>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <p className="text-xs text-ink-secondary">Average CTR</p>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-accent-emerald tabular-nums">
              {formatPercent(summary.ctr)}
            </span>
            <TrendBadge delta={summary.ctrDeltaPct} />
          </div>
        </div>

        <div className="rounded-xl border border-subtle bg-surface p-4">
          <p className="text-xs text-ink-secondary">Average Position</p>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-semibold text-accent-amber tabular-nums">
              {formatPosition(summary.avgPosition)}
            </span>
            <TrendBadge delta={summary.positionDelta} suffix="" invertPolarity />
          </div>
        </div>
      </section>

      {/* Interactive Recharts Trend */}
      <section
        aria-labelledby="chart-heading"
        className="rounded-xl border border-subtle bg-surface p-4"
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2
            id="chart-heading"
            className="text-sm font-semibold tracking-tight text-ink"
          >
            Search Performance ({period} Days)
          </h2>
          <span className="font-mono text-[11px] text-ink-muted">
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
          className="overflow-hidden rounded-xl border border-subtle bg-surface xl:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-subtle px-4 py-3">
            <div className="flex items-center gap-2">
              <Tag className="h-4 w-4 text-accent-sky" aria-hidden="true" />
              <h2
                id="keywords-heading"
                className="text-sm font-semibold tracking-tight text-ink"
              >
                Top 20 Keywords ({period}d)
              </h2>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <input
                type="search"
                aria-label="Filter keywords"
                enterKeyHint="search"
                value={keywordFilter}
                onChange={(e) => setKeywordFilter(e.target.value)}
                placeholder="Filter queries…"
                className="w-44 rounded-md border border-subtle bg-inset py-1 pl-8 pr-2.5 text-xs text-ink placeholder:text-ink-muted focus:border-accent-sky focus:outline-none sm:w-52"
              />
            </div>
          </div>

          <SortableTable
            caption={`Top 20 keywords for ${detail.property.displayName} over the last ${period} days`}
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
          className="overflow-hidden rounded-xl border border-subtle bg-surface xl:col-span-5"
        >
          <div className="flex items-center justify-between border-b border-subtle px-4 py-3">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-accent-violet" aria-hidden="true" />
              <h2
                id="pages-heading"
                className="text-sm font-semibold tracking-tight text-ink"
              >
                Top 10 Pages ({period}d)
              </h2>
            </div>
            <span className="font-mono text-[11px] text-ink-muted">
              {pages.length} URLs
            </span>
          </div>

          <SortableTable
            caption={`Top 10 pages for ${detail.property.displayName} over the last ${period} days`}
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
