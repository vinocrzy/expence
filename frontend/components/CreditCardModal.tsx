'use client';

import { useState, useEffect } from 'react';
import { X, CreditCard as CardIcon, EyeOff } from 'lucide-react';
import type { CreditCard } from '@/lib/db-types';

interface CreditCardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: Partial<CreditCard>) => Promise<void>;
  initialData?: Partial<CreditCard> | null;
}

export default function CreditCardModal({ isOpen, onClose, onSubmit, initialData }: CreditCardModalProps) {
  const isEditing = Boolean(initialData?.id);

  const [name, setName] = useState('');
  const [issuer, setIssuer] = useState('');
  const [lastFourDigits, setLastFourDigits] = useState('');
  const [limit, setLimit] = useState('');
  const [billingDay, setBillingDay] = useState('1');
  const [dueDays, setDueDays] = useState('20');
  const [apr, setApr] = useState('');
  const [isIncognito, setIsIncognito] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;

    if (initialData) {
      setName(initialData.name || '');
      setIssuer(initialData.bankName || '');
      setLastFourDigits(initialData.lastFourDigits || '');
      setLimit(
        initialData.creditLimit !== undefined && initialData.creditLimit !== null
          ? String(initialData.creditLimit)
          : ''
      );
      setBillingDay(
        initialData.billingCycle !== undefined && initialData.billingCycle !== null
          ? String(initialData.billingCycle)
          : '1'
      );
      setDueDays(
        initialData.paymentDueDay !== undefined && initialData.paymentDueDay !== null
          ? String(initialData.paymentDueDay)
          : '20'
      );
      setApr(
        initialData.apr !== undefined && initialData.apr !== null
          ? String(initialData.apr)
          : ''
      );
      setIsIncognito(Boolean(initialData.isIncognito));
    } else {
      setName('');
      setIssuer('');
      setLastFourDigits('');
      setLimit('');
      setBillingDay('1');
      setDueDays('20');
      setApr('');
      setIsIncognito(false);
    }
    setError('');
  }, [initialData, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    const parsedLimit = parseFloat(limit);
    const parsedBillingDay = parseInt(billingDay, 10);
    const parsedDueDays = parseInt(dueDays, 10);
    const parsedApr = apr !== '' ? parseFloat(apr) : 0;

    if (Number.isNaN(parsedLimit) || parsedLimit < 0) {
      setError('Please enter a valid credit limit');
      setLoading(false);
      return;
    }

    try {
      await onSubmit({
        name: name.trim(),
        bankName: issuer.trim(),
        lastFourDigits: lastFourDigits.trim() || undefined,
        creditLimit: parsedLimit,
        billingCycle: Number.isNaN(parsedBillingDay) ? 1 : parsedBillingDay,
        paymentDueDay: Number.isNaN(parsedDueDays) ? 20 : parsedDueDays,
        apr: Number.isNaN(parsedApr) ? 0 : parsedApr,
        isIncognito,
      });
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(
        err.response?.data?.error ||
          err.message ||
          (isEditing ? 'Failed to update credit card' : 'Failed to create credit card')
      );
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="bg-[#1c1c1e] border border-white/10 rounded-3xl w-full max-w-lg shadow-2xl animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between p-6 border-b border-white/10">
          <h2 className="text-xl font-bold text-white flex items-center gap-2">
            <CardIcon className="h-5 w-5 text-blue-400" />
            {isEditing ? 'Edit Credit Card' : 'Add Credit Card'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-white transition-colors p-1 rounded-lg hover:bg-white/5"
            aria-label="Close modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {error && (
            <div className="p-3 bg-red-500/10 text-red-400 rounded-xl text-sm border border-red-500/20">
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-300">Card Name</label>
              <input
                type="text"
                value={name}
                onChange={e => setName(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500"
                required
                placeholder="e.g. HDFC Regalia"
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-300">Issuer / Bank</label>
              <input
                type="text"
                value={issuer}
                onChange={e => setIssuer(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500"
                placeholder="e.g. HDFC"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-2">
              <label className="text-sm font-medium text-gray-300">Credit Limit</label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">₹</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={limit}
                  onChange={e => setLimit(e.target.value)}
                  className="w-full bg-white/5 border border-white/10 rounded-xl pl-8 pr-4 py-2 text-white font-mono text-lg placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500"
                  required
                  placeholder="100000"
                />
              </div>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-300">Last 4 Digits</label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={lastFourDigits}
                onChange={e => setLastFourDigits(e.target.value.replace(/\D/g, '').slice(0, 4))}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white font-mono text-lg placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500"
                placeholder="1234"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-300">Statement Day</label>
              <input
                type="number"
                min="1"
                max="31"
                value={billingDay}
                onChange={e => setBillingDay(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500"
                required
              />
              <p className="text-[10px] text-gray-500">Day of month</p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-300">Pay Due Days</label>
              <input
                type="number"
                min="1"
                value={dueDays}
                onChange={e => setDueDays(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500"
                required
              />
              <p className="text-[10px] text-gray-500">After statement</p>
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium text-gray-300">APR (%)</label>
              <input
                type="number"
                min="0"
                step="0.1"
                value={apr}
                onChange={e => setApr(e.target.value)}
                className="w-full bg-white/5 border border-white/10 rounded-xl px-4 py-2 text-white font-mono placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500"
                placeholder="36"
              />
              <p className="text-[10px] text-gray-500">Annual Interest</p>
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer hover:bg-white/10 transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isIncognito ? 'bg-amber-500/20 text-amber-300' : 'bg-white/5 text-gray-400'}`}>
                <EyeOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-white">Incognito Card</div>
                <div className="text-xs text-gray-400">Hidden unless Incognito Mode is enabled in Settings</div>
              </div>
            </div>
            <input
              type="checkbox"
              checked={isIncognito}
              onChange={(e) => setIsIncognito(e.target.checked)}
              className="w-4 h-4 accent-purple-500 shrink-0 cursor-pointer"
            />
          </label>

          <div className="flex justify-end pt-4 gap-3">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-sm font-medium text-gray-300 hover:text-white hover:bg-white/10 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-5 py-2 rounded-xl text-sm font-bold text-white bg-gradient-to-r from-blue-500 to-purple-600 hover:from-blue-400 hover:to-purple-500 disabled:opacity-50 transition-all shadow-lg shadow-blue-500/20"
            >
              {loading
                ? (isEditing ? 'Saving...' : 'Adding...')
                : (isEditing ? 'Save Changes' : 'Add Card')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
