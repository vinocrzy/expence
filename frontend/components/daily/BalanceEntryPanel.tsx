'use client';

import { motion } from 'framer-motion';
import { Wallet, CreditCard, Equal, PiggyBank } from 'lucide-react';
import clsx from 'clsx';
import { fadeInUp, staggerContainer } from '@/lib/motion';
import { type TallyAccount, displayAmount, formatINR, parseAmount, roundMoney, balanceFromDisplay } from '@/lib/daily-tally';

interface BalanceEntryPanelProps {
  accounts: TallyAccount[];
  closingInputs: Record<string, string>;
  onChange: (accountId: string, value: string) => void;
}

function changeChip(acc: TallyAccount, change: number) {
  if (change === 0) return { text: 'No change', tone: 'neutral' as const };
  if (acc.kind === 'CARD') {
    return change < 0
      ? { text: `Spent ${formatINR(change)} on card`, tone: 'out' as const }
      : { text: `Outstanding down ${formatINR(change)}`, tone: 'in' as const };
  }
  return change < 0
    ? { text: `Spent ${formatINR(change)}`, tone: 'out' as const }
    : { text: `Gained ${formatINR(change)}`, tone: 'in' as const };
}

function AccountCard({ acc, value, onChange }: { acc: TallyAccount; value: string; onChange: (v: string) => void }) {
  const isCard = acc.kind === 'CARD';
  const shown = displayAmount(acc.kind, acc.balance);
  const entered = parseAmount(value);
  const change = entered === undefined ? undefined : roundMoney(balanceFromDisplay(acc.kind, entered) - acc.balance);
  const chip = change === undefined ? null : changeChip(acc, change);
  const Icon = isCard ? CreditCard : Wallet;

  return (
    <motion.div variants={fadeInUp} className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4">
      <div className="flex items-center gap-3 mb-3">
        <div
          className={clsx(
            'w-10 h-10 rounded-2xl flex items-center justify-center',
            isCard ? 'bg-gradient-to-br from-orange-500/20 to-rose-500/20 text-orange-300' : 'bg-gradient-to-br from-blue-500/20 to-purple-600/20 text-blue-300'
          )}
        >
          <Icon className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate flex items-center gap-1.5">
            {acc.name}
            {acc.isPiggyBank && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-pink-500/15 border border-pink-500/30 text-pink-300 text-[10px] font-semibold">
                <PiggyBank className="w-3 h-3" /> Piggy bank
              </span>
            )}
          </p>
          <p className="text-xs text-gray-500">
            {isCard ? 'Outstanding in app' : 'In app'}:{' '}
            <span className="font-mono">{shown < 0 ? '-' : ''}{formatINR(shown)}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange(String(roundMoney(shown)))}
          className="flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-white/5 border border-white/10 text-gray-300 hover:bg-white/10"
        >
          <Equal className="w-3.5 h-3.5" /> No change
        </button>
      </div>

      <div className="relative">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-mono">₹</span>
        <input
          type="text"
          inputMode="decimal"
          placeholder={isCard ? 'Current outstanding' : 'Closing balance'}
          aria-label={`${isCard ? 'Current outstanding' : 'Closing balance'} for ${acc.name}`}
          value={value}
          onChange={e => onChange(e.target.value)}
          className="w-full bg-white/5 border border-white/10 rounded-2xl pl-9 pr-4 py-3 text-xl font-mono text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/60"
        />
      </div>

      {chip && (
        <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-2">
          <span
            className={clsx(
              'inline-block px-3 py-1 rounded-full text-xs font-semibold font-mono',
              chip.tone === 'out' && 'bg-red-500/10 text-red-400',
              chip.tone === 'in' && 'bg-green-500/10 text-green-400',
              chip.tone === 'neutral' && 'bg-white/5 text-gray-400'
            )}
          >
            {chip.text}
          </span>
        </motion.div>
      )}
    </motion.div>
  );
}

export default function BalanceEntryPanel({ accounts, closingInputs, onChange }: BalanceEntryPanelProps) {
  if (accounts.length === 0) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-8 text-center text-gray-400">
        No accounts or credit cards yet. Add one to start tallying.
      </div>
    );
  }

  const groups = [
    { label: 'Bank & cash', items: accounts.filter(a => a.kind === 'ACCOUNT') },
    { label: 'Credit cards', items: accounts.filter(a => a.kind === 'CARD') },
  ].filter(g => g.items.length > 0);

  return (
    <motion.div variants={staggerContainer} initial="initial" animate="animate" className="space-y-3">
      {groups.map(g => (
        <div key={g.label} className="space-y-3">
          {groups.length > 1 && <p className="text-xs uppercase tracking-wider text-gray-500 px-1 pt-1">{g.label}</p>}
          {g.items.map(acc => (
            <AccountCard key={acc.id} acc={acc} value={closingInputs[acc.id] ?? ''} onChange={v => onChange(acc.id, v)} />
          ))}
        </div>
      ))}
    </motion.div>
  );
}
