import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useOptionalI18n } from '../theme/ThemeProvider.tsx';
import { EmptyState } from './States.tsx';

export interface ColumnDef<T> {
  key: string;
  header: string;
  align?: 'start' | 'end';
  numeric?: boolean;
  sortValue?: (row: T) => string | number;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: ColumnDef<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  caption?: string;
  pageSize?: number;
}

export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading = false,
  emptyTitle,
  emptyDescription,
  emptyAction,
  caption,
  pageSize,
}: DataTableProps<T>) {
  const { isEn, t } = useOptionalI18n();
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [currentPage, setCurrentPage] = useState(1);

  const resolvedEmptyTitle = emptyTitle ?? t('table.emptyTitle');
  const resolvedEmptyDescription = emptyDescription ?? t('table.emptyDescription');

  const sortedRows = useMemo(() => {
    if (!sortKey) {
      return rows;
    }
    const col = columns.find((c) => c.key === sortKey);
    if (!col?.sortValue) {
      return rows;
    }
    const extractor = col.sortValue;
    return [...rows].sort((a, b) => {
      const av = extractor(a);
      const bv = extractor(b);
      if (av === bv) {
        return 0;
      }
      const cmp = av < bv ? -1 : 1;
      return sortDir === 'asc' ? cmp : -cmp;
    });
  }, [columns, rows, sortDir, sortKey]);

  const totalPages = pageSize && pageSize > 0 ? Math.max(1, Math.ceil(sortedRows.length / pageSize)) : 1;
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  const visibleRows = useMemo(() => {
    if (!pageSize || pageSize <= 0) {
      return sortedRows;
    }
    const start = (safePage - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [pageSize, safePage, sortedRows]);

  const handleSort = (key: string) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
    setCurrentPage(1);
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] overflow-hidden">
        <div className="divide-y divide-[#DFD9CB] dark:divide-[#222E42]">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-4 px-5 py-4">
              <div className="h-3.5 w-1/4 rounded-sm bg-[#EFEAE0] dark:bg-[#1A2538] animate-pulse" />
              <div className="h-3.5 w-1/3 rounded-sm bg-[#F5F1E8] dark:bg-[#162032] animate-pulse" />
              <div className="h-3.5 w-1/6 rounded-sm bg-[#EFEAE0] dark:bg-[#1A2538] animate-pulse ms-auto" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (sortedRows.length === 0) {
    return (
      <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] p-8 sm:p-10">
        <EmptyState
          title={resolvedEmptyTitle}
          description={resolvedEmptyDescription}
          action={emptyAction}
        />
      </div>
    );
  }

  const startIndex = pageSize && pageSize > 0 ? (safePage - 1) * pageSize + 1 : 1;
  const endIndex =
    pageSize && pageSize > 0
      ? Math.min(safePage * pageSize, sortedRows.length)
      : sortedRows.length;

  return (
    <div className="rounded-lg border border-[#DFD9CB] dark:border-[#222E42] bg-[#FDFCF9] dark:bg-[#101723] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-xs font-medium text-[#526071] dark:text-[#9AA8BA]">
              {columns.map((col) => {
                const alignClass = col.align === 'end' ? 'text-end' : 'text-start';
                const isSorted = sortKey === col.key;
                const ariaSort = col.sortValue
                  ? isSorted
                    ? sortDir === 'asc'
                      ? 'ascending'
                      : 'descending'
                    : 'none'
                  : undefined;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={ariaSort}
                    className={`px-4 py-3 whitespace-nowrap ${alignClass}`}
                  >
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className="min-h-[36px] inline-flex items-center justify-center gap-1.5 py-1.5 -my-1.5 px-1.5 -mx-1.5 hover:text-[#0F172A] dark:hover:text-[#F4EFE6] cursor-pointer focus-visible:outline-2 focus-visible:outline-[#8C6623] dark:focus-visible:outline-[#D1AA63] rounded-sm transition-colors"
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5 text-[#8C6623] dark:text-[#D1AA63]" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-50" aria-hidden="true" />
                        )}
                      </button>
                    ) : (
                      col.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E7E1D4] dark:divide-[#1D283A]">
            {visibleRows.map((row) => (
              <tr
                key={rowKey(row)}
                className="hover:bg-[#F7F4EC]/70 dark:hover:bg-[#141D2D] transition-colors duration-100"
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3.5 align-middle text-[#0F172A] dark:text-[#E2E8F0] ${
                      col.align === 'end' ? 'text-end' : 'text-start'
                    } ${col.numeric ? 'tabular-nums font-mono text-xs' : ''}`}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pageSize && pageSize > 0 && sortedRows.length > pageSize && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[#DFD9CB] dark:border-[#222E42] bg-[#F7F4EC] dark:bg-[#0D1420] text-xs text-[#526071] dark:text-[#9AA8BA]">
          <span className="tabular-nums">
            {t('table.showingRange', {
              start: startIndex,
              end: endIndex,
              total: sortedRows.length,
            })}
          </span>
          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-md border border-[#DFD9CB] dark:border-[#26354C] bg-[#FDFCF9] dark:bg-[#101723] px-2.5 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] disabled:opacity-45 disabled:cursor-not-allowed hover:bg-[#EFEAE0] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              {isEn ? (
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{t('table.prevPage')}</span>
            </button>
            <span className="tabular-nums font-medium text-[#0F172A] dark:text-[#F4EFE6] px-1">
              {t('table.pageOf', { page: safePage, totalPages })}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="min-h-[36px] inline-flex items-center gap-1 rounded-md border border-[#DFD9CB] dark:border-[#26354C] bg-[#FDFCF9] dark:bg-[#101723] px-2.5 py-1.5 text-xs font-medium text-[#0F172A] dark:text-[#F4EFE6] disabled:opacity-45 disabled:cursor-not-allowed hover:bg-[#EFEAE0] dark:hover:bg-[#162032] transition-colors cursor-pointer"
            >
              <span>{t('table.nextPage')}</span>
              {isEn ? (
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
