'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  Split,
  TrendingUp,
  PiggyBank,
  HandCoins,
  CreditCard,
  Landmark,
  RefreshCw,
  ClipboardCheck,
  Receipt,
  Sparkles,
  CornerDownLeft,
  Pencil,
  Loader2,
  Cpu,
} from 'lucide-react';
import TransactionModal from './TransactionModal';
import { categoryService, transactionService, getHouseholdId } from '../lib/localdb-services';
import { events, EVENTS } from '../lib/events';
import { useToast } from '../context/ToastContext';
import type { Category } from '../lib/db-types';
import {
  getLoadedSmartAddWasm,
  loadSmartAddWasm,
  parseTransactionSmart,
  type ParseResult,
  type SmartTxType,
} from '../lib/wasm/smart-add-wasm';

interface AccountOption {
  id: string;
  name: string;
  currency: string;
  type?: string;
  isPiggyBank?: boolean;
}

interface QuickActionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: AccountOption[];
}

interface ModalLaunchConfig {
  initialType: SmartTxType;
  initialSplitMode?: boolean;
  defaultTransferAccountId?: string;
  initialAssistPanel?: 'NONE' | 'SMART' | 'BILL';
  initialData?: any;
}

const TYPE_STYLES: Record<SmartTxType, { label: string; pill: string; amount: string }> = {
  EXPENSE: {
    label: 'Expense',
    pill: 'bg-rose-500/15 text-rose-300 border-rose-500/25',
    amount: 'text-rose-300',
  },
  INCOME: {
    label: 'Income',
    pill: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25',
    amount: 'text-emerald-300',
  },
  TRANSFER: {
    label: 'Transfer',
    pill: 'bg-blue-500/15 text-blue-300 border-blue-500/25',
    amount: 'text-blue-300',
  },
  INVESTMENT: {
    label: 'Invest',
    pill: 'bg-amber-500/15 text-amber-300 border-amber-500/25',
    amount: 'text-amber-300',
  },
  DEBT: {
    label: 'Debt',
    pill: 'bg-purple-500/15 text-purple-300 border-purple-500/25',
    amount: 'text-purple-300',
  },
};

function getCurrencySymbol(currency?: string): string {
  if (currency === 'USD') return '$';
  if (currency === 'EUR') return '€';
  if (currency === 'GBP') return '£';
  return '₹';
}

function haptic(ms = 10) {
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    navigator.vibrate(ms);
  }
}

function QuickActionSheet({ isOpen, onClose, accounts }: QuickActionSheetProps) {
  const router = useRouter();
  const { showToast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [mounted, setMounted] = useState(false);
  const [modalConfig, setModalConfig] = useState<ModalLaunchConfig | null>(null);

  // Smart Add state
  const [query, setQuery] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [wasmReady, setWasmReady] = useState(() => Boolean(getLoadedSmartAddWasm()));
  const [parsed, setParsed] = useState<ParseResult | null>(null);
  const [parsing, setParsing] = useState(false);
  const [saving, setSaving] = useState(false);

  const piggyAccount = useMemo(
    () => accounts.find((a) => a.isPiggyBank),
    [accounts],
  );

  useEffect(() => {
    setMounted(true);
  }, []);

  // Load categories & warm WASM parser when sheet opens
  useEffect(() => {
    if (!isOpen) return;

    let active = true;
    setQuery('');
    setParsed(null);

    loadSmartAddWasm().then((mod) => {
      if (active) setWasmReady(Boolean(mod));
    });

    getHouseholdId().then((hid) => {
      if (!hid) return;
      categoryService
        .getAll(hid)
        .then((cats) => {
          if (active) setCategories(cats);
        })
        .catch(() => {});
    });

    // Focus Smart Add input gently on desktop without triggering mobile keyboard jump
    const timer = setTimeout(() => {
      if (typeof window !== 'undefined' && window.innerWidth >= 768) {
        inputRef.current?.focus();
      }
    }, 120);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [isOpen]);

  // Escape closes sheet
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  // Live debounced Smart Add parsing
  useEffect(() => {
    if (!isOpen) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setParsed(null);
      setParsing(false);
      return;
    }

    let cancelled = false;
    setParsing(true);
    const timer = setTimeout(async () => {
      try {
        const result = await parseTransactionSmart(trimmed, {
          categories: categories.map((c) => c.name),
          accounts: accounts.map((a) => a.name),
        });
        if (!cancelled) {
          setParsed(result && (result.amount || result.description || result.categoryName) ? result : null);
        }
      } catch {
        if (!cancelled) setParsed(null);
      } finally {
        if (!cancelled) setParsing(false);
      }
    }, 160);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, query, categories, accounts]);

  // Resolve parsed IDs against real accounts & categories
  const resolved = useMemo(() => {
    if (!parsed) return null;
    const type: SmartTxType = parsed.type || 'EXPENSE';

    const matchedAccount = parsed.accountName
      ? accounts.find((a) => a.name.toLowerCase() === parsed.accountName!.toLowerCase())
      : undefined;
    const fallbackAccount =
      matchedAccount || accounts.find((a) => a.type !== 'CREDIT_CARD' && !a.isPiggyBank) || accounts[0];

    const matchedTransferAcc = parsed.transferAccountName
      ? accounts.find((a) => a.name.toLowerCase() === parsed.transferAccountName!.toLowerCase())
      : undefined;

    const matchedCategory = parsed.categoryName
      ? categories.find((c) => c.name.toLowerCase() === parsed.categoryName!.toLowerCase()) ||
        categories.find((c) => c.name.toLowerCase().includes(parsed.categoryName!.toLowerCase()))
      : undefined;

    const hasPantryItems = Boolean(parsed.pantryItems && parsed.pantryItems.length > 0);
    const canQuickSave = Boolean(
      parsed.amount &&
        parsed.amount > 0 &&
        fallbackAccount &&
        !parsed.isSplit &&
        !hasPantryItems &&
        (type !== 'TRANSFER' || (matchedTransferAcc && matchedTransferAcc.id !== fallbackAccount.id)),
    );

    return {
      type,
      amount: parsed.amount,
      date: parsed.date || new Date().toISOString().split('T')[0],
      description: parsed.description || query.trim(),
      account: fallbackAccount,
      accountWasMatched: Boolean(matchedAccount),
      transferAccount: matchedTransferAcc,
      category: matchedCategory,
      pantryCount: parsed.pantryItems?.length || 0,
      canQuickSave,
    };
  }, [parsed, accounts, categories, query]);

  // Clean handoff: close sheet first, then mount TransactionModal (no stacked backdrops)
  const openModal = useCallback(
    (config: ModalLaunchConfig) => {
      haptic(10);
      onClose();
      setModalConfig(config);
    },
    [onClose],
  );

  const navigate = useCallback(
    (href: string) => {
      haptic(10);
      onClose();
      router.push(href);
    },
    [onClose, router],
  );

  const handleModalClose = useCallback(() => {
    setModalConfig(null);
  }, []);

  const buildInitialDataFromParsed = useCallback(() => {
    if (!resolved) return undefined;
    return {
      amount: resolved.amount,
      date: resolved.date,
      description: resolved.description,
      type: resolved.type,
      accountId: resolved.account?.id || '',
      transferAccountId: resolved.transferAccount?.id || '',
      categoryId: resolved.category?.id || '',
      isSplit: Boolean(parsed?.isSplit),
    };
  }, [resolved, parsed]);

  const handleQuickSave = async () => {
    if (!resolved || saving) return;

    if (!resolved.canQuickSave || !resolved.amount || !resolved.account) {
      // Hand off smoothly to TransactionModal when details need review (e.g. missing transfer target or amount)
      openModal({
        initialType: resolved.type,
        initialData: buildInitialDataFromParsed(),
      });
      return;
    }

    setSaving(true);
    try {
      await transactionService.create({
        amount: resolved.amount,
        type: resolved.type,
        date: new Date(resolved.date).toISOString(),
        accountId: resolved.account.id,
        categoryId: resolved.type === 'TRANSFER' ? undefined : resolved.category?.id,
        transferAccountId: resolved.type === 'TRANSFER' ? resolved.transferAccount?.id : undefined,
        description: resolved.description,
        isSplit: false,
      });
      events.emit(EVENTS.TRANSACTIONS_CHANGED);
      events.emit(EVENTS.ACCOUNTS_CHANGED);
      events.emit(EVENTS.CREDIT_CARDS_CHANGED);
      haptic(15);
      const sym = getCurrencySymbol(resolved.account.currency);
      showToast(
        `Saved ${TYPE_STYLES[resolved.type].label}: ${sym}${resolved.amount.toLocaleString('en-IN')}`,
        'success',
      );
      setQuery('');
      setParsed(null);
      onClose();
    } catch (err) {
      console.error('Quick save failed:', err);
      showToast('Could not save transaction', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && query.trim()) {
      e.preventDefault();
      if (resolved) {
        void handleQuickSave();
      } else {
        openModal({
          initialType: 'EXPENSE',
          initialData: { description: query.trim() },
        });
      }
    }
  };

  const coreActions = [
    {
      label: 'Expense',
      icon: ArrowUpRight,
      tone: 'bg-rose-500/15 text-rose-400 border-rose-500/15 group-hover:bg-rose-500/25',
      onClick: () => openModal({ initialType: 'EXPENSE' }),
    },
    {
      label: 'Income',
      icon: ArrowDownLeft,
      tone: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/15 group-hover:bg-emerald-500/25',
      onClick: () => openModal({ initialType: 'INCOME' }),
    },
    {
      label: 'Transfer',
      icon: ArrowLeftRight,
      tone: 'bg-blue-500/15 text-blue-400 border-blue-500/15 group-hover:bg-blue-500/25',
      onClick: () => openModal({ initialType: 'TRANSFER' }),
    },
    {
      label: 'Split Bill',
      icon: Split,
      tone: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/15 group-hover:bg-cyan-500/25',
      onClick: () => openModal({ initialType: 'EXPENSE', initialSplitMode: true }),
    },
    {
      label: 'Invest',
      icon: TrendingUp,
      tone: 'bg-amber-500/15 text-amber-400 border-amber-500/15 group-hover:bg-amber-500/25',
      onClick: () => openModal({ initialType: 'INVESTMENT' }),
    },
    piggyAccount
      ? {
          label: 'To Piggy',
          icon: PiggyBank,
          tone: 'bg-pink-500/15 text-pink-400 border-pink-500/15 group-hover:bg-pink-500/25',
          onClick: () =>
            openModal({
              initialType: 'TRANSFER',
              defaultTransferAccountId: piggyAccount.id,
            }),
        }
      : {
          label: 'Debt',
          icon: HandCoins,
          tone: 'bg-purple-500/15 text-purple-400 border-purple-500/15 group-hover:bg-purple-500/25',
          onClick: () => openModal({ initialType: 'DEBT' }),
        },
  ];

  const shortcutActions = [
    { label: 'Pay EMI', icon: Landmark, color: 'text-orange-400', href: '/loans' },
    { label: 'Pay Card', icon: CreditCard, color: 'text-purple-400', href: '/credit-cards' },
    { label: 'Recurring', icon: RefreshCw, color: 'text-cyan-400', href: '/recurring?action=add' },
    { label: 'Daily Tally', icon: ClipboardCheck, color: 'text-emerald-400', href: '/daily' },
  ];

  const activeTypeStyle = resolved ? TYPE_STYLES[resolved.type] : null;
  const currencySymbol = getCurrencySymbol(resolved?.account?.currency);

  const sheetPortal = mounted
    ? createPortal(
        <AnimatePresence>
          {isOpen && (
            <>
              {/* Backdrop */}
              <motion.div
                key="qa-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                onClick={onClose}
                className="fixed inset-0 z-[9990] bg-black/75 backdrop-blur-sm"
              />

              {/* Responsive Position Wrapper: bottom sheet on mobile, centered palette on desktop */}
              <div className="fixed inset-0 z-[9991] flex items-end md:items-center justify-center md:p-4 pointer-events-none">
                <motion.div
                  key="qa-sheet"
                  initial={{ y: 40, opacity: 0, scale: 0.98 }}
                  animate={{ y: 0, opacity: 1, scale: 1 }}
                  exit={{ y: 40, opacity: 0, scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 360, damping: 32 }}
                  drag="y"
                  dragConstraints={{ top: 0, bottom: 0 }}
                  dragElastic={{ top: 0, bottom: 0.35 }}
                  onDragEnd={(_, info) => {
                    if (info.offset.y > 90 || info.velocity.y > 500) onClose();
                  }}
                  role="dialog"
                  aria-modal="true"
                  aria-label="Quick Command Sheet"
                  className="pointer-events-auto relative w-full md:max-w-lg bg-[#1c1c1e]/92 backdrop-blur-2xl border-t md:border border-white/10 rounded-t-[2rem] md:rounded-3xl shadow-2xl overflow-hidden pb-safe"
                >
                  {/* Subtle cockpit top glow */}
                  <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-blue-500/[0.1] via-purple-600/[0.06] to-transparent" />

                  {/* Mobile drag handle */}
                  <div className="md:hidden w-full flex justify-center pt-3 pb-1 relative z-10">
                    <div className="w-10 h-1 bg-white/20 rounded-full" />
                  </div>

                  <div className="relative z-10 p-5 pt-3 md:p-5 space-y-5 max-h-[86dvh] overflow-y-auto">
                    {/* Header */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center shadow-lg shadow-blue-900/30">
                          <Sparkles className="w-4 h-4 text-white" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-white leading-tight">Quick Add</h3>
                          <p className="text-[11px] text-gray-400 flex items-center gap-1 leading-tight mt-0.5">
                            <Cpu className="w-3 h-3 text-blue-400" />
                            <span>{wasmReady ? 'Offline smart parser ready' : 'Smart parser warming up'}</span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <kbd className="hidden md:inline-flex items-center px-2 py-0.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-mono text-gray-400">
                          ESC
                        </kbd>
                        <button
                          type="button"
                          onClick={onClose}
                          aria-label="Close quick actions"
                          className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Zone 1: Instant Smart Add Bar + Scan Bill */}
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2">
                        <div className="flex-1 flex items-center gap-2.5 bg-white/5 border border-white/10 focus-within:border-blue-500/70 focus-within:bg-white/[0.07] rounded-2xl px-3.5 py-2.5 transition-colors">
                          {parsing ? (
                            <Loader2 className="w-4 h-4 text-blue-400 animate-spin shrink-0" />
                          ) : (
                            <Sparkles className="w-4 h-4 text-blue-400 shrink-0" />
                          )}
                          <input
                            ref={inputRef}
                            type="text"
                            value={query}
                            onChange={(e) => setQuery(e.target.value)}
                            onKeyDown={handleInputKeyDown}
                            placeholder='Try "Swiggy 340 HDFC" or "Salary 85000"'
                            className="w-full bg-transparent text-sm text-white placeholder-gray-500 focus:outline-none"
                          />
                          {query && (
                            <button
                              type="button"
                              onClick={() => setQuery('')}
                              className="text-gray-500 hover:text-gray-300 shrink-0"
                              aria-label="Clear input"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            openModal({
                              initialType: 'EXPENSE',
                              initialAssistPanel: 'BILL',
                            })
                          }
                          title="Scan bill or receipt"
                          aria-label="Scan bill or receipt"
                          className="shrink-0 h-[42px] px-3.5 rounded-2xl bg-gradient-to-r from-blue-500/20 to-purple-600/20 hover:from-blue-500/30 hover:to-purple-600/30 border border-blue-500/25 text-blue-300 text-xs font-semibold flex items-center gap-1.5 transition-all active:scale-[0.97]"
                        >
                          <Receipt className="w-4 h-4" />
                          <span className="hidden sm:inline">Scan</span>
                        </button>
                      </div>

                      {/* Live Parsed Preview */}
                      <AnimatePresence initial={false}>
                        {resolved && activeTypeStyle && (
                          <motion.div
                            key="parsed-preview"
                            initial={{ opacity: 0, y: -6 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.16 }}
                            className="rounded-2xl bg-black/40 border border-white/10 p-3 space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 space-y-1.5">
                                <div className="flex items-center flex-wrap gap-1.5">
                                  <span
                                    className={`px-2 py-0.5 rounded-lg text-[10px] font-bold uppercase tracking-wider border ${activeTypeStyle.pill}`}
                                  >
                                    {activeTypeStyle.label}
                                  </span>
                                  {resolved.category && (
                                    <span className="px-2 py-0.5 rounded-lg text-[11px] font-medium bg-white/5 border border-white/10 text-gray-200">
                                      {resolved.category.name}
                                    </span>
                                  )}
                                  {resolved.account && (
                                    <span
                                      className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border ${
                                        resolved.accountWasMatched
                                          ? 'bg-blue-500/10 border-blue-500/20 text-blue-200'
                                          : 'bg-white/5 border-white/10 text-gray-400'
                                      }`}
                                    >
                                      {resolved.account.name}
                                    </span>
                                  )}
                                  {resolved.type === 'TRANSFER' && resolved.transferAccount && (
                                    <span className="px-2 py-0.5 rounded-lg text-[11px] font-medium bg-blue-500/10 border border-blue-500/20 text-blue-200">
                                      → {resolved.transferAccount.name}
                                    </span>
                                  )}
                                  {resolved.pantryCount > 0 && (
                                    <span className="px-2 py-0.5 rounded-lg text-[11px] font-medium bg-emerald-500/10 border border-emerald-500/20 text-emerald-200">
                                      +{resolved.pantryCount} pantry
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-gray-400 truncate">
                                  {resolved.description} · {resolved.date}
                                </p>
                              </div>

                              <div className="text-right shrink-0">
                                {resolved.amount ? (
                                  <div
                                    className={`font-mono font-bold text-lg tabular-nums ${activeTypeStyle.amount}`}
                                  >
                                    {currencySymbol}
                                    {resolved.amount.toLocaleString('en-IN', {
                                      maximumFractionDigits: 2,
                                    })}
                                  </div>
                                ) : (
                                  <div className="text-xs text-amber-300 font-medium">
                                    Add amount
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  openModal({
                                    initialType: resolved.type,
                                    initialData: buildInitialDataFromParsed(),
                                  })
                                }
                                className="flex-1 py-2 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-gray-200 text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors active:scale-[0.98]"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                Edit details
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleQuickSave()}
                                disabled={saving}
                                className="flex-1 py-2 px-3 rounded-xl bg-gradient-to-r from-blue-500 to-purple-600 hover:opacity-95 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-lg shadow-purple-900/25 transition-all disabled:opacity-60 active:scale-[0.98]"
                              >
                                {saving ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <CornerDownLeft className="w-3.5 h-3.5" />
                                )}
                                {resolved.canQuickSave ? 'Save Now' : 'Review & Save'}
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>

                    {/* Zone 2: Core Entry Grid */}
                    <div>
                      <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2.5 px-1">
                        Create
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        {coreActions.map((action) => {
                          const Icon = action.icon;
                          return (
                            <motion.button
                              key={action.label}
                              type="button"
                              whileTap={{ scale: 0.96 }}
                              onClick={action.onClick}
                              className="group flex flex-col items-center gap-2 p-3 rounded-2xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] transition-colors"
                            >
                              <div
                                className={`w-11 h-11 rounded-2xl border flex items-center justify-center transition-colors ${action.tone}`}
                              >
                                <Icon className="w-5 h-5" />
                              </div>
                              <span className="text-xs font-semibold text-gray-300 group-hover:text-white transition-colors">
                                {action.label}
                              </span>
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Zone 3: Quick Shortcuts */}
                    <div>
                      <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-2 px-1">
                        Jump To
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {shortcutActions.map((item) => {
                          const Icon = item.icon;
                          return (
                            <button
                              key={item.label}
                              type="button"
                              onClick={() => navigate(item.href)}
                              className="flex items-center gap-2 px-3 py-2.5 rounded-2xl bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] text-left transition-colors active:scale-[0.97]"
                            >
                              <Icon className={`w-4 h-4 shrink-0 ${item.color}`} />
                              <span className="text-xs font-semibold text-gray-300 truncate">
                                {item.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </motion.div>
              </div>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )
    : null;

  return (
    <>
      {sheetPortal}

      {modalConfig && (
        <TransactionModal
          isOpen={true}
          onClose={handleModalClose}
          accounts={accounts}
          onSuccess={() => {}}
          initialType={modalConfig.initialType}
          initialSplitMode={modalConfig.initialSplitMode}
          defaultTransferAccountId={modalConfig.defaultTransferAccountId}
          initialAssistPanel={modalConfig.initialAssistPanel}
          initialData={modalConfig.initialData}
        />
      )}
    </>
  );
}

export default QuickActionSheet;
