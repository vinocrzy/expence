'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import { ArrowLeft, ArrowRight, CalendarDays, CheckCircle2, Save } from 'lucide-react';
import clsx from 'clsx';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import BalanceEntryPanel from '@/components/daily/BalanceEntryPanel';
import TallyPanel from '@/components/daily/TallyPanel';
import ConfirmSaveSheet from '@/components/daily/ConfirmSaveSheet';
import { useAccounts, useCategories, useCreditCards, useTransactions } from '@/hooks/useLocalData';
import { fadeInUp } from '@/lib/motion';
import {
  type DraftTransaction,
  type TallyAccount,
  balanceFromDisplay,
  computeTally,
  formatINR,
  parseAmount,
  summarizeTally,
} from '@/lib/daily-tally';
import { normalizeSplits, validateSplitPayload } from '@/lib/split-utils';

const DESKTOP_QUERY = '(min-width: 1024px)';

function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia(DESKTOP_QUERY);
    const update = () => setIsDesktop(mql.matches);
    update();
    mql.addEventListener('change', update);
    return () => mql.removeEventListener('change', update);
  }, []);
  return isDesktop;
}

const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

export default function DailyTallyPage() {
  const isDesktop = useIsDesktop();
  const { accounts: allAccounts, loading: accLoading } = useAccounts();
  const { creditCards, loading: ccLoading } = useCreditCards();
  const { categories } = useCategories();
  const { transactions, addTransaction } = useTransactions();

  const accounts = useMemo<TallyAccount[]>(
    () => [
      ...allAccounts
        .filter(a => !a.isArchived)
        .map(a => ({ id: a.id, name: a.name, kind: 'ACCOUNT' as const, balance: a.balance || 0, isPiggyBank: a.isPiggyBank })),
      ...creditCards
        .filter(c => !c.isArchived)
        .map(c => ({
          id: c.id,
          name: [c.name || c.bankName || 'Credit Card', c.lastFourDigits && `••${c.lastFourDigits}`].filter(Boolean).join(' '),
          kind: 'CARD' as const,
          balance: balanceFromDisplay('CARD', Number(c.currentOutstanding || 0)),
        })),
    ],
    [allAccounts, creditCards]
  );
  const accountKinds = useMemo(() => Object.fromEntries(accounts.map(a => [a.id, a.kind])), [accounts]);

  const [date, setDate] = useState(todayLocal);
  const [closingInputs, setClosingInputs] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<DraftTransaction[]>([]);
  const [activeAccountId, setActiveAccountId] = useState('');
  const [mobileStep, setMobileStep] = useState<1 | 2>(1);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const closingBalances = useMemo(() => {
    const map: Record<string, number | undefined> = {};
    for (const [id, raw] of Object.entries(closingInputs)) {
      const value = parseAmount(raw);
      map[id] = value === undefined || !accountKinds[id] ? undefined : balanceFromDisplay(accountKinds[id], value);
    }
    return map;
  }, [closingInputs, accountKinds]);

  const tallies = useMemo(() => computeTally(accounts, closingBalances, drafts), [accounts, closingBalances, drafts]);
  const summary = useMemo(() => summarizeTally(tallies, drafts), [tallies, drafts]);

  // Existing tags plus tags used in today's drafts, most-used first.
  const tagSuggestions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of [...transactions, ...drafts]) {
      for (const tag of t.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([tag]) => tag);
  }, [transactions, drafts]);

  // Keep the active account valid; prefer the first one that still needs explaining.
  useEffect(() => {
    if (tallies.some(t => t.accountId === activeAccountId)) return;
    const next = tallies.find(t => !t.isTallied) ?? tallies[0];
    setActiveAccountId(next?.accountId ?? '');
  }, [tallies, activeAccountId]);

  // Prompt to save the moment the tally completes.
  const wasTallied = useRef(false);
  useEffect(() => {
    if (summary.allTallied && summary.hasDrafts && !wasTallied.current) setConfirmOpen(true);
    wasTallied.current = summary.allTallied && summary.hasDrafts;
  }, [summary.allTallied, summary.hasDrafts]);

  // Drafts live only in memory; warn before losing them.
  useEffect(() => {
    if (drafts.length === 0) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [drafts.length]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const handleClosingChange = useCallback((accountId: string, value: string) => {
    setClosingInputs(prev => ({ ...prev, [accountId]: value }));
  }, []);

  const handleAddDraft = useCallback((draft: Omit<DraftTransaction, 'id'>) => {
    setDrafts(prev => [...prev, { ...draft, id: newId() }]);
  }, []);

  const handleUpdateDraft = useCallback((id: string, draft: Omit<DraftTransaction, 'id'>) => {
    setDrafts(prev => prev.map(item => (item.id === id ? { ...draft, id } : item)));
  }, []);

  const handleRemoveDraft = useCallback((id: string) => {
    setDrafts(prev => prev.filter(d => d.id !== id));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    const isoDate = new Date(date).toISOString();
    const remaining = [...drafts];
    try {
      // Sequential: each create read-modify-writes the account balance doc.
      while (remaining.length > 0) {
        const d = remaining[0];
        const isSplit = Boolean(d.isSplit && d.splits && d.splits.length > 0);
        const normalizedSplits = isSplit ? normalizeSplits(d.splits!) : undefined;
        if (isSplit) {
          const check = validateSplitPayload(d.amount, normalizedSplits, { minSplits: 2 });
          if (!check.valid) {
            throw new Error(check.error || 'Invalid split transaction');
          }
        }
        await addTransaction({
          amount: d.amount,
          type: d.type,
          date: isoDate,
          accountId: d.accountId,
          categoryId: isSplit ? undefined : d.categoryId,
          subCategoryId: isSplit ? undefined : d.subCategoryId,
          description: d.description,
          transferAccountId: d.transferAccountId,
          tags: d.tags,
          isSplit: isSplit || undefined,
          splits: normalizedSplits,
        });
        remaining.shift();
      }
      const count = drafts.length;
      setDrafts([]);
      setClosingInputs({});
      setMobileStep(1);
      setConfirmOpen(false);
      setToast({ kind: 'success', text: `${count} transaction${count === 1 ? '' : 's'} saved` });
    } catch (err) {
      console.error('Failed to save tally', err);
      setDrafts(remaining);
      setConfirmOpen(false);
      setToast({
        kind: 'error',
        text: `Saved ${drafts.length - remaining.length} of ${drafts.length}. Remaining entries kept as drafts.`,
      });
    } finally {
      setSaving(false);
    }
  };

  const hasClosing = tallies.length > 0;
  const nothingToTally = hasClosing && summary.totalToExplain === 0;

  const totalsStrip = (
    <div className="flex items-center gap-6">
      {summary.totalReceived > 0 ? (
        <div>
          <p className="text-[10px] uppercase tracking-wider text-gray-500">Net received</p>
          <p className="font-mono font-bold text-green-400">{formatINR(summary.totalReceived)}</p>
        </div>
      ) : (
        <div>
          <p className="text-[10px] uppercase tracking-wider text-gray-500">Net spent</p>
          <p className="font-mono font-bold text-red-400">{formatINR(summary.totalSpent)}</p>
        </div>
      )}
      {summary.expensesLogged > 0 && (
        <div>
          <p className="text-[10px] uppercase tracking-wider text-gray-500">Expenses</p>
          <p className="font-mono font-bold text-white">{formatINR(summary.expensesLogged)}</p>
        </div>
      )}
    </div>
  );

  const dateField = (
    <label className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-2xl px-3 py-2 text-sm">
      <CalendarDays className="w-4 h-4 text-gray-400" />
      <input
        type="date"
        value={date}
        max={todayLocal()}
        onChange={e => setDate(e.target.value || todayLocal())}
        className="bg-transparent text-white focus:outline-none [color-scheme:dark]"
        aria-label="Tally date"
      />
    </label>
  );

  const tallyPanel = (
    <TallyPanel
      accounts={accounts}
      tallies={tallies}
      summary={summary}
      drafts={drafts}
      categories={categories}
      transactions={transactions}
      activeAccountId={activeAccountId}
      onActiveAccountChange={setActiveAccountId}
      onAddDraft={handleAddDraft}
      onUpdateDraft={handleUpdateDraft}
      onRemoveDraft={handleRemoveDraft}
      tagSuggestions={tagSuggestions}
    />
  );

  const emptyTallyState = (
    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-10 text-center text-gray-500">
      {nothingToTally ? (
        <>
          <CheckCircle2 className="w-10 h-10 text-green-400 mx-auto mb-3" />
          <p className="text-white font-semibold">All balances match the app</p>
          <p className="text-sm mt-1">Nothing to tally today.</p>
        </>
      ) : (
        <p>Enter a closing balance or card outstanding to start tallying.</p>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-56 lg:pb-32">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-4 pb-4">
        <NativeHeader title="Daily Tally" />

        <div className="flex items-center justify-between gap-3 mb-4">
          <div>
            <h1 className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-600 hidden md:block">
              Daily Tally
            </h1>
            <p className="text-sm text-gray-500 hidden md:block">Enter closing balances and card outstanding, then explain every rupee.</p>
          </div>
          {dateField}
        </div>

        {accLoading || ccLoading ? (
          <div className="flex justify-center p-12">
            <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-white" />
          </div>
        ) : isDesktop ? (
          /* ---------- Desktop: split view ---------- */
          <div className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-6 items-start">
            <section className="sticky top-20 space-y-3">
              <h2 className="text-xs uppercase tracking-wider text-gray-500">1 · Closing balances</h2>
              <div className="max-h-[calc(100vh-12rem)] overflow-y-auto pr-1 space-y-3">
                <BalanceEntryPanel accounts={accounts} closingInputs={closingInputs} onChange={handleClosingChange} />
              </div>
            </section>
            <section className="space-y-3">
              <h2 className="text-xs uppercase tracking-wider text-gray-500">2 · Tally transactions</h2>
              {hasClosing && !nothingToTally ? tallyPanel : emptyTallyState}
            </section>
          </div>
        ) : (
          /* ---------- Mobile: three-step flow ---------- */
          <>
            <div className="flex items-center gap-2 mb-4" aria-label="Progress">
              {['Balances', 'Tally', 'Save'].map((label, i) => {
                const stepNum = i + 1;
                const current = confirmOpen ? 3 : mobileStep;
                return (
                  <div key={label} className="flex-1">
                    <div
                      className={clsx(
                        'h-1 rounded-full',
                        stepNum <= current ? 'bg-gradient-to-r from-blue-500 to-purple-600' : 'bg-white/10'
                      )}
                    />
                    <p className={clsx('text-[10px] mt-1', stepNum === current ? 'text-white' : 'text-gray-500')}>
                      {stepNum}. {label}
                    </p>
                  </div>
                );
              })}
            </div>

            <AnimatePresence mode="wait">
              <motion.div key={mobileStep} variants={fadeInUp} initial="initial" animate="animate" exit="exit">
                {mobileStep === 1 ? (
                  <BalanceEntryPanel accounts={accounts} closingInputs={closingInputs} onChange={handleClosingChange} />
                ) : nothingToTally ? (
                  emptyTallyState
                ) : (
                  tallyPanel
                )}
              </motion.div>
            </AnimatePresence>
          </>
        )}
      </main>

      {/* Sticky action bar (sits above the mobile bottom nav) */}
      {!accLoading && !ccLoading && accounts.length > 0 && (
        <div className="fixed left-4 right-4 bottom-28 lg:bottom-6 z-40 lg:left-auto lg:right-8 lg:w-[min(56rem,calc(100%-4rem))]">
          <div className="bg-[#1c1c1e]/90 backdrop-blur-xl border border-white/10 rounded-3xl p-3 pl-5 flex items-center justify-between gap-3 shadow-2xl shadow-black/60">
            {totalsStrip}
            <div className="flex items-center gap-2">
              {!isDesktop && mobileStep === 2 && (
                <button
                  type="button"
                  onClick={() => setMobileStep(1)}
                  aria-label="Back to balances"
                  className="w-11 h-11 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
              )}
              {!isDesktop && mobileStep === 1 ? (
                <button
                  type="button"
                  disabled={!hasClosing}
                  onClick={() => setMobileStep(2)}
                  className="h-11 px-5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  Start tallying <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={drafts.length === 0 || saving}
                  onClick={() => setConfirmOpen(true)}
                  className="h-11 px-5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 font-semibold flex items-center gap-2 disabled:opacity-40"
                >
                  <Save className="w-4 h-4" /> Save
                  {drafts.length > 0 && <span className="font-mono text-xs opacity-80">({drafts.length})</span>}
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmSaveSheet
        open={confirmOpen}
        saving={saving}
        draftCount={drafts.length}
        splitItemCount={summary.splitItemCount}
        accountCount={new Set(drafts.flatMap(d => [d.accountId, d.transferAccountId].filter(Boolean))).size}
        totalSpent={summary.expensesLogged}
        unexplained={summary.totalRemaining}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleSave}
      />

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={clsx(
              'fixed top-4 left-1/2 -translate-x-1/2 z-[70] px-4 py-3 rounded-2xl border backdrop-blur-xl text-sm flex items-center gap-3',
              toast.kind === 'success'
                ? 'bg-green-500/15 border-green-500/30 text-green-300'
                : 'bg-red-500/15 border-red-500/30 text-red-300'
            )}
          >
            {toast.text}
            {toast.kind === 'success' && (
              <Link href="/transactions" className="underline font-medium">
                View
              </Link>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
