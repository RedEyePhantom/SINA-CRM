import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { toPersianDigits } from '../../shared/localization/jalali.ts';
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
  emptyTitle = 'رکوردی برای نمایش وجود ندارد',
  emptyDescription = 'با ثبت اولین داده یا تغییر فیلترها، اطلاعات در این جدول نمایش داده می‌شود.',
  emptyAction,
  caption,
  pageSize,
}: DataTableProps<T>) {
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [currentPage, setCurrentPage] = useState(1);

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
      <div className="rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#111827] overflow-hidden">
        <div className="divide-y divide-[#E6E4DD] dark:divide-[#1F293D]">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="flex items-center gap-4 px-5 py-3.5">
              <div className="h-3.5 w-1/4 rounded bg-[#ECEAE3] dark:bg-[#1D283B] animate-pulse" />
              <div className="h-3.5 w-1/3 rounded bg-[#F4F3EE] dark:bg-[#172030] animate-pulse" />
              <div className="h-3.5 w-1/6 rounded bg-[#ECEAE3] dark:bg-[#1D283B] animate-pulse ms-auto" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (sortedRows.length === 0) {
    return (
      <div className="rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#111827] p-8">
        <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
      </div>
    );
  }

  const startIndex = pageSize && pageSize > 0 ? (safePage - 1) * pageSize + 1 : 1;
  const endIndex =
    pageSize && pageSize > 0
      ? Math.min(safePage * pageSize, sortedRows.length)
      : sortedRows.length;

  return (
    <div className="rounded-xl border border-[#E6E4DD] dark:border-[#1F293D] bg-white dark:bg-[#111827] overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          {caption && <caption className="sr-only">{caption}</caption>}
          <thead>
            <tr className="border-b border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#0D1420] text-xs font-medium text-[#6B7280] dark:text-[#94A3B8]">
              {columns.map((col) => {
                const alignClass = col.align === 'end' ? 'text-end' : 'text-start';
                const isSorted = sortKey === col.key;
                return (
                  <th key={col.key} scope="col" className={`px-4 py-3 whitespace-nowrap ${alignClass}`}>
                    {col.sortValue ? (
                      <button
                        type="button"
                        onClick={() => handleSort(col.key)}
                        className="inline-flex items-center gap-1.5 hover:text-[#111827] dark:hover:text-white cursor-pointer"
                      >
                        <span>{col.header}</span>
                        {isSorted ? (
                          sortDir === 'asc' ? (
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          )
                        ) : (
                          <ArrowUpDown className="h-3.5 w-3.5 opacity-45" aria-hidden="true" />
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
          <tbody className="divide-y divide-[#E6E4DD] dark:divide-[#1F293D]">
            {visibleRows.map((row) => (
              <tr
                key={rowKey(row)}
                className="hover:bg-[#FAF9F6] dark:hover:bg-[#151F30] transition-colors"
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`px-4 py-3.5 text-[#111827] dark:text-[#E2E8F0] ${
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
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-[#E6E4DD] dark:border-[#1F293D] bg-[#FAF9F6] dark:bg-[#0D1420] text-xs text-[#6B7280] dark:text-[#94A3B8]">
          <span className="tabular-nums">
            نمایش {toPersianDigits(startIndex)} تا {toPersianDigits(endIndex)} از{' '}
            {toPersianDigits(sortedRows.length)} مورد
          </span>
          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E0D8] dark:border-[#263248] bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-[#111827] dark:text-[#F8FAFC] disabled:opacity-45 disabled:cursor-not-allowed hover:bg-[#F4F3EE] dark:hover:bg-[#172030] cursor-pointer"
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              <span>قبلی</span>
            </button>
            <span className="tabular-nums font-medium text-[#111827] dark:text-[#F8FAFC]">
              صفحه {toPersianDigits(safePage)} از {toPersianDigits(totalPages)}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E2E0D8] dark:border-[#263248] bg-white dark:bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-[#111827] dark:text-[#F8FAFC] disabled:opacity-45 disabled:cursor-not-allowed hover:bg-[#F4F3EE] dark:hover:bg-[#172030] cursor-pointer"
            >
              <span>بعدی</span>
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
