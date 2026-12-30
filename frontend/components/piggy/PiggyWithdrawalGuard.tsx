'use client';

import { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { PiggyBank, TrendingDown, Target } from 'lucide-react';
import type { Account } from '@/lib/db-types';
import { accountService, transactionService, getHouseholdId } from '@/lib/localdb-services';
import { computePiggyStats, isPiggyWithdrawal, type PiggyStats, type PiggyTx } from '@/lib/piggy-bank';

const formatINR = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

type GuardContext = 'transaction' | 'tally';

interface PendingCheck {
  piggy: Account;
  amount: number;
  stats: PiggyStats;
  context: GuardContext;
  resolve: (ok: boolean) => void;
}

/**
 * Asks the user to confirm before money leaves their piggy bank account.
 * Usage: `if (!(await confirmWithdrawal(tx))) return;` and render `guardElement`.
 */
export function usePiggyWithdrawalGuard(context: GuardContext = 'transaction') {
  const [pending, setPending] = useState<PendingCheck | null>(null);
  const pendingRef = useRef<PendingCheck | null>(null);

  const confirmWithdrawal = useCallback(
    async (tx: Pick<PiggyTx, 'accountId' | 'type' | 'amount'>, previous?: Pick<PiggyTx, 'accountId' | 'type' | 'amount'>) => {
      try {
        const householdId = await getHouseholdId();
        const piggy = await accountService.getPiggyBank(householdId);
        if (!piggy || !isPiggyWithdrawal(tx, piggy.id)) return true;

        // On edit, only warn when the withdrawal is new or bigger than before.
        const prevAmount = previous && isPiggyWithdrawal(previous, piggy.id) ? previous.amount : 0;
        const extra = tx.amount - prevAmount;
        if (extra <= 0) return true;

        const txs = await transactionService.getAll(householdId, { includeIncognito: true });
        const stats = computePiggyStats(txs, piggy.id, piggy.piggyMonthlyGoal);
        return await new Promise<boolean>(resolve => {
          const check = { piggy, amount: extra, stats, context, resolve };
          pendingRef.current = check;
          setPending(check);
        });
      } catch (err) {
        console.error('Piggy bank check failed', err);
        return true; // Never block saving because the check itself failed.
      }
    },
    [context]
  );

  const settle = (ok: boolean) => {
    pendingRef.current?.resolve(ok);
    pendingRef.current = null;
    setPending(null);
  };

  const guardElement = <PiggyWithdrawalSheet pending={pending} onCancel={() => settle(false)} onConfirm={() => settle(true)} />;

  return { confirmWithdrawal, guardElement };
}

function PiggyWithdrawalSheet({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: PendingCheck | null;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const stats = pending?.stats;
  const after = stats ? stats.thisMonth.net - (pending?.amount ?? 0) : 0;
  const behindBy = stats ? Math.max(0, stats.lastMonth.net - after) : 0;
  const showBehind = !!stats && stats.lastMonth.net > 0 && behindBy > 0;
  const isTally = pending?.context === 'tally';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {pending && stats && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-black/70 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onCancel}
        >
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="piggy-warn-title"
            className="w-full md:max-w-md bg-[#1c1c1e] border border-white/10 rounded-t-3xl md:rounded-3xl p-6 pb-10 md:pb-6"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 300, damping: 30 }}
            onClick={e => e.stopPropagation()}
          >
            <div className="flex flex-col items-center text-center">
              <motion.div
                animate={{ rotate: [0, -8, 8, -8, 0] }}
                transition={{ duration: 0.6 }}
                className="w-16 h-16 rounded-3xl bg-gradient-to-br from-pink-500/20 to-purple-600/20 flex items-center justify-center text-pink-300"
              >
                <PiggyBank className="w-9 h-9" />
              </motion.div>
              <h2 id="piggy-warn-title" className="text-xl font-bold mt-3">
                {isTally ? 'Money left your piggy bank' : 'Dipping into your savings?'}
              </h2>
              <p className="text-sm text-gray-400 mt-1">
                <span className="font-mono text-white">{formatINR(pending.amount)}</span>{' '}
                {isTally ? 'came out of' : 'will come out of'}{' '}
                <span className="text-white font-medium">{pending.piggy.name}</span>, your piggy bank.
              </p>
            </div>

            <div className="mt-5 space-y-2 bg-white/5 border border-white/10 rounded-2xl p-4 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-400">Saved this month</span>
                <span className="font-mono">
                  {formatINR(stats.thisMonth.net)} <span className="text-gray-500">→</span>{' '}
                  <span className={after < 0 ? 'text-red-400' : 'text-white'}>
                    {after < 0 ? '-' : ''}
                    {formatINR(after)}
                  </span>
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-400">Last month</span>
                <span className="font-mono">{formatINR(stats.lastMonth.net)}</span>
              </div>
              {stats.goal && (
                <div className="flex justify-between">
                  <span className="text-gray-400 flex items-center gap-1">
                    <Target className="w-3.5 h-3.5" /> Goal
                  </span>
                  <span className="font-mono">
                    {Math.round((stats.goalProgress ?? 0) * 100)}% →{' '}
                    {Math.round(Math.max(0, Math.min(1, after / stats.goal)) * 100)}%
                  </span>
                </div>
              )}
              {showBehind && (
                <p className="text-amber-400 text-xs flex items-center gap-1.5 pt-1">
                  <TrendingDown className="w-3.5 h-3.5 flex-shrink-0" />
                  You&apos;ll be <span className="font-mono">{formatINR(behindBy)}</span> behind last month.
                  {stats.streak > 0 && ` Your ${stats.streak}-month streak is at risk.`}
                </p>
              )}
            </div>

            <p className="text-center text-sm text-pink-200/80 mt-4">
              {isTally ? 'Next time, try to keep your savings untouched 💪' : 'Could this come from another account instead?'}
            </p>

            <div className="flex gap-3 mt-5">
              <button
                type="button"
                onClick={onCancel}
                autoFocus
                className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 font-semibold"
              >
                {isTally ? 'Change entry' : 'Use another account'}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                className="flex-1 py-3 rounded-2xl bg-white/5 border border-white/10 text-gray-300 font-medium"
              >
                {isTally ? 'Yes, log it' : 'Withdraw anyway'}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
