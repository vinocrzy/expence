'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CheckCircle, Link2, X } from 'lucide-react';
import type { RecurringTransaction, Transaction } from '@/lib/db-types';
import type { PaymentAccountOption } from '@/hooks/useSubscriptions';
import { findMatchingTransactions } from '@/lib/subscription-engine';
import Select from '@/components/ui/Select';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

interface Props {
  item: RecurringTransaction | null;
  paymentOptions: PaymentAccountOption[];
  transactions: Transaction[];
  onClose: () => void;
  onConfirmPay: (payload: {
    id: string;
    accountId: string;
    amount: number;
    date: string;
    note?: string;
  }) => Promise<void>;
  onLinkTransaction: (item: RecurringTransaction, tx: Transaction) => Promise<unknown>;
}

export default function PayAndReconcileModal({
  item,
  paymentOptions,
  transactions,
  onClose,
  onConfirmPay,
  onLinkTransaction,
}: Props) {
  const [accountId, setAccountId] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!item) return;
    setAccountId(item.accountId || paymentOptions[0]?.id || '');
    setAmount(String(item.amount ?? ''));
    setDate(new Date().toISOString().split('T')[0]);
    setNote('');
  }, [item, paymentOptions]);

  const matches = useMemo(() => {
    if (!item) return [];
    return findMatchingTransactions(item, transactions);
  }, [item, transactions]);

  if (!item) return null;

  const handlePay = async () => {
    if (!accountId) {
      alert('Please select an account or credit card.');
      return;
    }
    const parsedAmount = parseFloat(amount);
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      alert('Enter a valid amount.');
      return;
    }
    setSubmitting(true);
    try {
      await onConfirmPay({
        id: item.id,
        accountId,
        amount: parsedAmount,
        date: new Date(`${date}T12:00:00`).toISOString(),
        note: note.trim() || undefined,
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="w-full max-w-md bg-[#1c1c1e] rounded-3xl p-6 border border-white/10 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-white">Record Payment</h3>
            <p className="text-gray-400 text-xs mt-0.5">
              {item.name} · logs a transaction & advances the next renewal date
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-gray-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Auto-pay match suggestions */}
        {matches.length > 0 && (
          <div className="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/20 space-y-2">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-blue-300">
              <Link2 className="w-3.5 h-3.5" />
              Already paid? Link existing transaction
            </div>
            <div className="space-y-1.5">
              {matches.map((tx) => (
                <button
                  key={tx.id}
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    try {
                      await onLinkTransaction(item, tx);
                      onClose();
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/30 hover:bg-black/50 border border-white/5 text-left transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-white truncate">
                      {tx.description || item.name}
                    </p>
                    <p className="text-[10px] text-gray-400">
                      {new Date(tx.date).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })}
                    </p>
                  </div>
                  <span className="text-xs font-bold font-mono text-blue-300 shrink-0">
                    Link {fmtINR(tx.amount)}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                Actual Amount (₹)
              </label>
              <input
                type="number"
                step="0.01"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full bg-black/30 border border-white/10 rounded-2xl px-3.5 py-2.5 text-sm font-mono text-white focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
                Paid On
              </label>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full bg-black/30 border border-white/10 rounded-2xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
              {item.type === 'INCOME' ? 'Credit To Account' : 'Pay From Account / Card'}
            </label>
            <Select
              value={accountId}
              onChange={(val) => setAccountId(val)}
              placeholder="Select Account"
              options={[
                { value: '', label: 'Select Account' },
                ...paymentOptions.map((a) => ({
                  value: a.id,
                  label: `${a.name}${a.isCard ? ' · Card' : ''}`,
                })),
              ]}
              className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-2.5 text-white text-sm focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">
              Note (Optional)
            </label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Price hike, promo discount"
              className="w-full bg-black/30 border border-white/10 rounded-2xl px-3.5 py-2.5 text-sm text-white placeholder-gray-600 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-3 rounded-2xl bg-white/5 hover:bg-white/10 text-white text-sm font-semibold border border-white/10 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={handlePay}
            className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold shadow-lg transition-all active:scale-95 flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <CheckCircle className="w-4 h-4" />
            {submitting ? 'Saving...' : 'Mark Paid'}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
