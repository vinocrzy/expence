'use client';

import { useState } from 'react';
import { RefreshCw } from 'lucide-react';

interface GoldRateFieldProps {
  value: string;
  onChange: (value: string) => void;
}

/** Manual 24K rate (INR/gram) input with an optional live-fetch helper. */
export default function GoldRateField({ value, onChange }: GoldRateFieldProps) {
  const [fetching, setFetching] = useState(false);
  const [message, setMessage] = useState('');

  const fetchLive = async () => {
    setFetching(true);
    setMessage('');
    try {
      const res = await fetch('/api/gold-rate', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not fetch the live rate');
      onChange(String(data.ratePerGram24K));
      setMessage('Indicative spot rate. Use your lender\u2019s quoted rate for exact values.');
    } catch (err: any) {
      setMessage(
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'You are offline. Enter the rate manually.'
          : err?.message || 'Could not fetch the live rate'
      );
    } finally {
      setFetching(false);
    }
  };

  return (
    <div className="space-y-2">
      <label className="text-sm font-medium text-gray-300">Gold Rate (₹ / gram, 24K)</label>
      <div className="flex gap-2">
        <div className="relative flex-1">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400">₹</span>
          <input
            type="number"
            step="0.01"
            min="0"
            value={value}
            onChange={e => onChange(e.target.value)}
            className="w-full bg-white/5 border border-white/10 rounded-2xl pl-8 pr-4 py-2 text-white font-mono"
            placeholder="e.g. 7500"
            required
          />
        </div>
        <button
          type="button"
          onClick={fetchLive}
          disabled={fetching}
          className="px-3 rounded-2xl bg-white/5 border border-white/10 text-gray-300 hover:text-white hover:bg-white/10 transition-colors flex items-center gap-2 text-sm disabled:opacity-50"
        >
          <RefreshCw className={`w-5 h-5 ${fetching ? 'animate-spin' : ''}`} strokeWidth={2} />
          <span className="hidden sm:inline">Live</span>
        </button>
      </div>
      {message && <p className="text-xs text-gray-500">{message}</p>}
    </div>
  );
}
