'use client';

import { X, TrendingUp, TrendingDown, BarChart3, Clock, Flame } from 'lucide-react';
import {
  Area,
  AreaChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeItemPriceHistory,
  formatUnitPriceLabel,
  type PantrySpendSummary,
} from '@/lib/pantry-insights';
import { formatPantryQuantity, PANTRY_CATEGORY_META } from '@/lib/pantry-parser';
import type { PantryItem, PantryLedgerEntry } from '@/lib/db-types';

interface ItemInsightsModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** When set, shows detailed price trend for this single item; otherwise shows household overview. */
  item?: PantryItem;
  ledger: PantryLedgerEntry[];
  spendSummary: PantrySpendSummary;
  onSelectItem?: (item: PantryItem) => void;
}

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function ItemInsightsModal({
  isOpen,
  onClose,
  item,
  ledger,
  spendSummary,
  onSelectItem,
}: ItemInsightsModalProps) {
  if (!isOpen) return null;

  const history = item ? computeItemPriceHistory(item, ledger) : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-[#18181b] border border-white/10 rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              {item ? <TrendingUp className="w-5 h-5" /> : <BarChart3 className="w-5 h-5" />}
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                {item ? `${item.canonicalName} Insights` : 'Pantry Price & Spend Insights'}
              </h2>
              <p className="text-xs text-gray-400">
                {item
                  ? 'Purchase cadence, unit price trend & history'
                  : 'Last 90 days tracked grocery spend, rising prices & staples'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Close insights"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {item && history ? (
            <>
              {/* Metric strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Latest Rate</p>
                  <p className="text-lg font-bold font-mono text-white mt-0.5">
                    {history.latestPrice !== undefined
                      ? `₹${Math.round(history.latestPrice)}`
                      : '—'}
                    {history.latestPrice !== undefined && (
                      <span className="text-xs font-normal text-gray-400">/{history.unitLabel}</span>
                    )}
                  </p>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Average Rate</p>
                  <p className="text-lg font-bold font-mono text-white mt-0.5">
                    {history.avgPrice !== undefined
                      ? `₹${Math.round(history.avgPrice)}`
                      : '—'}
                  </p>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Reorder Cadence</p>
                  <p className="text-lg font-bold font-mono text-sky-300 mt-0.5">
                    {item.avgReorderDays
                      ? `${item.avgReorderDays}d`
                      : `${item.defaultShelfLifeDays ?? PANTRY_CATEGORY_META[item.pantryCategory].defaultShelfLifeDays}d*`}
                  </p>
                </div>

                <div className="rounded-2xl bg-black/30 border border-white/5 p-3">
                  <p className="text-[11px] text-gray-400">Price Change</p>
                  {history.changePercent !== undefined ? (
                    <p
                      className={`text-lg font-bold font-mono mt-0.5 inline-flex items-center gap-1 ${
                        history.changePercent > 0
                          ? 'text-rose-400'
                          : history.changePercent < 0
                          ? 'text-emerald-400'
                          : 'text-gray-300'
                      }`}
                    >
                      {history.changePercent > 0 ? (
                        <TrendingUp className="w-4 h-4" />
                      ) : history.changePercent < 0 ? (
                        <TrendingDown className="w-4 h-4" />
                      ) : null}
                      {history.changePercent > 0 ? '+' : ''}
                      {history.changePercent}%
                    </p>
                  ) : (
                    <p className="text-lg font-bold text-gray-500 mt-0.5">—</p>
                  )}
                </div>
              </div>

              {/* Price Trend Chart */}
              {history.points.length >= 2 ? (
                <div className="rounded-2xl bg-black/30 border border-white/5 p-4">
                  <p className="text-xs font-semibold text-gray-400 mb-3">
                    Unit Price Trend (₹ / {history.unitLabel})
                  </p>
                  <div className="h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={history.points}>
                        <defs>
                          <linearGradient id="pantryPriceGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                            <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <XAxis
                          dataKey="label"
                          stroke="#6b7280"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                        />
                        <YAxis
                          stroke="#6b7280"
                          fontSize={11}
                          tickLine={false}
                          axisLine={false}
                          tickFormatter={(v) => `₹${v}`}
                          width={48}
                        />
                        <Tooltip
                          contentStyle={{
                            backgroundColor: '#18181b',
                            border: '1px solid rgba(255,255,255,0.1)',
                            borderRadius: '12px',
                            fontSize: '12px',
                          }}
                          formatter={(val: unknown) => [
                            `₹${Math.round(Number(val))}/${history.unitLabel}`,
                            'Rate',
                          ]}
                        />
                        <Area
                          type="monotone"
                          dataKey="normalizedPrice"
                          stroke="#38bdf8"
                          strokeWidth={2}
                          fill="url(#pantryPriceGrad)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl bg-black/30 border border-white/5 p-5 text-center text-xs text-gray-400">
                  Add at least 2 priced purchases to unlock the unit price trend chart.
                </div>
              )}

              {/* Purchase History List */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  Purchase History ({history.purchaseCount})
                </h3>
                {history.points.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No priced purchase entries recorded yet for {item.canonicalName}.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {[...history.points].reverse().map((pt, i) => (
                      <div
                        key={`${pt.date}-${i}`}
                        className="flex items-center justify-between px-3 py-2 rounded-xl bg-black/30 border border-white/5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-gray-300 font-medium">{pt.label}</span>
                          {pt.quantity !== undefined && (
                            <span className="text-gray-500 font-mono">
                              {formatPantryQuantity(pt.quantity, pt.baseUnit)}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0 font-mono">
                          <span className="text-sky-300">
                            ₹{Math.round(pt.normalizedPrice)}/{history.unitLabel}
                          </span>
                          {pt.totalPrice !== undefined && pt.totalPrice > 0 && (
                            <span className="text-gray-400">{fmtINR(pt.totalPrice)}</span>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                {!item.avgReorderDays && (
                  <p className="text-[10px] text-gray-500">
                    * Using default category shelf life until 2+ purchase dates are logged.
                  </p>
                )}
              </div>
            </>
          ) : (
            /* Household Overview Mode */
            <>
              <div className="rounded-2xl bg-gradient-to-br from-sky-500/15 to-emerald-500/10 border border-white/10 p-4 flex items-center justify-between">
                <div>
                  <p className="text-xs text-gray-400">Tracked Grocery Spend (90d)</p>
                  <p className="text-2xl font-bold font-mono text-white mt-0.5">
                    {fmtINR(spendSummary.totalTrackedSpend)}
                  </p>
                </div>
                <BarChart3 className="w-8 h-8 text-sky-400/70" />
              </div>

              {/* Category Breakdown */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-gray-400">
                  By Pantry Category
                </h3>
                {spendSummary.categoryBreakdown.length === 0 ? (
                  <p className="text-xs text-gray-500">
                    No priced pantry purchases yet. Add prices via receipt import or manual add to see spend breakdowns.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {spendSummary.categoryBreakdown.map((row) => {
                      const meta = PANTRY_CATEGORY_META[row.category];
                      return (
                        <div key={row.category} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-white">
                              {row.label}{' '}
                              <span className="text-gray-500">({row.purchaseCount} buys)</span>
                            </span>
                            <span className="font-mono text-gray-300">
                              {row.totalSpent > 0 ? fmtINR(row.totalSpent) : '—'}
                              {row.sharePercent > 0 ? ` · ${row.sharePercent}%` : ''}
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${meta.dotClass}`}
                              style={{ width: `${Math.max(4, row.sharePercent)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Rising Price Alerts */}
              {spendSummary.risingPrices.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-rose-400 inline-flex items-center gap-1.5">
                    <Flame className="w-3.5 h-3.5" /> Rising Unit Prices
                  </h3>
                  <div className="space-y-1.5">
                    {spendSummary.risingPrices.map((h) => (
                      <button
                        key={h.item.id}
                        type="button"
                        onClick={() => onSelectItem?.(h.item)}
                        className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 hover:bg-rose-500/15 transition-colors text-left"
                      >
                        <div>
                          <p className="text-xs font-semibold text-white">
                            {h.item.canonicalName}
                          </p>
                          <p className="text-[11px] text-gray-400 font-mono">
                            {formatUnitPriceLabel(
                              h.item.lastUnitPrice,
                              h.item.baseUnit,
                            ) || `₹${Math.round(h.latestPrice ?? 0)}/${h.unitLabel}`}
                          </p>
                        </div>
                        <span className="text-xs font-bold font-mono text-rose-300">
                          +{h.changePercent}%
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Frequent Staples & Learned Cadence */}
              {spendSummary.frequentStaples.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-sky-400 inline-flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5" /> Learned Reorder Cadence
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    {spendSummary.frequentStaples.map((row) => (
                      <button
                        key={row.item.id}
                        type="button"
                        onClick={() => onSelectItem?.(row.item)}
                        className="p-3 rounded-xl bg-black/30 border border-white/5 hover:border-white/15 text-left transition-colors"
                      >
                        <p className="text-xs font-semibold text-white truncate">
                          {row.item.canonicalName}
                        </p>
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          {row.avgReorderDays
                            ? `Every ~${row.avgReorderDays} days`
                            : `${row.purchaseCount} buys logged`}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
