'use client';

import { useState, useEffect } from 'react';
import { Sparkles, Loader2, ArrowRight, Cpu } from 'lucide-react';
import {
  getLoadedSmartAddWasm,
  loadSmartAddWasm,
  parseTransactionSmart,
  type ParseResult,
  type SmartAddContext,
} from '../lib/wasm/smart-add-wasm';

interface SmartTransactionInputProps {
  onParsed: (data: ParseResult) => void;
  categories: string[];
  accounts: string[];
  recentTransactions?: SmartAddContext['recentTransactions'];
}

export default function SmartTransactionInput({
  onParsed,
  categories,
  accounts,
  recentTransactions,
}: SmartTransactionInputProps) {
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [wasmReady, setWasmReady] = useState(() => Boolean(getLoadedSmartAddWasm()));

  useEffect(() => {
    let active = true;
    loadSmartAddWasm().then((mod) => {
      if (active) setWasmReady(Boolean(mod));
    });
    return () => {
      active = false;
    };
  }, []);

  const handleParse = async () => {
    if (!input.trim()) return;

    setLoading(true);
    setError('');

    try {
      const result = await parseTransactionSmart(input, {
        categories,
        accounts,
        recentTransactions,
      });
      if (result) {
        onParsed(result);
        setInput('');
      } else {
        setError('Could not extract details. Try adding an amount or category (e.g. "Spent 450 at Zepto").');
      }
    } catch {
      setError('Failed to parse transaction locally.');
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleParse();
    }
  };

  return (
    <div className="bg-gradient-to-br from-purple-900/20 to-blue-900/20 rounded-xl p-4 border border-white/10 mb-6">
      <div className="flex items-center justify-between gap-2 mb-2 text-purple-300">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4" />
          <span className="text-xs font-bold uppercase tracking-wider">Smart Add</span>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/5 border border-white/10 text-gray-300">
          <Cpu className="w-3 h-3 text-emerald-400" />
          {wasmReady ? 'Blood Wasm · Offline' : 'Local Parser · Offline'}
        </span>
      </div>

      <div className="relative">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="e.g. Spent 450 at Zepto on 1L milk, 12 eggs, and 1kg onion via HDFC yesterday"
          className="w-full bg-black/40 border border-white/10 rounded-xl p-3 pr-12 text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-purple-500/50 resize-none h-20"
        />

        <button
          type="button"
          onClick={handleParse}
          disabled={loading || !input.trim()}
          aria-label="Parse transaction"
          className="absolute bottom-2 right-2 p-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-all"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
        </button>
      </div>

      {error && (
        <p className="text-red-400 text-xs mt-2">{error}</p>
      )}

      <p className="text-gray-500 text-[10px] mt-2 text-right">
        100% on-device · Private &amp; instant ⚡
      </p>
    </div>
  );
}
