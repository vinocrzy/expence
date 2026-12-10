'use client';

import { useState } from 'react';
import { Coins, ShieldAlert, ShieldCheck, TrendingDown, ArrowDownToLine } from 'lucide-react';
import type { Loan } from '../lib/db-types';
import { getGoldSnapshot, simulateGoldPriceDrop, calculateGoldValue, getNextLedgerDue, isLedgerMode } from '../lib/loan-math';
import GoldRateField from './GoldRateField';

interface GoldLoanPanelProps {
  loan: Loan;
  onUpdateRate: (rate: number) => Promise<void>;
  onRelease: (itemIds: string[]) => Promise<void>;
  onDraw: (amount: number) => Promise<void>;
}

const fmt = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

const RISK_STYLE = {
  SAFE: { cls: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20', bar: 'from-emerald-500 to-blue-500', label: 'Safe' },
  WARNING: { cls: 'text-amber-400 bg-amber-500/10 border-amber-500/20', bar: 'from-amber-400 to-orange-500', label: 'Near LTV cap' },
  BREACH: { cls: 'text-red-400 bg-red-500/10 border-red-500/20', bar: 'from-red-500 to-orange-600', label: 'LTV cap breached' },
} as const;

export default function GoldLoanPanel({ loan, onUpdateRate, onRelease, onDraw }: GoldLoanPanelProps) {
  const gold = loan.goldDetails;
  const [rateInput, setRateInput] = useState('');
  const [showRate, setShowRate] = useState(false);
  const [drop, setDrop] = useState(10);
  const [selected, setSelected] = useState<string[]>([]);
  const [drawAmount, setDrawAmount] = useState('');
  const [busy, setBusy] = useState(false);

  if (!gold) return null;
  const snap = getGoldSnapshot(loan);
  if (!snap) return null;

  const active = loan.status !== 'CLOSED';
  const risk = active
    ? RISK_STYLE[snap.risk]
    : { cls: 'text-gray-400 bg-white/5 border-white/10', bar: 'from-gray-500 to-gray-600', label: 'Released' };
  const simulated = simulateGoldPriceDrop(loan, drop);
  const nextDue = isLedgerMode(loan.repaymentMode) ? getNextLedgerDue(loan) : null;
  const pledgedItems = gold.items.filter(i => !i.released);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err: any) {
      alert(err?.message || 'Something went wrong');
    } finally {
      setBusy(false);
    }
  };

  const ltvBar = Math.min(100, (snap.ltvPercent / Math.max(snap.ltvCapPercent, 1)) * 100);

  return (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-6 mb-8 space-y-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-bold text-white flex items-center gap-2">
          <Coins className="w-5 h-5 text-amber-400" strokeWidth={2} /> Gold Pledge
        </h3>
        <span className={`px-3 py-1 rounded-full text-xs font-bold border flex items-center gap-1 ${risk.cls}`}>
          {active && snap.risk === 'SAFE' ? <ShieldCheck className="w-4 h-4" strokeWidth={2} /> : <ShieldAlert className="w-4 h-4" strokeWidth={2} />}
          {risk.label}
        </span>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Stat label="Gold value" value={`₹ ${fmt(snap.pledgedValue)}`} sub={`@ ₹${fmt(gold.ratePerGram24K)}/g (24K)`} />
        <Stat label="Total due today" value={`₹ ${fmt(snap.totalDue)}`} sub={snap.accruedInterest > 0 ? `incl. ₹${fmt(snap.accruedInterest)} interest` : 'principal'} />
        <Stat label="Current LTV" value={`${snap.ltvPercent}%`} sub={`cap ${snap.ltvCapPercent}%`} />
        <Stat
          label="Auction-risk rate"
          value={`₹ ${fmt(snap.marginCallRate)}/g`}
          sub={snap.priceDropHeadroomPercent >= 0 ? `${snap.priceDropHeadroomPercent}% price fall headroom` : 'already below this rate'}
        />
      </div>

      <div>
        <div className="h-3 bg-white/5 rounded-full overflow-hidden border border-white/5">
          <div className={`h-full bg-gradient-to-r ${risk.bar}`} style={{ width: `${ltvBar}%` }} />
        </div>
        <div className="flex justify-between text-xs text-gray-500 mt-1">
          <span>0%</span>
          <span>LTV cap {snap.ltvCapPercent}%</span>
        </div>
      </div>

      {nextDue && (
        <div className={`rounded-2xl p-4 border flex items-center justify-between ${nextDue.overdue ? 'bg-red-500/10 border-red-500/20' : 'bg-white/5 border-white/5'}`}>
          <div>
            <div className="text-xs text-gray-500 uppercase font-bold tracking-wider">
              {nextDue.kind === 'INTEREST' ? 'Next interest due' : nextDue.kind === 'RENEWAL' ? 'Limit renewal / closure' : 'Maturity payment'}
              {nextDue.overdue && ' · OVERDUE'}
            </div>
            <div className="text-sm text-gray-300 mt-1">{new Date(nextDue.date).toLocaleDateString()}</div>
          </div>
          <div className="font-mono font-bold text-white text-lg">₹ {fmt(nextDue.amount)}</div>
        </div>
      )}

      <div className="space-y-2">
        <div className="text-sm font-medium text-gray-300">Pledged items</div>
        {gold.items.map(item => (
          <label key={item.id} className={`flex items-center justify-between p-3 rounded-2xl border text-sm ${item.released ? 'border-white/5 text-gray-600' : 'bg-white/5 border-white/5 text-gray-200'}`}>
            <span className="flex items-center gap-3">
              {active && !item.released && pledgedItems.length > 1 && (
                <input
                  type="checkbox"
                  checked={selected.includes(item.id)}
                  onChange={e => setSelected(prev => (e.target.checked ? [...prev, item.id] : prev.filter(id => id !== item.id)))}
                />
              )}
              {item.description || 'Gold item'}
              {item.released && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10">RELEASED</span>}
            </span>
            <span className="font-mono">
              {item.netWeightGrams}g · {item.karat}K · ₹{fmt(calculateGoldValue([item], gold.ratePerGram24K))}
            </span>
          </label>
        ))}
        {active && selected.length > 0 && (
          <button
            disabled={busy}
            onClick={() => run(async () => { await onRelease(selected); setSelected([]); })}
            className="px-4 py-2 rounded-2xl bg-white/5 border border-white/10 text-sm text-white hover:bg-white/10 disabled:opacity-50"
          >
            Release {selected.length} selected item{selected.length > 1 ? 's' : ''}
          </button>
        )}
      </div>

      {active && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white/5 border border-white/5 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-gray-300">Update gold rate</span>
              <span className="text-xs text-gray-500">Last: {new Date(gold.rateUpdatedAt).toLocaleDateString()}</span>
            </div>
            {showRate ? (
              <>
                <GoldRateField value={rateInput} onChange={setRateInput} />
                <button
                  disabled={busy || !(parseFloat(rateInput) > 0)}
                  onClick={() => run(async () => { await onUpdateRate(parseFloat(rateInput)); setShowRate(false); setRateInput(''); })}
                  className="w-full py-2 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold disabled:opacity-50"
                >
                  Save rate
                </button>
              </>
            ) : (
              <button
                onClick={() => { setRateInput(String(gold.ratePerGram24K)); setShowRate(true); }}
                className="w-full py-2 rounded-2xl bg-white/5 border border-white/10 text-sm text-white hover:bg-white/10"
              >
                Change rate
              </button>
            )}
          </div>

          <div className="bg-white/5 border border-white/5 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between text-sm">
              <span className="font-medium text-gray-300 flex items-center gap-2">
                <TrendingDown className="w-5 h-5 text-purple-400" strokeWidth={2} /> If gold falls
              </span>
              <span className="font-mono text-white">{drop}%</span>
            </div>
            <input type="range" min={0} max={50} value={drop} onChange={e => setDrop(parseInt(e.target.value))} className="w-full" />
            {simulated && (
              <div className="text-sm text-gray-400">
                LTV becomes <span className={`font-mono font-bold ${RISK_STYLE[simulated.risk].cls.split(' ')[0]}`}>{simulated.ltvPercent}%</span>
                {' '}(gold ₹{fmt(simulated.pledgedValue)})
              </div>
            )}
          </div>
        </div>
      )}

      {active && loan.repaymentMode === 'OVERDRAFT' && (
        <div className="bg-white/5 border border-white/5 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-gray-300 flex items-center gap-2">
              <ArrowDownToLine className="w-5 h-5 text-blue-400" strokeWidth={2} /> Draw more cash
            </span>
            <span className="text-xs text-gray-500">
              Available ₹{fmt(Math.max(0, Math.min(
                (gold.overdraftLimit ?? Infinity) - snap.principal,
                (snap.pledgedValue * snap.ltvCapPercent) / 100 - snap.totalDue
              )))} · limit ₹{fmt(gold.overdraftLimit ?? 0)}
            </span>
          </div>
          <div className="flex gap-2">
            <input
              type="number"
              min="0"
              value={drawAmount}
              onChange={e => setDrawAmount(e.target.value)}
              placeholder="Amount"
              className="flex-1 bg-white/5 border border-white/10 rounded-2xl px-4 py-2 text-white font-mono"
            />
            <button
              disabled={busy || !(parseFloat(drawAmount) > 0)}
              onClick={() => run(async () => { await onDraw(parseFloat(drawAmount)); setDrawAmount(''); })}
              className="px-5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold disabled:opacity-50"
            >
              Draw
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="bg-white/5 border border-white/5 rounded-2xl p-4">
      <div className="text-xs text-gray-500 mb-1">{label}</div>
      <div className="font-mono font-bold text-white text-lg">{value}</div>
      {sub && <div className="text-xs text-gray-500 mt-1">{sub}</div>}
    </div>
  );
}
