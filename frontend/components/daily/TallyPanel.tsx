'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Trash2, Wand2, CheckCircle2, ArrowDownLeft, ArrowUpRight, ArrowRightLeft, Tag, X, CreditCard, Split, ChevronDown } from 'lucide-react';
import clsx from 'clsx';
import type { Category, Transaction, TransactionSplit } from '@/lib/db-types';
import ProgressRing from './ProgressRing';
import SplitTransactionForm from '../SplitTransactionForm';
import { usePiggyWithdrawalGuard } from '@/components/piggy/PiggyWithdrawalGuard';
import {
  buildDefaultSplitDescription,
  computeSplitSummary,
  createEmptySplit,
  getSplitCategoryLabel,
  getSplitPreviewLabel,
  normalizeSplits,
} from '@/lib/split-utils';
import {
  type AccountTally,
  type TallyAccount,
  type DraftTransaction,
  type DraftType,
  formatINR,
  isOverLogged,
  parseAmount,
  suggestFill,
} from '@/lib/daily-tally';

interface TallyPanelProps {
  accounts: TallyAccount[];
  tallies: AccountTally[];
  summary: { totalRemaining: number; totalToExplain: number; progress: number; allTallied: boolean };
  drafts: DraftTransaction[];
  categories: Category[];
  transactions?: Transaction[];
  activeAccountId: string;
  onActiveAccountChange: (id: string) => void;
  onAddDraft: (draft: Omit<DraftTransaction, 'id'>) => void;
  onUpdateDraft?: (id: string, draft: Omit<DraftTransaction, 'id'>) => void;
  onRemoveDraft: (id: string) => void;
  tagSuggestions: string[];
}

const TYPE_OPTIONS: { value: DraftType; label: string; icon: typeof ArrowUpRight }[] = [
  { value: 'EXPENSE', label: 'Expense', icon: ArrowUpRight },
  { value: 'INCOME', label: 'Income', icon: ArrowDownLeft },
  { value: 'TRANSFER', label: 'Transfer', icon: ArrowRightLeft },
];

export default function TallyPanel({
  accounts,
  tallies,
  summary,
  drafts,
  categories,
  transactions = [],
  activeAccountId,
  onActiveAccountChange,
  onAddDraft,
  onUpdateDraft,
  onRemoveDraft,
  tagSuggestions,
}: TallyPanelProps) {
  const [type, setType] = useState<DraftType>('EXPENSE');
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [description, setDescription] = useState('');
  const [transferAccountId, setTransferAccountId] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [error, setError] = useState('');
  // Smart split state
  const [isSplitMode, setIsSplitMode] = useState(false);
  const [splits, setSplits] = useState<TransactionSplit[]>([]);
  const [isSplitValid, setIsSplitValid] = useState(false);
  const [splitTotal, setSplitTotal] = useState(0);
  const [splitFormKey, setSplitFormKey] = useState(0);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [expandedDraftIds, setExpandedDraftIds] = useState<Set<string>>(new Set());
  const amountRef = useRef<HTMLInputElement>(null);
  const { confirmWithdrawal: confirmPiggyWithdrawal, guardElement: piggyGuardElement } = usePiggyWithdrawalGuard('tally');

  const accountMap = useMemo(() => Object.fromEntries(accounts.map(a => [a.id, a])), [accounts]);
  const activeTally = tallies.find(t => t.accountId === activeAccountId);
  const fill = activeTally ? suggestFill(activeTally.remaining) : null;
  const isCardActive = accountMap[activeAccountId]?.kind === 'CARD';
  // Set by "Log bill payment"; applied once the source account becomes active.
  const pendingPayment = useRef<{ cardId: string; amount: number } | null>(null);
  // Set when editing a draft belonging to another account so its type isn't clobbered.
  const preserveDraftOnSwitch = useRef(false);

  // Default the entry type to whichever direction closes the gap when switching accounts.
  useEffect(() => {
    if (preserveDraftOnSwitch.current) {
      preserveDraftOnSwitch.current = false;
      return;
    }
    const payment = pendingPayment.current;
    pendingPayment.current = null;
    if (payment) {
      setType('TRANSFER');
      setTransferAccountId(payment.cardId);
      setAmount(String(payment.amount));
      amountRef.current?.focus();
      return;
    }
    if (fill) setType(fill.type);
    else if (isCardActive) setType(prev => (prev === 'TRANSFER' ? 'EXPENSE' : prev));
    setTransferAccountId('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAccountId]);

  const visibleCategories = useMemo(
    () =>
      categories.filter(
        c => c.isActive !== false && (type === 'INCOME' ? c.type === 'INCOME' : c.type !== 'INCOME')
      ),
    [categories, type]
  );

  // Only accounts with a closing balance, so both sides of a transfer are reconciled.
  // Cards can receive a transfer (bill payment) but not send one.
  const transferTargets = isCardActive
    ? []
    : accounts.filter(a => a.id !== activeAccountId && tallies.some(t => t.accountId === a.id));

  // Bank accounts that could have paid the active card's bill.
  const paymentSources = accounts.filter(a => a.kind === 'ACCOUNT' && tallies.some(t => t.accountId === a.id));
  const showBillPaymentHint =
    isCardActive && activeTally && !activeTally.isTallied && activeTally.remaining > 0 && paymentSources.length > 0;

  const startBillPayment = (sourceId: string) => {
    if (!activeTally) return;
    pendingPayment.current = { cardId: activeAccountId, amount: activeTally.remaining };
    onActiveAccountChange(sourceId);
  };

  // A category picked for one type (e.g. Expense) shouldn't leak into another.
  useEffect(() => {
    setCategoryId('');
    if (type === 'TRANSFER') {
      setIsSplitMode(false);
      setEditingDraftId(null);
      setSplits([]);
    }
  }, [type]);

  const resetForm = () => {
    setAmount('');
    setDescription('');
    setCategoryId('');
    setTags([]);
    setTagInput('');
    setIsSplitMode(false);
    setSplits([]);
    setIsSplitValid(false);
    setSplitTotal(0);
    setEditingDraftId(null);
    setSplitFormKey((k) => k + 1);
    setError('');
  };

  const toggleSplitMode = () => {
    const next = !isSplitMode;
    setIsSplitMode(next);
    setError('');
    if (next) {
      const parsed = parseAmount(amount) ?? 0;
      if (categoryId && parsed > 0) {
        setSplits([createEmptySplit(parsed, categoryId, description.trim()), createEmptySplit()]);
      } else {
        setSplits([createEmptySplit(), createEmptySplit()]);
      }
      setSplitTotal(parsed);
      setSplitFormKey((k) => k + 1);
    } else {
      setEditingDraftId(null);
    }
  };

  const startSplitFromDraft = (draft: DraftTransaction) => {
    if (draft.type === 'TRANSFER') return;
    if (draft.accountId !== activeAccountId) {
      preserveDraftOnSwitch.current = true;
      onActiveAccountChange(draft.accountId);
    }
    setType(draft.type);
    setAmount(String(draft.amount));
    setDescription(draft.description || '');
    setTags(draft.tags || []);
    setTagInput('');
    setCategoryId('');
    setEditingDraftId(draft.id);
    setIsSplitMode(true);
    if (draft.isSplit && draft.splits && draft.splits.length > 0) {
      setSplits(draft.splits);
    } else if (draft.categoryId) {
      setSplits([
        createEmptySplit(draft.amount, draft.categoryId, draft.description || '', draft.subCategoryId),
        createEmptySplit(),
      ]);
    } else {
      setSplits([createEmptySplit(), createEmptySplit()]);
    }
    setSplitTotal(draft.amount);
    setSplitFormKey((k) => k + 1);
    setError('');
  };

  const toggleExpandDraft = (id: string) => {
    setExpandedDraftIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const addTag = (raw: string) => {
    const tag = raw.trim().replace(/,$/, '').trim();
    if (tag && !tags.includes(tag)) setTags(prev => [...prev, tag]);
    setTagInput('');
  };

  const filteredTagSuggestions = useMemo(() => {
    const q = tagInput.trim().toLowerCase();
    return tagSuggestions.filter(t => !tags.includes(t) && (!q || t.toLowerCase().includes(q))).slice(0, 8);
  }, [tagSuggestions, tags, tagInput]);

  const handleAdd = async () => {
    if (!activeAccountId) return setError('Pick an account first');

    const typedAmount = parseAmount(amount);
    const effectiveAmount = isSplitMode ? (typedAmount && typedAmount > 0 ? typedAmount : splitTotal) : typedAmount;

    if (effectiveAmount === undefined || effectiveAmount <= 0) {
      return setError('Enter an amount greater than 0');
    }
    if (type === 'TRANSFER' && !transferAccountId) return setError('Pick a destination account');

    let cleanedSplits: TransactionSplit[] | undefined;
    if (isSplitMode && type !== 'TRANSFER') {
      const splitCheck = computeSplitSummary(effectiveAmount, splits, { minSplits: 2 });
      if (!splitCheck.isValid) {
        return setError(splitCheck.errorMessage || 'Complete all split items to match the total');
      }
      cleanedSplits = normalizeSplits(splits);
    }

    // Include a tag that was typed but not yet committed with Enter.
    const pending = tagInput.trim();
    const finalTags = pending && !tags.includes(pending) ? [...tags, pending] : tags;

    const transferTarget = type === 'TRANSFER' ? accountMap[transferAccountId] : undefined;
    const defaultDescription = transferTarget?.kind === 'CARD'
      ? `Bill payment – ${transferTarget.name}`
      : cleanedSplits
      ? buildDefaultSplitDescription(cleanedSplits, categories)
      : undefined;

    if (!editingDraftId && !(await confirmPiggyWithdrawal({ accountId: activeAccountId, type, amount: effectiveAmount }))) return;

    const draftPayload: Omit<DraftTransaction, 'id'> = {
      accountId: activeAccountId,
      type,
      amount: effectiveAmount,
      categoryId: type === 'TRANSFER' || cleanedSplits ? undefined : categoryId || undefined,
      description: description.trim() || defaultDescription,
      transferAccountId: type === 'TRANSFER' ? transferAccountId : undefined,
      tags: finalTags.length > 0 ? finalTags : undefined,
      isSplit: Boolean(cleanedSplits),
      splits: cleanedSplits,
    };

    if (editingDraftId && onUpdateDraft) {
      onUpdateDraft(editingDraftId, draftPayload);
    } else {
      onAddDraft(draftPayload);
    }
    resetForm();
    amountRef.current?.focus();
  };

  const handleFill = () => {
    if (!fill) return;
    setType(fill.type);
    setAmount(String(fill.amount));
    amountRef.current?.focus();
  };

  const remainingLabel = (t: AccountTally) =>
    isOverLogged(t) ? `Over by ${formatINR(t.remaining)}` : `${formatINR(t.remaining)} to explain`;

  return (
    <div className="space-y-4">
      {/* Progress header */}
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 flex items-center gap-4">
        <ProgressRing progress={summary.progress} complete={summary.allTallied} size={80} stroke={7}>
          {summary.allTallied ? (
            <CheckCircle2 className="w-7 h-7 text-green-400" />
          ) : (
            <span className="text-xs font-mono text-gray-300">{Math.round(summary.progress * 100)}%</span>
          )}
        </ProgressRing>
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wider text-gray-500">
            {summary.allTallied ? 'All tallied' : 'Left to explain'}
          </p>
          <p className={clsx('text-2xl font-bold font-mono', summary.allTallied ? 'text-green-400' : 'text-white')}>
            {formatINR(summary.totalRemaining)}
          </p>
          <p className="text-xs text-gray-500 font-mono">of {formatINR(summary.totalToExplain)} total movement</p>
        </div>
      </div>

      {/* Account chips */}
      <div className="flex gap-2 overflow-x-auto scrollbar-hide -mx-1 px-1 py-1">
        {tallies.map(t => (
          <button
            key={t.accountId}
            type="button"
            onClick={() => onActiveAccountChange(t.accountId)}
            className={clsx(
              'flex-shrink-0 px-4 py-2 rounded-2xl border text-left transition-colors',
              t.accountId === activeAccountId
                ? 'bg-gradient-to-r from-blue-500/20 to-purple-600/20 border-blue-500/40'
                : 'bg-white/5 border-white/10 hover:bg-white/10'
            )}
          >
            <p className="text-sm font-semibold flex items-center gap-1.5">
              {accountMap[t.accountId]?.kind === 'CARD' && <CreditCard className="w-3.5 h-3.5 text-orange-300" />}
              {accountMap[t.accountId]?.name}
            </p>
            <p
              className={clsx(
                'text-xs font-mono',
                t.isTallied ? 'text-green-400' : isOverLogged(t) ? 'text-amber-400' : 'text-red-400'
              )}
            >
              {t.isTallied ? '✓ Tallied' : remainingLabel(t)}
            </p>
          </button>
        ))}
      </div>

      {/* Quick entry */}
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 space-y-3">
        {showBillPaymentHint && activeTally && (
          <div className="rounded-2xl bg-orange-500/10 border border-orange-500/20 p-3 text-xs text-orange-200 space-y-2">
            <p>
              Outstanding dropped by <span className="font-mono">{formatINR(activeTally.remaining)}</span>. Paid the bill? Log
              it from the bank account you paid with:
            </p>
            <div className="flex flex-wrap gap-2">
              {paymentSources.map(a => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => startBillPayment(a.id)}
                  className="px-3 py-1.5 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-100 font-medium hover:bg-orange-500/30"
                >
                  Paid from {a.name}
                </button>
              ))}
            </div>
            <p className="text-orange-200/60">For a refund or cashback, use Income instead.</p>
          </div>
        )}
        <div className="flex bg-white/5 rounded-2xl p-1 border border-white/10">
          {TYPE_OPTIONS.map(opt => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setType(opt.value)}
              disabled={opt.value === 'TRANSFER' && transferTargets.length === 0}
              className={clsx(
                'flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-sm font-medium transition-colors disabled:opacity-30',
                type === opt.value ? 'bg-white text-black' : 'text-gray-400 hover:text-white'
              )}
            >
              <opt.icon className="w-4 h-4" /> {opt.label}
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <div className="relative flex-1">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500 font-mono">₹</span>
            <input
              ref={amountRef}
              type="text"
              inputMode="decimal"
              placeholder="Amount"
              aria-label="Amount"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleAdd()}
              className="w-full bg-white/5 border border-white/10 rounded-2xl pl-9 pr-4 py-3 text-xl font-mono text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/60"
            />
          </div>
          {fill && (
            <button
              type="button"
              onClick={handleFill}
              title="Fill the remaining amount"
              className="flex items-center gap-1.5 px-3 rounded-2xl bg-white/5 border border-white/10 text-xs font-medium text-blue-300 hover:bg-white/10"
            >
              <Wand2 className="w-4 h-4" />
              <span className="font-mono">{formatINR(fill.amount)}</span>
            </button>
          )}
        </div>

        {type === 'TRANSFER' ? (
          <div className="flex flex-wrap gap-2">
            <span className="text-xs text-gray-500 w-full">To account or card</span>
            {transferTargets.map(a => (
              <button
                key={a.id}
                type="button"
                onClick={() => setTransferAccountId(a.id)}
                className={clsx(
                  'px-3 py-1.5 rounded-full text-xs font-medium border inline-flex items-center gap-1',
                  transferAccountId === a.id
                    ? 'bg-blue-500/20 border-blue-500/50 text-blue-200'
                    : 'bg-white/5 border-white/10 text-gray-400'
                )}
              >
                {a.kind === 'CARD' && <CreditCard className="w-3 h-3" />}
                {a.kind === 'CARD' ? `Pay ${a.name}` : a.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] uppercase tracking-wider text-gray-500">
                {isSplitMode
                  ? editingDraftId
                    ? 'Editing split draft'
                    : 'Split across categories'
                  : 'Category'}
              </span>
              <button
                type="button"
                onClick={toggleSplitMode}
                className={clsx(
                  'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-colors',
                  isSplitMode
                    ? 'bg-purple-500/20 border-purple-500/40 text-purple-200'
                    : 'bg-white/5 border-white/10 text-gray-400 hover:text-white hover:bg-white/10'
                )}
              >
                <Split className="w-3.5 h-3.5" />
                {isSplitMode ? 'Cancel split' : 'Split'}
              </button>
            </div>

            {isSplitMode ? (
              <div className="rounded-2xl bg-white/[0.02] border border-purple-500/20 p-3 space-y-2">
                <SplitTransactionForm
                  key={splitFormKey}
                  categories={visibleCategories}
                  currencySymbol="₹"
                  initialAmount={amount}
                  initialSplits={splits}
                  recentTransactions={transactions}
                  hideTotalInput
                  allowAutoTotal
                  compact
                  onValidationChange={(valid, total, newSplits) => {
                    setIsSplitValid(valid);
                    setSplitTotal(total);
                    setSplits(newSplits);
                  }}
                />
                {!parseAmount(amount) && splitTotal > 0 && (
                  <p className="text-[11px] text-purple-300/90 font-mono text-right">
                    Total auto-calculated: {formatINR(splitTotal)}
                  </p>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2 max-h-28 overflow-y-auto">
                {visibleCategories.map(c => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCategoryId(categoryId === c.id ? '' : c.id)}
                    className={clsx(
                      'px-3 py-1.5 rounded-full text-xs font-medium border transition-colors',
                      categoryId === c.id
                        ? 'bg-purple-500/20 border-purple-500/50 text-purple-200'
                        : 'bg-white/5 border-white/10 text-gray-400 hover:text-white'
                    )}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2 bg-white/5 border border-white/10 rounded-2xl px-3 py-2 focus-within:border-blue-500/60">
            <Tag className="w-4 h-4 text-teal-400 flex-shrink-0" />
            {tags.map(t => (
              <span
                key={t}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-teal-500/15 text-teal-300 text-xs font-medium border border-teal-500/20"
              >
                {t}
                <button type="button" onClick={() => setTags(prev => prev.filter(x => x !== t))} aria-label={`Remove tag ${t}`}>
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            <input
              type="text"
              placeholder={tags.length ? 'Add another tag' : 'Tags (optional) — press Enter'}
              aria-label="Tags"
              value={tagInput}
              onChange={e => setTagInput(e.target.value)}
              onKeyDown={e => {
                if ((e.key === 'Enter' || e.key === ',') && tagInput.trim()) {
                  e.preventDefault();
                  addTag(tagInput);
                } else if (e.key === 'Backspace' && !tagInput && tags.length) {
                  setTags(prev => prev.slice(0, -1));
                }
              }}
              className="flex-1 min-w-[8rem] bg-transparent text-sm text-white placeholder:text-gray-600 focus:outline-none py-1"
            />
          </div>
          {filteredTagSuggestions.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {filteredTagSuggestions.map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => addTag(t)}
                  className="px-2.5 py-1 rounded-full text-xs border border-teal-500/20 text-teal-400/80 bg-teal-500/5 hover:bg-teal-500/15"
                >
                  + {t}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            placeholder={isSplitMode ? 'Bill name (e.g. Supermarket, DMart)' : 'Note (optional)'}
            aria-label="Note"
            value={description}
            onChange={e => setDescription(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && !isSplitMode && handleAdd()}
            className="flex-1 bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/60"
          />
          <button
            type="button"
            onClick={handleAdd}
            aria-label={editingDraftId ? 'Update split draft' : isSplitMode ? 'Add split to tally' : 'Add to tally'}
            className={clsx(
              'rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 flex items-center justify-center gap-1.5 active:scale-95 transition-all',
              isSplitMode ? 'px-4 text-xs font-semibold whitespace-nowrap' : 'w-12'
            )}
          >
            {isSplitMode ? (
              <>
                <Split className="w-4 h-4" />
                {editingDraftId ? 'Update' : 'Add Split'}
              </>
            ) : (
              <Plus className="w-5 h-5" />
            )}
          </button>
        </div>
        {error && <p className="text-xs text-red-400">{error}</p>}
      </div>

      {/* Draft list */}
      <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4">
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs uppercase tracking-wider text-gray-500">Draft entries</p>
          <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-400">Not saved</span>
        </div>
        {drafts.length === 0 ? (
          <p className="text-sm text-gray-500 py-4 text-center">Add each spend above until the tally reaches ₹0.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            <AnimatePresence initial={false}>
              {drafts.map(d => {
                const cat = categories.find(c => c.id === d.categoryId);
                const sign = d.type === 'INCOME' ? '+' : d.type === 'EXPENSE' ? '-' : '';
                const isSplitDraft = Boolean(d.isSplit && d.splits && d.splits.length > 0);
                const isExpanded = expandedDraftIds.has(d.id);
                return (
                  <motion.li
                    key={d.id}
                    layout
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="py-2.5"
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={clsx('flex-1 min-w-0', isSplitDraft && 'cursor-pointer')}
                        onClick={() => isSplitDraft && toggleExpandDraft(d.id)}
                      >
                        <p className="text-sm truncate">
                          {d.description || cat?.name || (d.type === 'TRANSFER' ? 'Transfer' : isSplitDraft ? 'Split Transaction' : 'Uncategorised')}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 mt-0.5">
                          <span className="truncate">{accountMap[d.accountId]?.name}</span>
                          {d.type === 'TRANSFER' && (
                            <span className="truncate">→ {accountMap[d.transferAccountId || '']?.name ?? ''}</span>
                          )}
                          {!isSplitDraft && d.description && cat && <span>· {cat.name}</span>}
                          {isSplitDraft && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/15 text-purple-300 text-[10px] font-medium border border-purple-500/25">
                              <Split className="w-2.5 h-2.5" />
                              {getSplitPreviewLabel(d.splits, categories, 2)}
                              <ChevronDown className={clsx('w-3 h-3 transition-transform', isExpanded && 'rotate-180')} />
                            </span>
                          )}
                        </div>
                        {d.tags && d.tags.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {d.tags.map(t => (
                              <span key={t} className="px-2 py-0.5 rounded-full bg-teal-500/15 text-teal-300 text-[10px] border border-teal-500/20">
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <span
                        className={clsx(
                          'font-mono text-sm shrink-0',
                          d.type === 'INCOME' ? 'text-green-400' : d.type === 'EXPENSE' ? 'text-red-400' : 'text-blue-300'
                        )}
                      >
                        {sign}
                        {formatINR(d.amount)}
                      </span>
                      {d.type !== 'TRANSFER' && onUpdateDraft && (
                        <button
                          type="button"
                          onClick={() => startSplitFromDraft(d)}
                          title={isSplitDraft ? 'Edit split breakdown' : 'Split this entry across categories'}
                          aria-label={isSplitDraft ? 'Edit split breakdown' : 'Split entry'}
                          className={clsx(
                            'p-2 rounded-xl transition-colors',
                            isSplitDraft
                              ? 'text-purple-300 bg-purple-500/10 hover:bg-purple-500/20'
                              : 'text-gray-500 hover:text-purple-300 hover:bg-purple-500/10'
                          )}
                        >
                          <Split className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (editingDraftId === d.id) resetForm();
                          onRemoveDraft(d.id);
                        }}
                        aria-label="Remove entry"
                        className="p-2 rounded-xl text-gray-500 hover:text-red-400 hover:bg-white/5"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    {isSplitDraft && isExpanded && d.splits && (
                      <div className="mt-2 ml-2 pl-3 border-l-2 border-purple-500/30 space-y-1">
                        {d.splits.map((s) => {
                          const sCat = categories.find((c) => c.id === s.categoryId);
                          return (
                            <div key={s.id} className="flex items-center justify-between text-xs text-gray-400 gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: sCat?.color || '#71717a' }}
                                />
                                <span className="truncate text-gray-300">
                                  {getSplitCategoryLabel(s, categories)}
                                </span>
                                {s.note && (
                                  <span className="text-gray-500 italic truncate">· {s.note}</span>
                                )}
                              </div>
                              <span className="font-mono text-gray-300 shrink-0">
                                {formatINR(s.amount)}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
      {piggyGuardElement}
    </div>
  );
}
