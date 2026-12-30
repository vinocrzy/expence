'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  X,
  TrendingUp,
  TrendingDown,
  Search,
  CheckCircle2,
  ChevronDown,
  Loader2,
  Gift,
  Scissors,
  Coins,
  PlusCircle,
  Receipt,
} from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import { addStockTransaction } from '../lib/portfolio/repository';
import { calculateIndianDeliveryCharges } from '../lib/portfolio/charges';
import type { TransactionType, Exchange } from '../lib/portfolio/types';
import { getHouseholdId } from '../lib/localdb-services';
import Select from './ui/Select';

interface Account {
  id: string;
  name: string;
  currency: string;
}

interface HoldingLike {
  symbol: string;
  exchange?: Exchange;
  name?: string;
  totalUnits: number;
  type?: 'STOCK' | 'ETF';
}

interface StockTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialType?: TransactionType;
  accounts: Account[];
  holdings?: HoldingLike[];
}

interface StockData {
  symbol: string;
  name: string;
  exchange: Exchange;
  type?: 'STOCK' | 'ETF';
  price?: number;
}

const FALLBACK_STOCKS: StockData[] = [
  { symbol: 'RELIANCE', name: 'Reliance Industries Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'TCS', name: 'Tata Consultancy Services Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'INFY', name: 'Infosys Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'HDFCBANK', name: 'HDFC Bank Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'ICICIBANK', name: 'ICICI Bank Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'HINDUNILVR', name: 'Hindustan Unilever Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'ITC', name: 'ITC Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'SBIN', name: 'State Bank of India', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'BHARTIARTL', name: 'Bharti Airtel Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'KOTAKBANK', name: 'Kotak Mahindra Bank Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'LT', name: 'Larsen & Toubro Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'AXISBANK', name: 'Axis Bank Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'WIPRO', name: 'Wipro Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'MARUTI', name: 'Maruti Suzuki India Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'BAJFINANCE', name: 'Bajaj Finance Ltd.', exchange: 'NSE', type: 'STOCK' },
  { symbol: 'NIFTYBEES', name: 'Nippon India ETF Nifty BeES', exchange: 'NSE', type: 'ETF' },
  { symbol: 'GOLDBEES', name: 'Nippon India ETF Gold BeES', exchange: 'NSE', type: 'ETF' },
];

const TYPE_META: Record<
  TransactionType,
  { label: string; short: string; icon: typeof TrendingUp; accent: string }
> = {
  BUY: { label: 'Buy Stock', short: 'Buy', icon: TrendingUp, accent: 'emerald' },
  SELL: { label: 'Sell Stock', short: 'Sell', icon: TrendingDown, accent: 'rose' },
  BONUS: { label: 'Bonus Shares', short: 'Bonus', icon: Gift, accent: 'purple' },
  SPLIT: { label: 'Stock Split', short: 'Split', icon: Scissors, accent: 'cyan' },
  DIVIDEND: { label: 'Dividend', short: 'Div', icon: Coins, accent: 'amber' },
  RIGHTS: { label: 'Rights Issue', short: 'Rights', icon: PlusCircle, accent: 'blue' },
};

function HighlightMatch({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-blue-500/30 text-white rounded px-0.5">
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  );
}

export default function StockTransactionModal({
  isOpen,
  onClose,
  onSuccess,
  initialType = 'BUY',
  accounts,
  holdings = [],
}: StockTransactionModalProps) {
  const [type, setType] = useState<TransactionType>(initialType);
  const [exchange, setExchange] = useState<Exchange>('NSE');

  const [selectedStock, setSelectedStock] = useState<StockData | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [symbolType, setSymbolType] = useState<'all' | 'STOCK' | 'ETF'>('all');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [customMode, setCustomMode] = useState(false);
  const [customSymbol, setCustomSymbol] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const [availableStocks, setAvailableStocks] = useState<StockData[]>(FALLBACK_STOCKS);
  const [loadingStocks, setLoadingStocks] = useState(true);

  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState('');
  const [autoCharges, setAutoCharges] = useState(true);
  const [manualCharges, setManualCharges] = useState('');
  const [showChargeDetails, setShowChargeDetails] = useState(false);

  // Corporate action fields
  const [ratioNumerator, setRatioNumerator] = useState('1');
  const [ratioDenominator, setRatioDenominator] = useState('1');
  const [dividendAmount, setDividendAmount] = useState('');

  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [accountId, setAccountId] = useState('');
  const [notes, setNotes] = useState('');
  const [linkToAccount, setLinkToAccount] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const searchRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const loadStocks = async () => {
      try {
        const response = await fetch('/api/portfolio/prices');
        if (!response.ok) throw new Error('Failed to fetch');
        const data = await response.json();
        if (data.quotes && typeof data.quotes === 'object') {
          const symbols: StockData[] = Object.values(data.quotes).map((q: unknown) => {
            const quote = q as {
              symbol: string;
              name?: string;
              exchange?: Exchange;
              type?: 'STOCK' | 'ETF';
              price?: number;
            };
            return {
              symbol: quote.symbol,
              name: quote.name ?? quote.symbol,
              exchange: quote.exchange === 'BSE' ? 'BSE' : 'NSE',
              type: (quote.type ?? 'STOCK') as 'STOCK' | 'ETF',
              price: quote.price,
            };
          });
          if (symbols.length > 0) setAvailableStocks(symbols);
        }
      } catch {
        // keep fallback
      } finally {
        setLoadingStocks(false);
      }
    };
    loadStocks();
  }, []);

  useEffect(() => {
    if (linkToAccount && accounts.length > 0 && !accountId) {
      setAccountId(accounts[0].id);
    }
  }, [linkToAccount, accounts, accountId]);

  useEffect(() => {
    if (isOpen) {
      setType(initialType);
      setExchange('NSE');
      setSelectedStock(null);
      setSearchQuery('');
      setDropdownOpen(false);
      setCustomMode(false);
      setCustomSymbol('');
      setQuantity('');
      setPrice('');
      setAutoCharges(true);
      setManualCharges('');
      setShowChargeDetails(false);
      setRatioNumerator(initialType === 'SPLIT' ? '2' : '1');
      setRatioDenominator('1');
      setDividendAmount('');
      setDate(new Date().toISOString().split('T')[0]);
      setNotes('');
      setError('');
      setLinkToAccount(false);
      setActiveIndex(0);
    }
  }, [isOpen, initialType]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const requiresHeldSymbol =
    type === 'SELL' || type === 'BONUS' || type === 'SPLIT' || type === 'DIVIDEND';

  const heldStocks: Array<StockData & { totalUnits: number }> = holdings
    .filter((h) => h.totalUnits > 0)
    .map((h) => {
      const hExch: Exchange = h.exchange === 'BSE' ? 'BSE' : 'NSE';
      const match = availableStocks.find(
        (s) => s.symbol === h.symbol && s.exchange === hExch
      ) ?? availableStocks.find((s) => s.symbol === h.symbol);
      return {
        symbol: h.symbol,
        name: h.name ?? match?.name ?? h.symbol,
        exchange: hExch,
        type: (h.type ?? match?.type ?? 'STOCK') as 'STOCK' | 'ETF',
        price: match?.price,
        totalUnits: h.totalUnits,
      };
    });

  const sourceStocks = requiresHeldSymbol ? heldStocks : availableStocks;

  const filteredStocks = sourceStocks
    .filter((s) => {
      if (!requiresHeldSymbol && symbolType !== 'all' && s.type !== symbolType) return false;
      const q = searchQuery.toLowerCase();
      return s.symbol.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
    })
    .slice(0, requiresHeldSymbol ? 50 : 40);

  const displayedDropdown = searchQuery
    ? filteredStocks
    : requiresHeldSymbol
      ? filteredStocks
      : filteredStocks.slice(0, 10);

  const selectedHolding = selectedStock
    ? heldStocks.find(
        (h) => h.symbol === selectedStock.symbol && h.exchange === selectedStock.exchange
      ) ?? heldStocks.find((h) => h.symbol === selectedStock.symbol)
    : undefined;

  const qtyNum = parseFloat(quantity) || 0;
  const priceNum = parseFloat(price) || 0;
  const isTrade = type === 'BUY' || type === 'SELL' || type === 'RIGHTS';
  const isCorpRatio = type === 'BONUS' || type === 'SPLIT';

  const estimatedBreakdown = useMemo(() => {
    if (!isTrade || qtyNum <= 0 || priceNum <= 0) return null;
    return calculateIndianDeliveryCharges(type, exchange, qtyNum, priceNum, {
      isEtf: selectedStock?.type === 'ETF',
    });
  }, [isTrade, type, exchange, qtyNum, priceNum, selectedStock]);

  const effectiveCharges = useMemo(() => {
    if (type === 'DIVIDEND') return Math.max(0, parseFloat(manualCharges) || 0);
    if (!isTrade) return 0;
    if (autoCharges) return estimatedBreakdown?.total ?? 0;
    return Math.max(0, parseFloat(manualCharges) || 0);
  }, [type, isTrade, autoCharges, estimatedBreakdown, manualCharges]);

  const turnover = qtyNum * priceNum;
  const netCashImpact =
    type === 'SELL' ? Math.max(0, turnover - effectiveCharges) : turnover + effectiveCharges;

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!dropdownOpen) {
        if (e.key === 'ArrowDown' || e.key === 'Enter') {
          setDropdownOpen(true);
          setActiveIndex(0);
        }
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((i) => Math.min(i + 1, displayedDropdown.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((i) => Math.max(i - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const item = displayedDropdown[activeIndex];
        if (item) {
          setSelectedStock(item);
          setExchange(item.exchange);
          setDropdownOpen(false);
          setSearchQuery('');
        }
      } else if (e.key === 'Escape') {
        setDropdownOpen(false);
      }
    },
    [dropdownOpen, displayedDropdown, activeIndex]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const finalSymbol = customMode
        ? customSymbol.trim().toUpperCase()
        : selectedStock?.symbol;
      if (!finalSymbol) throw new Error('Please select or enter a stock symbol');
      if (linkToAccount && !accountId) throw new Error('Please select an account');

      const householdId = await getHouseholdId();

      if (type === 'BONUS' || type === 'SPLIT') {
        const num = parseFloat(ratioNumerator);
        const den = parseFloat(ratioDenominator);
        if (isNaN(num) || num <= 0 || isNaN(den) || den <= 0) {
          throw new Error(`Please enter a valid ${type.toLowerCase()} ratio (e.g. 1 : 1)`);
        }
        await addStockTransaction({
          type,
          symbol: finalSymbol,
          exchange,
          quantity: 0,
          price: 0,
          ratioNumerator: num,
          ratioDenominator: den,
          date,
          householdId,
          notes: notes || `${type} ${num}:${den}`,
        });
      } else if (type === 'DIVIDEND') {
        const divAmt = parseFloat(dividendAmount) || 0;
        const perShare = parseFloat(price) || 0;
        if (divAmt <= 0 && perShare <= 0) {
          throw new Error('Enter dividend per share or total dividend amount');
        }
        await addStockTransaction({
          type: 'DIVIDEND',
          symbol: finalSymbol,
          exchange,
          quantity: selectedHolding?.totalUnits ?? 0,
          price: perShare,
          dividendAmount: divAmt > 0 ? divAmt : undefined,
          charges: effectiveCharges > 0 ? effectiveCharges : undefined,
          date,
          householdId,
          notes: notes || 'Dividend payout',
        });
      } else {
        if (isNaN(qtyNum) || qtyNum <= 0) throw new Error('Please enter a valid quantity');
        if (isNaN(priceNum) || priceNum < 0 || (type !== 'RIGHTS' && priceNum <= 0)) {
          throw new Error('Please enter a valid price');
        }
        if (type === 'SELL' && selectedHolding && qtyNum > selectedHolding.totalUnits + 1e-6) {
          throw new Error(
            `Cannot sell ${qtyNum} units. Only ${selectedHolding.totalUnits} available.`
          );
        }

        await addStockTransaction({
          type,
          symbol: finalSymbol,
          exchange,
          quantity: qtyNum,
          price: priceNum,
          charges: effectiveCharges,
          chargeBreakdown: autoCharges && estimatedBreakdown ? estimatedBreakdown : undefined,
          chargesMode: autoCharges ? 'AUTO' : 'MANUAL',
          date,
          householdId,
          notes: notes || undefined,
        });
      }

      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add transaction');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (requiresHeldSymbol && selectedStock) {
      const stillHeld = heldStocks.some((h) => h.symbol === selectedStock.symbol);
      if (!stillHeld) {
        setSelectedStock(null);
        setSearchQuery('');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  const meta = TYPE_META[type];
  const HeaderIcon = meta.icon;

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />

          <motion.div
            className="relative bg-[#1c1c1e]/98 backdrop-blur-2xl w-full sm:max-w-lg sm:rounded-3xl rounded-t-3xl max-h-[94vh] flex flex-col shadow-2xl border border-white/8 overflow-hidden"
            initial={{ y: 56, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 64, opacity: 0, scale: 0.985 }}
            transition={{ type: 'spring', stiffness: 300, damping: 30, mass: 0.85 }}
          >
            {/* Drag handle */}
            <div className="sm:hidden flex justify-center pt-3 pb-1 shrink-0">
              <div className="h-1 w-10 bg-white/20 rounded-full" />
            </div>

            {/* Header */}
            <div className="shrink-0 border-b border-white/5 px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-9 w-9 rounded-2xl bg-white/8 border border-white/10 flex items-center justify-center">
                  <HeaderIcon className="h-5 w-5 text-blue-400" />
                </div>
                <h2 className="text-lg font-bold text-white">{meta.label}</h2>
              </div>
              <button
                onClick={onClose}
                className="text-zinc-400 hover:text-white p-2 hover:bg-white/8 border border-white/5 rounded-xl transition"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable body */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
              <form onSubmit={handleSubmit} className="p-5 space-y-4">
                {/* Transaction Type Pills */}
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 p-1 bg-black/30 border border-white/8 rounded-2xl">
                  {(['BUY', 'SELL', 'BONUS', 'SPLIT', 'DIVIDEND', 'RIGHTS'] as TransactionType[]).map(
                    (t) => {
                      const active = type === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setType(t);
                            if (t === 'SPLIT') {
                              setRatioNumerator('2');
                              setRatioDenominator('1');
                            } else if (t === 'BONUS') {
                              setRatioNumerator('1');
                              setRatioDenominator('1');
                            }
                          }}
                          className={`py-2 rounded-xl font-semibold text-xs transition ${
                            active
                              ? t === 'SELL'
                                ? 'bg-rose-500/25 border border-rose-500/35 text-rose-200'
                                : t === 'BONUS' || t === 'SPLIT' || t === 'DIVIDEND'
                                  ? 'bg-purple-500/25 border border-purple-500/35 text-purple-200'
                                  : 'bg-gradient-to-br from-blue-500 to-purple-600 text-white shadow'
                              : 'text-zinc-500 hover:text-zinc-300'
                          }`}
                        >
                          {TYPE_META[t].short}
                        </button>
                      );
                    }
                  )}
                </div>

                {/* Exchange Selector */}
                <div className="flex items-center justify-between gap-3">
                  <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                    Exchange
                  </label>
                  <div className="flex gap-1.5 bg-black/30 border border-white/8 p-1 rounded-xl">
                    {(['NSE', 'BSE'] as Exchange[]).map((ex) => (
                      <button
                        key={ex}
                        type="button"
                        onClick={() => setExchange(ex)}
                        className={`px-3.5 py-1 rounded-lg text-xs font-bold transition ${
                          exchange === ex
                            ? 'bg-blue-600 text-white'
                            : 'text-zinc-500 hover:text-zinc-300'
                        }`}
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Symbol Picker */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-semibold text-zinc-200">
                      Stock / ETF Symbol *
                    </label>
                    {!requiresHeldSymbol && (
                      <button
                        type="button"
                        onClick={() => {
                          setCustomMode((v) => !v);
                          setSelectedStock(null);
                          setSearchQuery('');
                          setCustomSymbol('');
                        }}
                        className="text-xs text-blue-400 hover:text-blue-300 transition"
                      >
                        {customMode ? '← Search list' : '+ Custom symbol'}
                      </button>
                    )}
                  </div>

                  {customMode ? (
                    <input
                      type="text"
                      value={customSymbol}
                      onChange={(e) => setCustomSymbol(e.target.value.toUpperCase())}
                      placeholder="e.g., RELIANCE"
                      autoFocus
                      className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white font-mono placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  ) : (
                    <>
                      {!requiresHeldSymbol && (
                        <div className="flex items-center gap-1.5 mb-2">
                          {(['all', 'STOCK', 'ETF'] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              onClick={() => {
                                setSymbolType(t);
                                setActiveIndex(0);
                              }}
                              className={`px-3 py-1 rounded-xl text-xs font-semibold transition ${
                                symbolType === t
                                  ? 'bg-blue-600 text-white'
                                  : 'bg-black/30 border border-white/8 text-zinc-500 hover:text-zinc-300'
                              }`}
                            >
                              {t === 'all' ? 'All' : t === 'STOCK' ? 'Stocks' : 'ETFs'}
                            </button>
                          ))}
                          <span className="ml-auto text-xs text-zinc-600">
                            {loadingStocks
                              ? '…'
                              : `${availableStocks.filter((s) => symbolType === 'all' || s.type === symbolType).length} symbols`}
                          </span>
                        </div>
                      )}

                      {selectedStock ? (
                        <div className="flex items-center gap-3 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/25">
                          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-white font-bold text-sm">
                                {selectedStock.symbol}
                              </span>
                              <span className="text-[10px] px-1.5 py-0.5 bg-white/10 text-zinc-300 rounded font-semibold">
                                {exchange}
                              </span>
                              {selectedHolding && (
                                <span className="text-[10px] px-1.5 py-0.5 bg-blue-500/20 text-blue-300 rounded font-semibold">
                                  Held: {selectedHolding.totalUnits}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-zinc-400 truncate mt-0.5">
                              {selectedStock.name}
                            </p>
                          </div>
                          {selectedStock.price && selectedStock.price > 0 && isTrade && (
                            <button
                              type="button"
                              onClick={() => setPrice(selectedStock.price!.toFixed(2))}
                              className="text-[11px] px-2 py-1 rounded-lg bg-blue-500/20 text-blue-300 border border-blue-500/30 font-mono shrink-0 hover:bg-blue-500/30"
                            >
                              LTP ₹{selectedStock.price.toFixed(2)}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedStock(null);
                              setSearchQuery('');
                              setTimeout(() => searchRef.current?.focus(), 50);
                            }}
                            className="p-1.5 rounded-xl hover:bg-white/8 text-zinc-400 hover:text-white transition shrink-0"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="relative" ref={dropdownRef}>
                          <div className="relative">
                            {loadingStocks ? (
                              <Loader2 className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500 animate-spin" />
                            ) : (
                              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                            )}
                            <input
                              ref={searchRef}
                              type="text"
                              value={searchQuery}
                              onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setDropdownOpen(true);
                                setActiveIndex(0);
                              }}
                              onFocus={() => setDropdownOpen(true)}
                              onKeyDown={handleKeyDown}
                              placeholder={
                                requiresHeldSymbol
                                  ? heldStocks.length === 0
                                    ? 'No holdings available'
                                    : 'Search your holdings…'
                                  : loadingStocks
                                    ? 'Loading symbols…'
                                    : 'Search symbol or company name…'
                              }
                              className="w-full bg-black/30 border border-white/10 rounded-2xl pl-10 pr-9 py-3 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <ChevronDown
                              className={`absolute right-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500 transition ${
                                dropdownOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </div>

                          <AnimatePresence>
                            {dropdownOpen && (
                              <motion.div
                                className="absolute z-50 left-0 right-0 mt-1 bg-[#2c2c2e] border border-white/10 rounded-2xl overflow-hidden shadow-2xl"
                                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: -4, scale: 0.98 }}
                                transition={{ duration: 0.12 }}
                              >
                                <div className="max-h-52 overflow-y-auto overscroll-contain">
                                  {displayedDropdown.length === 0 ? (
                                    <div className="px-4 py-6 text-center text-sm text-zinc-500">
                                      {searchQuery
                                        ? `No results for "${searchQuery}"`
                                        : 'No symbols available'}
                                    </div>
                                  ) : (
                                    displayedDropdown.map((stock, idx) => (
                                      <button
                                        key={`${stock.exchange}_${stock.symbol}`}
                                        type="button"
                                        onMouseEnter={() => setActiveIndex(idx)}
                                        onMouseDown={(e) => {
                                          e.preventDefault();
                                          setSelectedStock(stock);
                                          setExchange(stock.exchange);
                                          setDropdownOpen(false);
                                          setSearchQuery('');
                                        }}
                                        className={`w-full text-left px-4 py-2.5 flex items-center gap-3 border-b border-white/5 last:border-0 transition ${
                                          idx === activeIndex ? 'bg-blue-600/20' : 'hover:bg-white/5'
                                        }`}
                                      >
                                        <div className="flex-1 min-w-0">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="text-white font-bold text-sm">
                                              <HighlightMatch text={stock.symbol} query={searchQuery} />
                                            </span>
                                            <span className="text-[9px] px-1 py-0.5 bg-white/10 text-zinc-300 rounded font-semibold">
                                              {stock.exchange}
                                            </span>
                                            {stock.type === 'ETF' && (
                                              <span className="text-[9px] px-1 py-0.5 bg-purple-500/20 text-purple-300 rounded font-bold">
                                                ETF
                                              </span>
                                            )}
                                          </div>
                                          <p className="text-xs text-zinc-400 truncate">
                                            <HighlightMatch text={stock.name} query={searchQuery} />
                                          </p>
                                        </div>
                                        {stock.price && stock.price > 0 && (
                                          <span className="text-xs font-mono text-zinc-300 shrink-0">
                                            ₹{stock.price.toFixed(2)}
                                          </span>
                                        )}
                                      </button>
                                    ))
                                  )}
                                </div>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* TRADE FIELDS (BUY / SELL / RIGHTS) */}
                {isTrade && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                            Quantity *
                          </label>
                          {type === 'SELL' && selectedHolding && (
                            <button
                              type="button"
                              onClick={() => setQuantity(String(selectedHolding.totalUnits))}
                              className="text-[10px] text-rose-400 hover:underline font-semibold"
                            >
                              Sell all ({selectedHolding.totalUnits})
                            </button>
                          )}
                        </div>
                        <input
                          type="number"
                          value={quantity}
                          onChange={(e) => setQuantity(e.target.value)}
                          placeholder="0"
                          step="0.0001"
                          min="0"
                          required
                          className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white font-mono placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                          Price / Share *
                        </label>
                        <div className="relative">
                          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500">
                            ₹
                          </span>
                          <input
                            type="number"
                            value={price}
                            onChange={(e) => setPrice(e.target.value)}
                            placeholder="0.00"
                            step="0.01"
                            min="0"
                            required
                            className="w-full bg-black/30 border border-white/10 rounded-2xl pl-8 pr-4 py-3 text-white font-mono placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Brokerage & Indian Statutory Charges */}
                    <div className="bg-black/25 border border-white/8 rounded-2xl p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Receipt className="h-4 w-4 text-amber-400" />
                          <span className="text-xs font-semibold text-zinc-200">
                            Charges & Taxes
                          </span>
                        </div>
                        <label className="flex items-center gap-1.5 text-[11px] text-zinc-400 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={autoCharges}
                            onChange={(e) => setAutoCharges(e.target.checked)}
                            className="accent-blue-500"
                          />
                          Auto (Indian CNC)
                        </label>
                      </div>

                      {autoCharges ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-sm">
                            <button
                              type="button"
                              onClick={() => setShowChargeDetails((v) => !v)}
                              className="text-xs text-blue-400 hover:text-blue-300"
                            >
                              {showChargeDetails ? 'Hide breakdown' : 'Show breakdown'}
                            </button>
                            <span className="font-mono font-semibold text-amber-300">
                              ₹{effectiveCharges.toFixed(2)}
                            </span>
                          </div>
                          {showChargeDetails && estimatedBreakdown && (
                            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1.5 border-t border-white/5 text-[11px] font-mono text-zinc-400">
                              <span>STT: ₹{estimatedBreakdown.stt.toFixed(2)}</span>
                              <span>Stamp: ₹{estimatedBreakdown.stampDuty.toFixed(2)}</span>
                              <span>Exch: ₹{estimatedBreakdown.exchangeTxnCharge.toFixed(2)}</span>
                              <span>SEBI: ₹{estimatedBreakdown.sebiCharge.toFixed(2)}</span>
                              <span>GST: ₹{estimatedBreakdown.gst.toFixed(2)}</span>
                              <span>DP: ₹{estimatedBreakdown.dpCharge.toFixed(2)}</span>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 text-sm">
                            ₹
                          </span>
                          <input
                            type="number"
                            value={manualCharges}
                            onChange={(e) => setManualCharges(e.target.value)}
                            placeholder="0.00 (match contract note)"
                            step="0.01"
                            min="0"
                            className="w-full bg-black/30 border border-white/10 rounded-xl pl-7 pr-3 py-2 text-white font-mono text-sm placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>
                      )}
                    </div>

                    {turnover > 0 && (
                      <div className="flex items-center justify-between bg-black/30 border border-white/8 rounded-2xl px-4 py-3 text-sm">
                        <div>
                          <p className="text-zinc-400 text-xs">
                            {type === 'SELL' ? 'Net Proceeds' : 'Total Outflow'}
                          </p>
                          <p className="text-[11px] text-zinc-500 font-mono">
                            Trade ₹{turnover.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          </p>
                        </div>
                        <span className="text-xl font-bold text-white font-mono">
                          ₹{netCashImpact.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </span>
                      </div>
                    )}
                  </>
                )}

                {/* CORPORATE ACTION: BONUS / SPLIT */}
                {isCorpRatio && (
                  <div className="bg-purple-500/8 border border-purple-500/25 rounded-2xl p-4 space-y-3">
                    <p className="text-xs text-purple-200 font-semibold">
                      {type === 'BONUS'
                        ? 'Bonus Ratio (Free shares : Held shares) — e.g. 1 : 1 adds 1 free share per share held'
                        : 'Split Ratio (New shares : Old shares) — e.g. 10 : 1 turns 1 share into 10 (cost & date preserved)'}
                    </p>
                    <div className="flex items-center gap-3">
                      <input
                        type="number"
                        value={ratioNumerator}
                        onChange={(e) => setRatioNumerator(e.target.value)}
                        min="1"
                        step="1"
                        className="flex-1 bg-black/30 border border-white/10 rounded-xl px-3 py-2.5 text-white font-mono text-center focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                      <span className="text-zinc-400 font-bold">:</span>
                      <input
                        type="number"
                        value={ratioDenominator}
                        onChange={(e) => setRatioDenominator(e.target.value)}
                        min="1"
                        step="1"
                        className="flex-1 bg-black/30 border border-white/10 rounded-xl px-3 py-2.5 text-white font-mono text-center focus:outline-none focus:ring-2 focus:ring-purple-500"
                      />
                    </div>
                    {selectedHolding &&
                      parseFloat(ratioNumerator) > 0 &&
                      parseFloat(ratioDenominator) > 0 && (
                        <p className="text-xs text-zinc-300 font-mono">
                          Preview:{' '}
                          {type === 'BONUS'
                            ? `+${Math.floor(
                                (selectedHolding.totalUnits * parseFloat(ratioNumerator)) /
                                  parseFloat(ratioDenominator)
                              )} bonus shares`
                            : `${selectedHolding.totalUnits} → ${
                                (selectedHolding.totalUnits * parseFloat(ratioNumerator)) /
                                parseFloat(ratioDenominator)
                              } shares`}
                        </p>
                      )}
                  </div>
                )}

                {/* CORPORATE ACTION: DIVIDEND */}
                {type === 'DIVIDEND' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                          Per Share (₹)
                        </label>
                        <input
                          type="number"
                          value={price}
                          onChange={(e) => setPrice(e.target.value)}
                          placeholder="0.00"
                          step="0.01"
                          min="0"
                          className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white font-mono placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                          Or Total (₹)
                        </label>
                        <input
                          type="number"
                          value={dividendAmount}
                          onChange={(e) => setDividendAmount(e.target.value)}
                          placeholder="0.00"
                          step="0.01"
                          min="0"
                          className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white font-mono placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                        TDS Deducted (₹, optional)
                      </label>
                      <input
                        type="number"
                        value={manualCharges}
                        onChange={(e) => setManualCharges(e.target.value)}
                        placeholder="0.00"
                        step="0.01"
                        min="0"
                        className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white font-mono placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  </div>
                )}

                {/* Date */}
                <div>
                  <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">
                    {type === 'DIVIDEND' ? 'Ex / Credit Date *' : 'Transaction Date *'}
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full box-border bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-blue-500 appearance-none"
                    style={{ colorScheme: 'dark' }}
                    required
                  />
                </div>

                {/* Link to Account */}
                <div className="flex items-center justify-between p-3.5 bg-black/25 border border-white/8 rounded-2xl">
                  <div>
                    <p className="text-sm font-medium text-zinc-200">Link to Account</p>
                    <p className="text-xs text-zinc-500 mt-0.5">Reference expense account</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLinkToAccount(!linkToAccount)}
                    className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors shrink-0 ${
                      linkToAccount ? 'bg-blue-600' : 'bg-zinc-700'
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        linkToAccount ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>

                {linkToAccount && (
                  <Select
                    value={accountId}
                    onChange={(val) => setAccountId(val)}
                    required={linkToAccount}
                    placeholder="Select account"
                    containerClassName="w-full"
                    options={[
                      { value: '', label: 'Select account' },
                      ...accounts.map((account) => ({
                        value: account.id,
                        label: `${account.name} (${account.currency})`,
                      })),
                    ]}
                    className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}

                {/* Notes */}
                <textarea
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional notes (broker order ID, remark…)"
                  rows={2}
                  className="w-full bg-black/30 border border-white/10 rounded-2xl px-4 py-3 text-white placeholder-zinc-500 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                />

                {error && (
                  <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl px-4 py-3 text-sm text-rose-400">
                    {error}
                  </div>
                )}

                {/* Submit */}
                <div className="flex gap-3 pt-1 pb-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 py-3.5 bg-black/30 border border-white/10 text-zinc-300 rounded-2xl font-semibold transition active:scale-[0.98] hover:bg-white/5"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className={`flex-1 py-3.5 rounded-2xl font-semibold transition active:scale-[0.98] disabled:opacity-50 flex items-center justify-center gap-2 ${
                      type === 'SELL'
                        ? 'bg-rose-500/20 border border-rose-500/35 text-rose-200'
                        : 'bg-gradient-to-br from-blue-500 to-purple-600 text-white'
                    }`}
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Saving…
                      </>
                    ) : (
                      <>Save {meta.short}</>
                    )}
                  </button>
                </div>
              </form>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
