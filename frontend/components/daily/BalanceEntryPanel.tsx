'use client';

import { motion } from 'framer-motion';
import { Wallet, Equal } from 'lucide-react';
import clsx from 'clsx';
import type { Account } from '@/lib/db-types';
import { fadeInUp, staggerContainer } from '@/lib/motion';
import { formatINR, parseAmount, roundMoney } from '@/lib/daily-tally';

interface BalanceEntryPanelProps {
  accounts: Account[];
  closingInputs: Record<string, string>;
  onChange: (accountId: string, value: string) => void;
}

export default function BalanceEntryPanel({ accounts, closingInputs, onChange }: BalanceEntryPanelProps) {
  if (accounts.length === 0) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-8 text-center text-gray-400">
        No accounts yet. Add an account to start tallying.
      </div>
    );
  }

  return (
    <motion.div variants={staggerContainer} initial="initial" animate="animate" className="space-y-3">
      {accounts.map(acc => {
        const appBalance = acc.balance || 0;
        const closing = parseAmount(closingInputs[acc.id] ?? '');
        const change = closing === undefined ? undefined : roundMoney(closing - appBalance);

        return (
          <motion.div
            key={acc.id}
            variants={fadeInUp}
            className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4"
          >
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-blue-500/20 to-purple-600/20 flex items-center justify-center text-blue-300">
                <Wallet className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold truncate">{acc.name}</p>
                <p className="text-xs text-gray-500">
                  In app: <span className="font-mono">{appBalance < 0 ? '-' : ''}{formatINR(appBalance)}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChange(acc.id, String(appBalance))}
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
                placeholder="Closing balance"
                aria-label={`Closing balance for ${acc.name}`}
                value={closingInputs[acc.id] ?? ''}
                onChange={e => onChange(acc.id, e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-2xl pl-9 pr-4 py-3 text-xl font-mono text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/60"
              />
            </div>

            {change !== undefined && (
              <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="mt-2">
                <span
                  className={clsx(
                    'inline-block px-3 py-1 rounded-full text-xs font-semibold font-mono',
                    change < 0 && 'bg-red-500/10 text-red-400',
                    change > 0 && 'bg-green-500/10 text-green-400',
                    change === 0 && 'bg-white/5 text-gray-400'
                  )}
                >
                  {change < 0 ? `Spent ${formatINR(change)}` : change > 0 ? `Gained ${formatINR(change)}` : 'No change'}
                </span>
              </motion.div>
            )}
          </motion.div>
        );
      })}
    </motion.div>
  );
}
