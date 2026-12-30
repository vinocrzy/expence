'use client';

import { useState, useEffect } from 'react';
import { X, EyeOff } from 'lucide-react';
import Select from './ui/Select';

interface AccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (data: any) => Promise<void>;
  initialData?: any;
}

export default function AccountModal({ isOpen, onClose, onSubmit, initialData }: AccountModalProps) {
  const [name, setName] = useState('');
  const [type, setType] = useState('BANK');
  const [balance, setBalance] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [isIncognito, setIsIncognito] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (initialData) {
      setName(initialData.name);
      setType(initialData.type);
      setBalance(initialData.balance.toString());
      setCurrency(initialData.currency);
      setIsIncognito(Boolean(initialData.isIncognito));
    } else {
      setName('');
      setType('BANK');
      setBalance('');
      setCurrency('INR');
      setIsIncognito(false);
      setError('');
    }
  }, [initialData, isOpen]);

  useEffect(() => {
    setError('');
  }, [isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await onSubmit({
        name,
        type,
        balance: balance ? parseFloat(balance) : 0,
        currency,
        isIncognito,
      });
      onClose();
    } catch (err: any) {
      console.error(err);
      setError(err.response?.data?.error || 'Failed to save account');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-gray-800 border border-gray-700 rounded-2xl w-full max-w-md shadow-xl animate-in fade-in zoom-in duration-200">
        <div className="flex items-center justify-between p-6 border-b border-gray-700/50">
          <h2 className="text-xl font-bold text-white">
            {initialData ? 'Edit Account' : 'Add New Account'}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-white transition-colors">
            <X className="h-5 w-5" />
          </button>
        </div>
        
        <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
                <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 rounded-lg text-sm">
                    {error}
                </div>
            )}

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-300">Account Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="block w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
              placeholder="e.g. Main Chase Checking"
              required
            />
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-300">Account Type</label>
            <Select
              value={type}
              onChange={(val) => setType(val)}
              searchable={false}
              options={[
                { value: 'BANK', label: 'Bank Account' },
                { value: 'CREDIT_CARD', label: 'Credit Card' },
                { value: 'CASH_RESERVE', label: 'Cash Reserve' },
                { value: 'INVESTMENT', label: 'Investment' },
                { value: 'LOAN', label: 'Loan' },
              ]}
              className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
                <label className="text-sm font-medium text-gray-300">Balance</label>
                <input
                type="number"
                step="0.01"
                value={balance}
                onChange={(e) => setBalance(e.target.value)}
                className="block w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded-xl text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
                placeholder="0.00"
                required
                />
            </div>
            <div className="space-y-2">
                <label className="text-sm font-medium text-gray-300">Currency</label>
                <Select
                  value={currency}
                  onChange={(val) => setCurrency(val)}
                  searchable={false}
                  options={[
                    { value: 'INR', label: 'INR (₹)' },
                    { value: 'USD', label: 'USD ($)' },
                    { value: 'EUR', label: 'EUR (€)' },
                    { value: 'GBP', label: 'GBP (£)' },
                  ]}
                  className="w-full px-4 py-2 bg-gray-900 border border-gray-700 rounded-xl text-white focus:outline-none focus:ring-2 focus:ring-purple-500/50 focus:border-purple-500"
                />
            </div>
          </div>

          <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer hover:bg-white/10 transition-colors">
            <div className="flex items-center gap-3 min-w-0">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isIncognito ? 'bg-amber-500/20 text-amber-300' : 'bg-white/5 text-gray-400'}`}>
                <EyeOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-white">Incognito Account</div>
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
              className="px-4 py-2 rounded-lg text-sm font-medium text-gray-300 hover:text-white hover:bg-gray-700 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-lg text-sm font-bold text-white bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 disabled:opacity-50 transition-all ml-auto"
            >
              {loading ? 'Saving...' : (initialData ? 'Save Changes' : 'Create Account')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
