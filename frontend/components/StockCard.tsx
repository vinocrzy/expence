'use client';

import { useState } from 'react';
import {
  TrendingUp,
  TrendingDown,
  ChevronDown,
  Activity,
  Calendar,
  DollarSign,
  BarChart2,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Receipt,
  Coins,
  Layers,
} from 'lucide-react';
import type { Holding, MarketQuote } from '../lib/portfolio/types';
import { format } from 'date-fns';

interface StockCardProps {
  holding: Holding;
  quote?: MarketQuote | null;
  onClick?: () => void;
}

function fmt(n: number, maxDecimals = 2): string {
  return n.toLocaleString('en-IN', {
    minimumFractionDigits: maxDecimals === 2 ? 2 : 0,
    maximumFractionDigits: maxDecimals,
  });
}

export default function StockCard({ holding, quote, onClick }: StockCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);

  const {
    symbol,
    exchange,
    name,
    type,
    totalUnits,
    avgBuyPrice,
    currentPrice,
    previousClose,
    investedValue,
    chargesPaid,
    currentValue,
    unrealisedPnL,
    unrealisedPnLPercent,
    netUnrealisedPnL,
    dayChange,
    dayChangePercent,
    dayPnL,
    realisedPnLNet,
    dividendsReceived,
    xirr,
    stcgUnits,
    ltcgUnits,
    lots,
    hasLivePrice,
    priceSource,
    priceTimestamp,
  } = holding;

  const isProfit = unrealisedPnL >= 0;
  const resolvedDayChange = dayChange ?? quote?.change ?? null;
  const resolvedDayChangePct = dayChangePercent ?? quote?.changePercent ?? null;
  const isDayUp = (resolvedDayChange ?? 0) >= 0;
  const isDayPnLUp = dayPnL >= 0;

  const dayLow = quote?.dayLow && quote.dayLow > 0 ? quote.dayLow : null;
  const dayHigh = quote?.dayHigh && quote.dayHigh > 0 ? quote.dayHigh : null;
  const actualTimestamp = priceTimestamp ?? quote?.timestamp ?? quote?.lastUpdated ?? null;
  const timestampDate = actualTimestamp ? new Date(actualTimestamp) : null;
  const validTimestamp = timestampDate && !Number.isNaN(timestampDate.getTime()) ? timestampDate : null;

  return (
    <div
      className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl overflow-hidden transition cursor-pointer"
      onClick={onClick}
    >
      <div className="p-4 md:p-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-2 mb-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <h3 className="text-lg font-bold text-white">{symbol}</h3>
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-white/8 text-zinc-300 font-semibold">
                {exchange}
              </span>
              {(type === 'ETF' || quote?.type === 'ETF') && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-purple-500/20 text-purple-300 border border-purple-500/25 font-bold">
                  ETF
                </span>
              )}
              {resolvedDayChangePct !== null && (
                <span
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg text-xs font-semibold ${
                    isDayUp
                      ? 'bg-emerald-500/15 text-emerald-400'
                      : 'bg-rose-500/15 text-rose-400'
                  }`}
                >
                  {isDayUp ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />}
                  {isDayUp ? '+' : ''}
                  {resolvedDayChangePct.toFixed(2)}%
                </span>
              )}
              {!hasLivePrice && (
                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-lg text-[10px] font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/25">
                  <AlertTriangle className="h-2.5 w-2.5" />
                  Avg fallback
                </span>
              )}
            </div>
            {(name || quote?.name) && (
              <p className="text-xs text-zinc-500 truncate mt-0.5">{name ?? quote?.name}</p>
            )}
            <p className="text-xs text-zinc-400 mt-0.5">
              {totalUnits.toLocaleString('en-IN', { maximumFractionDigits: 4 })} shares · Avg ₹
              {fmt(avgBuyPrice)}
            </p>
          </div>

          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsExpanded(!isExpanded);
            }}
            aria-label="Toggle holding details"
            className={`p-2 bg-black/20 border border-white/10 rounded-xl transition ${
              isExpanded ? 'rotate-180' : ''
            }`}
          >
            <ChevronDown className="h-5 w-5 text-zinc-400" />
          </button>
        </div>

        {/* Current Price (LTP) + Day Change */}
        <div className="flex items-baseline justify-between gap-2 mb-4">
          <div className="flex items-baseline gap-2">
            <span className="text-2xl md:text-3xl font-bold text-white font-mono">
              ₹{fmt(currentPrice)}
            </span>
            <span className="text-xs text-zinc-500">
              LTP
              {previousClose !== null ? ` · Prev ₹${fmt(previousClose)}` : ''}
            </span>
          </div>
          {resolvedDayChange !== null && (
            <div className="text-right shrink-0">
              <span
                className={`text-sm font-semibold font-mono block ${
                  isDayUp ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isDayUp ? '+' : '-'}₹{fmt(Math.abs(resolvedDayChange))}
              </span>
              {hasLivePrice && Math.abs(dayPnL) > 0.01 && (
                <span
                  className={`text-[10px] font-mono ${
                    isDayPnLUp ? 'text-cyan-400' : 'text-rose-400'
                  }`}
                >
                  Today: {isDayPnLUp ? '+' : '-'}₹{fmt(Math.abs(dayPnL), 0)}
                </span>
              )}
            </div>
          )}
        </div>

        {/* Current Value + Unrealized P&L */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <p className="text-xs text-zinc-500 mb-1">Current Value</p>
            <p className="text-lg font-semibold text-white font-mono">₹{fmt(currentValue)}</p>
            <p className="text-[11px] text-zinc-500 font-mono mt-0.5">
              Inv ₹{fmt(investedValue, 0)}
            </p>
          </div>

          <div>
            <p className="text-xs text-zinc-500 mb-1">Unrealised P&L</p>
            <div className="flex items-center gap-1.5">
              {isProfit ? (
                <TrendingUp className="h-4 w-4 text-emerald-400 shrink-0" />
              ) : (
                <TrendingDown className="h-4 w-4 text-rose-400 shrink-0" />
              )}
              <span
                className={`text-lg font-semibold font-mono truncate ${
                  isProfit ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                {isProfit ? '+' : '-'}₹{fmt(Math.abs(unrealisedPnL))}
              </span>
            </div>
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <span className={`text-xs font-semibold ${isProfit ? 'text-emerald-400' : 'text-rose-400'}`}>
                {isProfit ? '+' : ''}
                {unrealisedPnLPercent.toFixed(2)}%
              </span>
              {xirr !== null && (
                <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-300 font-mono">
                  XIRR {xirr >= 0 ? '+' : ''}
                  {xirr.toFixed(1)}%
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Expanded FIFO Details */}
        {isExpanded && (
          <div
            className="mt-4 pt-4 border-t border-white/5 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Key Numbers Grid */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="flex items-start gap-2 bg-black/20 border border-white/5 rounded-2xl p-2.5">
                <DollarSign className="h-4 w-4 text-zinc-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-zinc-500">Avg. Buy (FIFO)</p>
                  <p className="text-white font-semibold font-mono">₹{fmt(avgBuyPrice)}</p>
                </div>
              </div>

              <div className="flex items-start gap-2 bg-black/20 border border-white/5 rounded-2xl p-2.5">
                <Activity className="h-4 w-4 text-zinc-500 mt-0.5 shrink-0" />
                <div>
                  <p className="text-zinc-500">Net P&L (after charges)</p>
                  <p
                    className={`font-semibold font-mono ${
                      netUnrealisedPnL >= 0 ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {netUnrealisedPnL >= 0 ? '+' : '-'}₹{fmt(Math.abs(netUnrealisedPnL))}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-2 bg-black/20 border border-white/5 rounded-2xl p-2.5">
                <Receipt className="h-4 w-4 text-amber-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-zinc-500">Open-lot Charges</p>
                  <p className="text-white font-semibold font-mono">₹{fmt(chargesPaid)}</p>
                </div>
              </div>

              <div className="flex items-start gap-2 bg-black/20 border border-white/5 rounded-2xl p-2.5">
                <Coins className="h-4 w-4 text-purple-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-zinc-500">Realised / Div</p>
                  <p className="text-white font-semibold font-mono">
                    {realisedPnLNet >= 0 ? '+' : '-'}₹{fmt(Math.abs(realisedPnLNet), 0)} / ₹
                    {fmt(dividendsReceived, 0)}
                  </p>
                </div>
              </div>
            </div>

            {/* STCG / LTCG Split */}
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] px-2.5 py-1 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-300 font-mono">
                STCG (≤1y): {stcgUnits.toLocaleString('en-IN', { maximumFractionDigits: 3 })} qty
              </span>
              <span className="text-[11px] px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-300 font-mono">
                LTCG (&gt;1y): {ltcgUnits.toLocaleString('en-IN', { maximumFractionDigits: 3 })} qty
              </span>
            </div>

            {/* Day Range */}
            {dayLow !== null && dayHigh !== null && (
              <div className="bg-black/20 border border-white/5 rounded-2xl p-2.5">
                <div className="flex items-center gap-1.5 mb-2">
                  <BarChart2 className="h-3.5 w-3.5 text-zinc-500" />
                  <p className="text-xs text-zinc-500">Day Range</p>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-rose-400 font-mono">₹{fmt(dayLow)}</span>
                  <div className="flex-1 h-1.5 bg-zinc-700 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-rose-500 to-emerald-500 rounded-full"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.max(
                            0,
                            ((currentPrice - dayLow) / Math.max(dayHigh - dayLow, 0.01)) * 100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <span className="text-emerald-400 font-mono">₹{fmt(dayHigh)}</span>
                </div>
              </div>
            )}

            {/* Open FIFO Tax Lots */}
            {lots && lots.length > 0 && (
              <div className="bg-black/20 border border-white/5 rounded-2xl p-3">
                <div className="flex items-center gap-1.5 mb-2">
                  <Layers className="h-3.5 w-3.5 text-blue-400" />
                  <p className="text-xs font-semibold text-zinc-300">
                    FIFO Lots ({lots.length})
                  </p>
                </div>
                <div className="space-y-1.5 max-h-40 overflow-y-auto">
                  {lots.map((lot, idx) => (
                    <div
                      key={`${lot.date}_${idx}`}
                      className="flex items-center justify-between text-[11px] bg-black/25 px-2.5 py-1.5 rounded-xl gap-2"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold text-[9px] shrink-0 ${
                            lot.term === 'LTCG'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {lot.term}
                        </span>
                        <span className="text-zinc-400 font-mono truncate">{lot.date}</span>
                        {lot.type !== 'BUY' && (
                          <span className="text-[9px] text-purple-300 uppercase">{lot.type}</span>
                        )}
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <span className="text-white">
                          {lot.quantity.toLocaleString('en-IN', { maximumFractionDigits: 3 })} @ ₹
                          {fmt(lot.price)}
                        </span>
                        <span className="text-zinc-500 ml-1.5">({lot.holdingDays}d)</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Real Quote Timestamp & Source */}
            <div className="flex items-center justify-between text-xs text-zinc-500 flex-wrap gap-1">
              <div className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                <span>
                  {validTimestamp
                    ? `Rate as of ${format(validTimestamp, 'MMM dd, yyyy h:mm a')}`
                    : 'No live market timestamp'}
                </span>
              </div>
              {priceSource && (
                <span className="px-2 py-0.5 rounded-md bg-white/5 text-[10px] font-mono uppercase text-zinc-400">
                  Source: {priceSource}
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Performance Bar */}
      <div className="h-1.5 bg-black/30">
        <div
          className={`h-full transition-all ${isProfit ? 'bg-emerald-500' : 'bg-rose-500'}`}
          style={{
            width: `${Math.min(Math.abs(unrealisedPnLPercent), 100)}%`,
          }}
        />
      </div>
    </div>
  );
}
