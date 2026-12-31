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
    <div className="bg-gradient-to-br from-purple-950/35 to-blue-950/30 rounded-2xl p-3.5 border border-white/10 space-y-2.5">
      <div className="flex items-center justify-between gap-2 text-purple-300">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5" />
          <span className="text-[11px] font-bold uppercase tracking-wider">Quick Phrase</span>
        </div>
        <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300/90">
          <Cpu className="w-3 h-3" />
          {wasmReady ? 'Blood Wasm · Offline' : 'Local · Offline'}
        </span>
      </div>

      <div className="relative">
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="e.g. Spent 450 at Zepto on 1L milk, 12 eggs via HDFC yesterday"
          className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2.5 pr-12 text-xs sm:text-sm text-white placeholder-gray-500 focus:outline-none focus:ring-1 focus:ring-purple-500/50 resize-none h-[68px]"
        />

        <button
          type="button"
          onClick={handleParse}
          disabled={loading || !input.trim()}
          aria-label="Parse transaction"
          className="absolute bottom-2 right-2 p-2 rounded-lg bg-purple-600 hover:bg-purple-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-all"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4" />}
        </button>
      </div>

      {error && (
        <p className="text-rose-300 text-[11px]">{error}</p>
      )}
    </div>
  );
}
