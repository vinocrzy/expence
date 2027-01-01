'use client';

import { useMemo, useState, useEffect } from 'react';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ChevronDown, Download, Table2 } from 'lucide-react';
import { GlassCard, formatINR } from '@/components/analytics/shared';
import { formatDisplayDate, type ReportCellValue, type ReportColumn, type ReportTable } from '@/lib/reports';

function renderCellContent(value: ReportCellValue, col: ReportColumn) {
  if (value === null || value === undefined || value === '') {
    return <span className="text-gray-600">-</span>;
  }
  if (col.type === 'date') {
    return <span className="font-mono text-gray-300 whitespace-nowrap">{formatDisplayDate(String(value))}</span>;
  }
  if (col.type === 'currency' && typeof value === 'number') {
    return <span className="font-mono tabular-nums text-white">{formatINR(value, false)}</span>;
  }
  if (col.type === 'signed_currency' && typeof value === 'number') {
    return (
      <span
        className={clsx(
          'font-mono tabular-nums font-semibold',
          value > 0 ? 'text-emerald-400' : value < 0 ? 'text-rose-400' : 'text-gray-300'
        )}
      >
        {formatINR(value, true)}
      </span>
    );
  }
  if (col.type === 'percent' && typeof value === 'number') {
    return <span className="font-mono tabular-nums text-gray-200">{value.toFixed(1)}%</span>;
  }
  if (col.type === 'signed_percent' && typeof value === 'number') {
    return (
      <span
        className={clsx(
          'font-mono tabular-nums font-semibold',
          value > 0 ? 'text-emerald-400' : value < 0 ? 'text-rose-400' : 'text-gray-300'
        )}
      >
        {value > 0 ? '+' : ''}
        {value.toFixed(2)}%
      </span>
    );
  }
  if (col.type === 'number' && typeof value === 'number') {
    return <span className="font-mono tabular-nums text-gray-200">{value.toLocaleString('en-IN')}</span>;
  }
  if (col.type === 'badge') {
    const label = String(value);
    const upper = label.toUpperCase();
    const badgeClass =
      upper === 'OVER' || upper === 'BREACH' || upper === 'EXPENSE'
        ? 'bg-rose-500/15 text-rose-300 border-rose-500/20'
        : upper === 'ON TRACK' || upper === 'SAFE' || upper === 'INCOME' || upper === 'ASSET' || upper === 'LTCG'
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/20'
        : upper === 'NEAR LIMIT' || upper === 'WARNING' || upper === 'LIABILITY' || upper === 'DEBT' || upper === 'STCG'
        ? 'bg-amber-500/15 text-amber-300 border-amber-500/20'
        : upper === 'INVESTMENT' || upper === 'TRANSFER' || upper === 'CARD PAYMENT' || upper === 'EVENT'
        ? 'bg-purple-500/15 text-purple-300 border-purple-500/20'
        : 'bg-white/5 text-gray-300 border-white/10';
    return (
      <span className={clsx('inline-flex px-2 py-0.5 rounded-lg text-[10px] font-bold border whitespace-nowrap', badgeClass)}>
        {label}
      </span>
    );
  }
  return <span className="text-gray-200">{String(value)}</span>;
}

const PAGE_SIZE = 25;

export function ReportDataTable({
  tables,
  onExportTableCsv,
}: {
  tables: ReportTable[];
  onExportTableCsv?: (tableId: string) => void;
}) {
  const [activeTableId, setActiveTableId] = useState<string>(tables[0]?.id || '');
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    if (!tables.some((t) => t.id === activeTableId)) {
      setActiveTableId(tables[0]?.id || '');
    }
    setSortCol(null);
    setVisibleCount(PAGE_SIZE);
  }, [tables, activeTableId]);

  const activeTable = useMemo(
    () => tables.find((t) => t.id === activeTableId) || tables[0],
    [tables, activeTableId]
  );

  const sortedRows = useMemo(() => {
    if (!activeTable) return [];
    if (!sortCol) return activeTable.rows;
    const mul = sortDir === 'asc' ? 1 : -1;
    return [...activeTable.rows].sort((a, b) => {
      const av = a[sortCol];
      const bv = b[sortCol];
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * mul;
      return String(av ?? '').localeCompare(String(bv ?? '')) * mul;
    });
  }, [activeTable, sortCol, sortDir]);

  if (!activeTable) return null;

  const handleSort = (key: string) => {
    if (sortCol === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortCol(key);
      setSortDir('desc');
    }
  };

  const shownRows = sortedRows.slice(0, visibleCount);
  const hasMore = sortedRows.length > visibleCount;

  return (
    <GlassCard className="p-0 overflow-hidden">
      {/* Header & Table Switcher */}
      <div className="px-4 sm:px-5 pt-4 pb-3 border-b border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <Table2 className="w-4 h-4 text-cyan-400 shrink-0" />
          {tables.length > 1 ? (
            <div className="flex items-center gap-1 bg-black/40 p-1 rounded-xl border border-white/5 overflow-x-auto max-w-full">
              {tables.map((t) => (
                <button
                  key={t.id}
                  onClick={() => {
                    setActiveTableId(t.id);
                    setSortCol(null);
                    setVisibleCount(PAGE_SIZE);
                  }}
                  className={clsx(
                    'px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all',
                    activeTable.id === t.id
                      ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white'
                      : 'text-gray-400 hover:text-white'
                  )}
                >
                  {t.title} ({t.rows.length})
                </button>
              ))}
            </div>
          ) : (
            <div>
              <h3 className="text-sm font-bold text-white">
                {activeTable.title}{' '}
                <span className="text-xs font-mono text-gray-500 font-normal">
                  ({activeTable.rows.length})
                </span>
              </h3>
              {activeTable.subtitle && (
                <p className="text-[11px] text-gray-500">{activeTable.subtitle}</p>
              )}
            </div>
          )}
        </div>

        {onExportTableCsv && activeTable.rows.length > 0 && (
          <button
            onClick={() => onExportTableCsv(activeTable.id)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-semibold text-gray-300 hover:text-white transition-colors shrink-0 self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5" /> Table CSV
          </button>
        )}
      </div>

      {/* Scrollable Table */}
      {activeTable.rows.length === 0 ? (
        <div className="p-10 text-center text-sm text-gray-500">
          {activeTable.emptyMessage || 'No matching records for the selected filters.'}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-black/30 border-b border-white/5">
                {activeTable.columns.map((col) => {
                  const isNumeric =
                    col.align === 'right' ||
                    col.type.includes('currency') ||
                    col.type.includes('percent') ||
                    col.type === 'number';
                  const active = sortCol === col.key;
                  return (
                    <th
                      key={col.key}
                      onClick={() => handleSort(col.key)}
                      className={clsx(
                        'px-4 py-3 font-bold text-[10px] uppercase tracking-wider text-gray-400 cursor-pointer hover:text-white select-none whitespace-nowrap transition-colors',
                        isNumeric ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                      )}
                    >
                      <span className={clsx('inline-flex items-center gap-1', isNumeric && 'flex-row-reverse')}>
                        {col.label}
                        {active &&
                          (sortDir === 'asc' ? (
                            <ArrowUp className="w-3 h-3 text-blue-400" />
                          ) : (
                            <ArrowDown className="w-3 h-3 text-blue-400" />
                          ))}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.04]">
              {shownRows.map((row, idx) => (
                <tr key={String(row.id ?? idx)} className="hover:bg-white/[0.03] transition-colors">
                  {activeTable.columns.map((col) => {
                    const isNumeric =
                      col.align === 'right' ||
                      col.type.includes('currency') ||
                      col.type.includes('percent') ||
                      col.type === 'number';
                    return (
                      <td
                        key={col.key}
                        className={clsx(
                          'px-4 py-3 whitespace-nowrap max-w-[260px] truncate',
                          isNumeric ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                        )}
                      >
                        {renderCellContent(row[col.key], col)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
            {activeTable.totals && (
              <tfoot>
                <tr className="bg-white/[0.05] border-t border-white/10 font-bold">
                  {activeTable.columns.map((col) => {
                    const isNumeric =
                      col.align === 'right' ||
                      col.type.includes('currency') ||
                      col.type.includes('percent') ||
                      col.type === 'number';
                    return (
                      <td
                        key={col.key}
                        className={clsx(
                          'px-4 py-3 whitespace-nowrap',
                          isNumeric ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'
                        )}
                      >
                        {renderCellContent(activeTable.totals![col.key], col)}
                      </td>
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}

      {/* Show More Footer */}
      {hasMore && (
        <div className="px-4 py-3 border-t border-white/5 flex items-center justify-center bg-black/20">
          <button
            onClick={() => setVisibleCount((c) => c + PAGE_SIZE)}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300 hover:text-white transition-colors"
          >
            <ChevronDown className="w-3.5 h-3.5" />
            Show {Math.min(PAGE_SIZE, sortedRows.length - visibleCount)} more ({sortedRows.length - visibleCount} remaining)
          </button>
        </div>
      )}
    </GlassCard>
  );
}
