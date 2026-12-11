'use client';

import { useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  PiggyBank,
  Plus,
  Flame,
  Target,
  Pencil,
  Check,
  X,
  Coins,
  TrendingUp,
  Trophy,
  Medal,
  ShieldCheck,
  Award,
  Crown,
  Sparkles,
} from 'lucide-react';
import { useAccounts, usePiggyBank, useTransactions } from '@/hooks/useLocalData';
import TransactionModal from '@/components/TransactionModal';

const formatINR = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

const BADGE_ICONS: Record<string, typeof Trophy> = {
  first_coin: Coins,
  beat_last: TrendingUp,
  saver_1k: Medal,
  saver_10k: Award,
  saver_50k: Crown,
  hands_off: ShieldCheck,
  goal_crusher: Target,
  streak_3: Flame,
  streak_6: Sparkles,
};

export default function PiggyBankCard() {
  const { piggy, stats, loading, setGoal } = usePiggyBank();
  const { accounts } = useAccounts();
  const { addTransaction } = useTransactions();
  const [addOpen, setAddOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState(false);
  const [goalInput, setGoalInput] = useState('');

  if (loading) {
    return <div className="h-64 rounded-3xl bg-[#1c1c1e]/80 border border-white/5 animate-pulse" />;
  }

  if (!piggy || !stats) {
    return (
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 flex items-center gap-4">
        <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-pink-500/20 to-purple-600/20 flex items-center justify-center text-pink-300 flex-shrink-0">
          <PiggyBank className="w-6 h-6" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="font-semibold text-white">Start a piggy bank</p>
          <p className="text-xs text-gray-400">Pick one bank account as your savings piggy and earn streaks and badges.</p>
        </div>
        <Link
          href="/accounts"
          className="px-3 py-2 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-xs font-semibold text-white flex-shrink-0"
        >
          Choose
        </Link>
      </div>
    );
  }

  const { thisMonth, lastMonth } = stats;
  const maxBar = Math.max(thisMonth.net, lastMonth.net, 1);
  const unlockedCount = stats.badges.filter(b => b.unlocked).length;

  const nudge = stats.beatingLastMonth
    ? `You're ${formatINR(stats.diff)} ahead of last month. Keep going!`
    : lastMonth.net > 0
      ? `Save more than ${formatINR(stats.toBeatLastMonth)} to beat last month.`
      : thisMonth.net > 0
        ? 'Great start! Every rupee counts.'
        : 'Move some money in today to start your streak.';

  const saveGoal = async () => {
    const value = Number(goalInput.replace(/[,₹\s]/g, ''));
    await setGoal(Number.isFinite(value) && value > 0 ? value : undefined);
    setEditingGoal(false);
  };

  return (
    <>
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 space-y-4 relative overflow-hidden">
      <div className="absolute -top-10 -right-10 w-36 h-36 bg-pink-500/10 rounded-full blur-3xl pointer-events-none" />

      {/* Header */}
      <div className="flex items-center gap-3 relative">
        <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-pink-500 to-purple-600 flex items-center justify-center text-white shadow-lg shadow-purple-900/30">
          <PiggyBank className="w-6 h-6" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-xs uppercase tracking-wider text-gray-500">Piggy bank</p>
          <p className="font-semibold text-white truncate">{piggy.name}</p>
        </div>
        <div className="text-right">
          <p className="text-[10px] uppercase tracking-wider text-gray-500">Balance</p>
          <p className="font-mono font-bold text-white">{formatINR(piggy.balance || 0)}</p>
        </div>
      </div>

      {/* This month vs last month */}
      <div className="space-y-2">
        {[
          { label: 'This month', value: thisMonth.net, highlight: true },
          { label: 'Last month', value: lastMonth.net, highlight: false },
        ].map(row => (
          <div key={row.label}>
            <div className="flex justify-between text-xs mb-1">
              <span className="text-gray-400">{row.label}</span>
              <span className={clsx('font-mono', row.value < 0 ? 'text-red-400' : row.highlight ? 'text-white' : 'text-gray-400')}>
                {row.value < 0 ? '-' : ''}
                {formatINR(row.value)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/5 overflow-hidden">
              <motion.div
                className={clsx(
                  'h-full rounded-full',
                  row.highlight
                    ? stats.beatingLastMonth
                      ? 'bg-gradient-to-r from-green-400 to-emerald-500'
                      : 'bg-gradient-to-r from-blue-500 to-purple-600'
                    : 'bg-white/20'
                )}
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(0, row.value / maxBar) * 100}%` }}
                transition={{ duration: 0.8 }}
              />
            </div>
          </div>
        ))}
        <p className={clsx('text-xs', stats.beatingLastMonth ? 'text-green-400' : 'text-pink-200/80')}>{nudge}</p>
      </div>

      {/* Goal */}
      <div className="bg-white/5 border border-white/10 rounded-2xl p-3">
        {editingGoal ? (
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-purple-300 flex-shrink-0" />
            <input
              autoFocus
              inputMode="numeric"
              aria-label="Monthly savings goal"
              placeholder="Monthly goal (₹)"
              value={goalInput}
              onChange={e => setGoalInput(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && saveGoal()}
              className="flex-1 min-w-0 bg-transparent font-mono text-sm text-white placeholder:text-gray-600 focus:outline-none"
            />
            <button type="button" onClick={saveGoal} aria-label="Save goal" className="p-1.5 rounded-xl text-green-400 hover:bg-white/5">
              <Check className="w-4 h-4" />
            </button>
            <button type="button" onClick={() => setEditingGoal(false)} aria-label="Cancel" className="p-1.5 rounded-xl text-gray-400 hover:bg-white/5">
              <X className="w-4 h-4" />
            </button>
          </div>
        ) : stats.goal ? (
          <div>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-gray-400 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-purple-300" /> Monthly goal
              </span>
              <span className="flex items-center gap-2">
                <span className="font-mono text-white">
                  {Math.round((stats.goalProgress ?? 0) * 100)}% of {formatINR(stats.goal)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setGoalInput(String(stats.goal));
                    setEditingGoal(true);
                  }}
                  aria-label="Edit goal"
                  className="text-gray-500 hover:text-white"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </span>
            </div>
            <div className="h-2 rounded-full bg-white/5 overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-purple-600"
                initial={{ width: 0 }}
                animate={{ width: `${(stats.goalProgress ?? 0) * 100}%` }}
                transition={{ duration: 0.8 }}
              />
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => {
              setGoalInput('');
              setEditingGoal(true);
            }}
            className="w-full flex items-center justify-center gap-1.5 text-xs text-purple-300 hover:text-purple-200"
          >
            <Target className="w-4 h-4" /> Set a monthly savings goal
          </button>
        )}
      </div>

      {/* Streak + badges */}
      <div className="flex items-center justify-between">
        <span
          className={clsx(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border',
            stats.streak > 0 || stats.beatingLastMonth
              ? 'bg-orange-500/15 border-orange-500/30 text-orange-300'
              : 'bg-white/5 border-white/10 text-gray-500'
          )}
        >
          <Flame className="w-3.5 h-3.5" />
          {stats.streak > 0
            ? `${stats.streak}-month streak${stats.beatingLastMonth ? ' + this month on track' : ''}`
            : stats.beatingLastMonth
              ? 'Streak starting this month'
              : 'No streak yet'}
        </span>
        <span className="text-xs text-gray-500 font-mono">
          {unlockedCount}/{stats.badges.length} badges
        </span>
      </div>

      <div className="grid grid-cols-9 gap-1.5">
        {stats.badges.map(b => {
          const Icon = BADGE_ICONS[b.id] ?? Trophy;
          return (
            <div
              key={b.id}
              title={`${b.label}: ${b.description}${b.unlocked ? ' ✓' : ' (locked)'}`}
              aria-label={`${b.label}${b.unlocked ? ', unlocked' : ', locked'}`}
              className={clsx(
                'aspect-square rounded-xl flex items-center justify-center border',
                b.unlocked
                  ? 'bg-amber-500/15 border-amber-500/30 text-amber-300'
                  : 'bg-white/5 border-white/5 text-gray-700'
              )}
            >
              <Icon className="w-4 h-4" />
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={() => setAddOpen(true)}
        className="w-full py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 font-semibold text-white flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
      >
        <Plus className="w-5 h-5" /> Add money to piggy
      </button>
    </div>

    {/* Outside the blurred card: backdrop-filter would trap the fixed overlay. */}
    <TransactionModal
      isOpen={addOpen}
      onClose={() => setAddOpen(false)}
      onSubmit={async data => {
        await addTransaction(data);
      }}
      accounts={accounts.filter(a => !a.isArchived)}
      initialType="TRANSFER"
      defaultTransferAccountId={piggy.id}
    />
    </>
  );
}
