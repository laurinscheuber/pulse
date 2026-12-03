'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { ArrowDown, ArrowUp, ChevronDown } from 'lucide-react';

const subscribeNoop = () => () => {};
const getInvokerSupport = () =>
  typeof window !== 'undefined' &&
  'HTMLButtonElement' in window &&
  'commandForElement' in HTMLButtonElement.prototype;
const getServerInvokerSupport = () => false;

export interface TableColumn<T> {
  key: string;
  label: string;
  align?: 'left' | 'right';
  sortable?: boolean;
  sortType?: 'string' | 'number';
  isRowHeader?: boolean;
  className?: string;
  sortValue?: (row: T) => string | number;
  render: (row: T) => ReactNode;
}

interface SortableTableProps<T> {
  caption: string;
  hideCaption?: boolean;
  columns: TableColumn<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  defaultSortKey?: string;
  defaultSortDirection?: 'ascending' | 'descending';
  stackOnNarrow?: boolean;
  emptyMessage?: string;
}

const textCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function SortableTable<T>({
  caption,
  hideCaption = true,
  columns,
  rows,
  rowKey,
  defaultSortKey,
  defaultSortDirection = 'descending',
  stackOnNarrow = true,
  emptyMessage = 'No data available.',
}: SortableTableProps<T>) {
  const reactId = useId();
  const safeId = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
  const tableId = `tbl-${safeId}`;
  const captionId = `${tableId}-caption`;
  const mobileSortId = `${tableId}-mobile-sort`;
  const tableRef = useRef<HTMLTableElement>(null);

  const [sortKey, setSortKey] = useState<string | null>(defaultSortKey ?? null);
  const [sortDirection, setSortDirection] = useState<'ascending' | 'descending'>(
    defaultSortDirection
  );
  const [announcement, setAnnouncement] = useState('');
  const supportsInvoker = useSyncExternalStore(
    subscribeNoop,
    getInvokerSupport,
    getServerInvokerSupport
  );

  const sortableColumns = useMemo(
    () => columns.filter((c) => c.sortable && c.sortValue),
    [columns]
  );

  const handleSortColumn = useCallback(
    (colKey: string) => {
      const column = columns.find((c) => c.key === colKey);
      if (!column || !column.sortable) return;

      const nextDir: 'ascending' | 'descending' =
        sortKey === colKey
          ? sortDirection === 'ascending'
            ? 'descending'
            : 'ascending'
          : column.sortType === 'number'
            ? 'descending'
            : 'ascending';

      setSortKey(colKey);
      setSortDirection(nextDir);
      setAnnouncement(
        `Sorted by ${column.label}, ${nextDir}, ${rows.length} rows`
      );
    },
    [columns, rows.length, sortDirection, sortKey]
  );

  const handleMobileSortSelect = useCallback(
    (colKey: string) => {
      if (!colKey) {
        setSortKey(null);
        return;
      }
      const column = columns.find((c) => c.key === colKey);
      if (!column || !column.sortable) return;
      const defaultDir: 'ascending' | 'descending' =
        column.sortType === 'number' ? 'descending' : 'ascending';
      setSortKey(colKey);
      setSortDirection(defaultDir);
      setAnnouncement(
        `Sorted by ${column.label}, ${defaultDir}, ${rows.length} rows`
      );
    },
    [columns, rows.length]
  );

  const handleToggleDirection = useCallback(() => {
    const activeKey = sortKey ?? sortableColumns[0]?.key ?? null;
    if (!activeKey) return;
    const column = columns.find((c) => c.key === activeKey);
    const nextDir: 'ascending' | 'descending' =
      sortDirection === 'ascending' ? 'descending' : 'ascending';
    setSortKey(activeKey);
    setSortDirection(nextDir);
    if (column) {
      setAnnouncement(
        `Sorted by ${column.label}, ${nextDir}, ${rows.length} rows`
      );
    }
  }, [columns, rows.length, sortDirection, sortKey, sortableColumns]);

  // Use native Invoker Commands (`commandfor` / `command="--sort"`) when supported,
  // and feature-detect fallback so click never double-fires on supporting browsers.
  useEffect(() => {
    const tableEl = tableRef.current;
    if (!supportsInvoker || !tableEl) return;

    const onCommand = (event: Event) => {
      const cmdEvent = event as Event & {
        command?: string;
        source?: HTMLElement | null;
      };
      if (cmdEvent.command !== '--sort' || !cmdEvent.source) return;
      const colKey = cmdEvent.source.getAttribute('data-sort-key');
      if (colKey) {
        handleSortColumn(colKey);
      }
    };

    tableEl.addEventListener('command', onCommand);
    return () => {
      tableEl.removeEventListener('command', onCommand);
    };
  }, [handleSortColumn, supportsInvoker]);

  const sortedRows = useMemo(() => {
    if (!sortKey) return rows;
    const col = columns.find((c) => c.key === sortKey);
    if (!col || !col.sortValue) return rows;

    const factor = sortDirection === 'ascending' ? 1 : -1;
    const isNumber = col.sortType === 'number';

    return [...rows].sort((a, b) => {
      const valA = col.sortValue!(a);
      const valB = col.sortValue!(b);
      if (isNumber) {
        const numA = typeof valA === 'number' ? valA : Number(valA) || 0;
        const numB = typeof valB === 'number' ? valB : Number(valB) || 0;
        return factor * (numA - numB);
      }
      return factor * textCollator.compare(String(valA), String(valB));
    });
  }, [columns, rows, sortDirection, sortKey]);

  return (
    <div className="table-container relative">
      <div role="status" className="sr-status">
        {announcement}
      </div>

      {/* Narrow-container sort bar (visible only when stacked cards hide <thead>) */}
      {stackOnNarrow && sortableColumns.length > 0 && sortedRows.length > 1 && (
        <div className="mobile-sort-bar items-center justify-between gap-2 border-b border-subtle bg-elevated/45 px-3 py-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <label
              htmlFor={mobileSortId}
              className="shrink-0 font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-muted"
            >
              Sort
            </label>
            <select
              id={mobileSortId}
              name={`${safeId}-sort`}
              value={sortKey ?? ''}
              onChange={(e) => handleMobileSortSelect(e.target.value)}
              className="pulse-select pulse-select--compact min-w-0 flex-1"
            >
              {!sortKey && <option value="">Default order</option>}
              {sortableColumns.map((col) => (
                <option key={col.key} value={col.key}>
                  {col.label}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={handleToggleDirection}
            aria-label={`Toggle sort direction (currently ${sortDirection})`}
            title={sortDirection === 'ascending' ? 'Ascending' : 'Descending'}
            className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-md border border-subtle bg-surface px-2.5 py-1 font-mono text-[11px] font-medium text-ink-secondary transition-colors hover:border-strong hover:text-ink focus-visible:outline-2 focus-visible:outline-accent-sky"
          >
            {sortDirection === 'ascending' ? (
              <ArrowUp className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-3.5 w-3.5 text-accent-sky" aria-hidden="true" />
            )}
            <span>{sortDirection === 'ascending' ? 'Asc' : 'Desc'}</span>
          </button>
        </div>
      )}

      <div
        tabIndex={0}
        role="region"
        aria-labelledby={captionId}
        className={`table-wrapper ${stackOnNarrow ? 'table-wrapper--stackable' : ''}`}
      >
        <table
          ref={tableRef}
          id={tableId}
          className={`ops-table ${stackOnNarrow ? 'ops-table--stackable' : ''}`}
        >
          <caption
            id={captionId}
            className={
              hideCaption
                ? 'sr-only'
                : 'border-b border-subtle px-3 py-2 text-left text-xs font-medium text-ink-secondary'
            }
          >
            {caption}
          </caption>

          <thead>
            <tr>
              {columns.map((col) => {
                const isSorted = sortKey === col.key;
                const align = col.align ?? 'left';
                const invokerProps = {
                  commandfor: tableId,
                  command: '--sort',
                } as Record<string, string>;

                return (
                  <th
                    key={col.key}
                    scope="col"
                    data-align={align}
                    aria-sort={isSorted ? sortDirection : undefined}
                    className={`${align === 'right' ? 'text-right' : 'text-left'} ${col.className ?? ''}`}
                  >
                    {col.sortable ? (
                      <button
                        type="button"
                        data-sort-key={col.key}
                        {...invokerProps}
                        onClick={
                          supportsInvoker
                            ? undefined
                            : () => handleSortColumn(col.key)
                        }
                      >
                        <span>{col.label}</span>
                        <ChevronDown
                          className="sort-icon h-3.5 w-3.5"
                          aria-hidden="true"
                        />
                      </button>
                    ) : (
                      col.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>

          <tbody>
            {sortedRows.length === 0 ? (
              <tr className="ops-table-empty-row">
                <td
                  colSpan={columns.length}
                  className="py-8 text-center text-xs text-ink-muted"
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              sortedRows.map((row) => (
                <tr key={rowKey(row)}>
                  {columns.map((col) => {
                    const alignClass =
                      col.align === 'right' ? 'text-right' : 'text-left';

                    if (col.isRowHeader) {
                      return (
                        <th
                          key={col.key}
                          scope="row"
                          className={`font-medium text-ink ${alignClass} ${col.className ?? ''}`}
                        >
                          {col.render(row)}
                        </th>
                      );
                    }

                    const labelStyle = {
                      '--col-label': `"${col.label}"`,
                    } as CSSProperties;

                    return (
                      <td
                        key={col.key}
                        style={labelStyle}
                        className={`${alignClass} ${col.className ?? ''}`}
                      >
                        {col.render(row)}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
