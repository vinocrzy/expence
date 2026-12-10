'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Trash2, Wand2, CheckCircle2, ArrowDownLeft, ArrowUpRight, ArrowRightLeft, Tag, X } from 'lucide-react';
import clsx from 'clsx';
import type { Account, Category } from '@/lib/db-types';
import ProgressRing from './ProgressRing';
import {
  type AccountTally,
  type DraftTransaction,
  type DraftType,
  formatINR,
  isOverLogged,
  parseAmount,
  suggestFill,
} from '@/lib/daily-tally';

interface TallyPanelProps {
  accounts: Account[];
  tallies: AccountTally[];
  summary: { totalRemaining: number; totalToExplain: number; progress: number; allTallied: boolean };
  drafts: DraftTransaction[];
  categories: Category[];
  activeAccountId: string;
  onActiveAccountChange: (id: string) => void;
  onAddDraft: (draft: Omit<DraftTransaction, 'id'>) => void;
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
  activeAccountId,
  onActiveAccountChange,
  onAddDraft,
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
  const amountRef = useRef<HTMLInputElement>(null);

  const accountMap = useMemo(() => Object.fromEntries(accounts.map(a => [a.id, a])), [accounts]);
  const activeTally = tallies.find(t => t.accountId === activeAccountId);
  const fill = activeTally ? suggestFill(activeTally.remaining) : null;

  // Default the entry type to whichever direction closes the gap when switching accounts.
  useEffect(() => {
    if (fill) setType(fill.type);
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
  const transferTargets = accounts.filter(
    a => a.id !== activeAccountId && tallies.some(t => t.accountId === a.id)
  );

  // A category picked for one type (e.g. Expense) shouldn't leak into another.
  useEffect(() => {
    setCategoryId('');
  }, [type]);

  const addTag = (raw: string) => {
    const tag = raw.trim().replace(/,$/, '').trim();
    if (tag && !tags.includes(tag)) setTags(prev => [...prev, tag]);
    setTagInput('');
  };

  const filteredTagSuggestions = useMemo(() => {
    const q = tagInput.trim().toLowerCase();
    return tagSuggestions.filter(t => !tags.includes(t) && (!q || t.toLowerCase().includes(q))).slice(0, 8);
  }, [tagSuggestions, tags, tagInput]);

  const handleAdd = () => {
    const value = parseAmount(amount);
    if (!activeAccountId) return setError('Pick an account first');
    if (value === undefined || value <= 0) return setError('Enter an amount greater than 0');
    if (type === 'TRANSFER' && !transferAccountId) return setError('Pick a destination account');

    // Include a tag that was typed but not yet committed with Enter.
    const pending = tagInput.trim();
    const finalTags = pending && !tags.includes(pending) ? [...tags, pending] : tags;

    onAddDraft({
      accountId: activeAccountId,
      type,
      amount: value,
      categoryId: type === 'TRANSFER' ? undefined : categoryId || undefined,
      description: description.trim() || undefined,
      transferAccountId: type === 'TRANSFER' ? transferAccountId : undefined,
      tags: finalTags.length > 0 ? finalTags : undefined,
    });
    setAmount('');
    setDescription('');
    setCategoryId('');
    setTags([]);
    setTagInput('');
    setError('');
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
            <p className="text-sm font-semibold">{accountMap[t.accountId]?.name}</p>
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
            <span className="text-xs text-gray-500 w-full">To account</span>
            {transferTargets.map(a => (
              <button
                key={a.id}
                type="button"
                onClick={() => setTransferAccountId(a.id)}
                className={clsx(
                  'px-3 py-1.5 rounded-full text-xs font-medium border',
                  transferAccountId === a.id
                    ? 'bg-blue-500/20 border-blue-500/50 text-blue-200'
                    : 'bg-white/5 border-white/10 text-gray-400'
                )}
              >
                {a.name}
              </button>
            ))}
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
            placeholder="Note (optional)"
            aria-label="Note"
            value={description}
            onChange={e => setDescription(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleAdd()}
            className="flex-1 bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm text-white placeholder:text-gray-600 focus:outline-none focus:border-blue-500/60"
          />
          <button
            type="button"
            onClick={handleAdd}
            aria-label="Add to tally"
            className="w-12 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 flex items-center justify-center active:scale-95 transition-transform"
          >
            <Plus className="w-5 h-5" />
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
                return (
                  <motion.li
                    key={d.id}
                    layout
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="flex items-center gap-3 py-2.5"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-sm truncate">
                        {d.description || cat?.name || (d.type === 'TRANSFER' ? 'Transfer' : 'Uncategorised')}
                      </p>
                      <p className="text-xs text-gray-500 truncate">
                        {accountMap[d.accountId]?.name}
                        {d.type === 'TRANSFER' && ` → ${accountMap[d.transferAccountId || '']?.name ?? ''}`}
                        {d.description && cat ? ` · ${cat.name}` : ''}
                      </p>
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
                        'font-mono text-sm',
                        d.type === 'INCOME' ? 'text-green-400' : d.type === 'EXPENSE' ? 'text-red-400' : 'text-blue-300'
                      )}
                    >
                      {sign}
                      {formatINR(d.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveDraft(d.id)}
                      aria-label="Remove entry"
                      className="p-2 rounded-xl text-gray-500 hover:text-red-400 hover:bg-white/5"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </div>
    </div>
  );
}
