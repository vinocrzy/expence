'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  Plus,
  CreditCard,
  Calendar,
  Wifi,
  Trash2,
  Pencil,
  EyeOff,
  Gauge,
  Wallet,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import CreditCardModal from '../../components/CreditCardModal';
import ConfirmationModal from '../../components/ConfirmationModal';
import { useCreditCards } from '../../hooks/useLocalData';
import { creditCardService } from '../../lib/localdb-services';
import { useToast } from '../../context/ToastContext';
import type { CreditCard as CreditCardType } from '../../lib/db-types';
import { fadeInUp, staggerContainer } from '../../lib/motion';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

function formatOrdinalDay(day?: number): string {
  if (!day || Number.isNaN(day) || day < 1 || day > 31) return 'Not set';
  const mod100 = day % 100;
  let suffix = 'th';
  if (mod100 < 11 || mod100 > 13) {
    switch (day % 10) {
      case 1:
        suffix = 'st';
        break;
      case 2:
        suffix = 'nd';
        break;
      case 3:
        suffix = 'rd';
        break;
    }
  }
  return `${day}${suffix}`;
}

export default function CreditCardsPage() {
  const {
    creditCards: cards,
    loading,
    addCreditCard,
    updateCreditCard,
    deleteCreditCard,
  } = useCreditCards({ includeIncognito: true });
  const { showToast } = useToast();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardType | null>(null);
  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
    isDangerous: false,
    confirmText: 'Confirm',
  });

  const activeCards = useMemo(() => cards.filter((card) => !card.isArchived), [cards]);

  const totalOutstanding = useMemo(
    () => activeCards.reduce((s, c) => s + Number(c.currentOutstanding || 0), 0),
    [activeCards]
  );
  const totalLimit = useMemo(
    () => activeCards.reduce((s, c) => s + Number(c.creditLimit || 0), 0),
    [activeCards]
  );
  const overallUtil = totalLimit > 0 ? (totalOutstanding / totalLimit) * 100 : 0;
  const availableCredit = Math.max(0, totalLimit - totalOutstanding);

  const handleOpenCreate = () => {
    setEditingCard(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (card: CreditCardType) => {
    setEditingCard(card);
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingCard(null);
  };

  const handleSubmit = async (data: Partial<CreditCardType>) => {
    if (editingCard) {
      await updateCreditCard(editingCard.id, data);
      showToast('Credit card updated', 'success');
    } else {
      await addCreditCard(
        data as Omit<CreditCardType, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>
      );
      showToast('Credit card added', 'success');
    }
  };

  const handleToggleIncognito = async (card: CreditCardType) => {
    try {
      const next = !card.isIncognito;
      await updateCreditCard(card.id, { isIncognito: next });
      showToast(
        next ? 'Card marked as Incognito' : 'Card removed from Incognito',
        'success'
      );
    } catch (error) {
      console.error('Failed to update incognito status', error);
      showToast('Failed to update incognito status', 'error');
    }
  };

  const handleArchive = async (id: string) => {
    try {
      await updateCreditCard(id, { isArchived: true });
      showToast('Credit card archived', 'success');
    } catch (error) {
      console.error('Failed to archive credit card', error);
      showToast('Failed to archive credit card', 'error');
    }
  };

  const handleDeleteClick = (card: CreditCardType) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Credit Card?',
      message: `Are you sure you want to delete "${card.bankName || card.name}"? This action cannot be undone.`,
      isDangerous: true,
      confirmText: 'Delete',
      onConfirm: () => handleDelete(card.id),
    });
  };

  const handleDelete = async (id: string) => {
    try {
      const hasTransactions = await creditCardService.hasTransactions(id);
      if (hasTransactions) {
        setTimeout(() => {
          setConfirmModal({
            isOpen: true,
            title: 'Cannot Delete Credit Card',
            message:
              'This credit card has linked transactions and cannot be permanently deleted. Would you like to archive it instead?',
            isDangerous: false,
            confirmText: 'Archive Instead',
            onConfirm: () => handleArchive(id),
          });
        }, 200);
      } else {
        await deleteCreditCard(id);
        showToast('Credit card deleted', 'success');
      }
    } catch (error) {
      console.error('Failed to delete credit card', error);
      showToast('Failed to delete credit card', 'error');
    }
  };

  const getCardGradient = (index: number) => {
    const gradients = [
      'from-[#232329] to-[#0d0d10] border-white/10',
      'from-blue-950/90 to-slate-950 border-blue-500/20',
      'from-indigo-950/90 to-slate-950 border-indigo-500/20',
      'from-slate-900 to-[#09090b] border-white/10',
    ];
    return gradients[index % gradients.length];
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-amber-600/[0.06] via-blue-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Credit Cards" backUrl="/finances" />

        {/* Header */}
        <div className="flex justify-between items-center gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight">Credit Cards</h1>
            <p className="text-gray-400 text-sm mt-1">
              Track credit limits, utilization, dues, and payment dates.
            </p>
          </div>
          <button
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-white bg-gradient-to-r from-blue-500 to-purple-600 hover:opacity-95 transition-all font-bold text-xs shadow-lg shadow-purple-900/30 active:scale-95 ml-auto shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span className="hidden sm:inline">Add Card</span>
          </button>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl p-5 shadow-xl shadow-blue-950/30">
            <div className="flex items-center justify-between">
              <span className="text-blue-100 text-[11px] font-bold uppercase tracking-wider">
                Total Due
              </span>
              <CreditCard className="w-4 h-4 text-white/90" />
            </div>
            <p className="text-3xl font-bold font-mono tabular-nums text-white mt-3">
              {fmtINR(totalOutstanding)}
            </p>
            <p className="text-[11px] text-blue-100/80 mt-1">
              {activeCards.length} active card{activeCards.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Total Limit
              </span>
              <Wallet className="w-4 h-4 text-blue-400" />
            </div>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-2">
              {fmtINR(totalLimit)}
            </p>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Available
              </span>
              <CreditCard className="w-4 h-4 text-emerald-400" />
            </div>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-2">
              {fmtINR(availableCredit)}
            </p>
          </div>

          <div className="col-span-2 lg:col-span-1 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Utilization
              </span>
              <Gauge className="w-4 h-4 text-amber-400" />
            </div>
            <div className="mt-2">
              <p
                className={clsx(
                  'text-xl sm:text-2xl font-bold font-mono tabular-nums',
                  overallUtil >= 70
                    ? 'text-red-400'
                    : overallUtil >= 30
                    ? 'text-amber-400'
                    : 'text-emerald-400'
                )}
              >
                {overallUtil.toFixed(0)}%
              </p>
              <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden mt-1.5">
                <div
                  className={clsx(
                    'h-full rounded-full transition-all duration-700',
                    overallUtil >= 70
                      ? 'bg-red-500'
                      : overallUtil >= 30
                      ? 'bg-amber-400'
                      : 'bg-emerald-400'
                  )}
                  style={{ width: `${Math.min(100, overallUtil)}%` }}
                />
              </div>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="min-h-[272px] bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse"
              />
            ))}
          </div>
        ) : activeCards.length === 0 ? (
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl py-16 px-6 text-center space-y-3">
            <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center mx-auto">
              <CreditCard className="h-7 w-7 text-gray-500" />
            </div>
            <p className="text-sm text-gray-400">No credit cards linked yet.</p>
            <button
              onClick={handleOpenCreate}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-xs font-bold text-white"
            >
              <Plus className="w-4 h-4" /> Link a Credit Card
            </button>
          </div>
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {activeCards.map((card, index) => {
              const limit = Number(card.creditLimit || 0);
              const outstanding = Number(card.currentOutstanding || 0);
              const utilization = limit > 0 ? (outstanding / limit) * 100 : 0;

              return (
                <motion.div
                  key={card.id}
                  variants={fadeInUp}
                  className="relative group h-full"
                >
                  <div className="absolute top-5 right-5 z-20 flex items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                    <button
                      type="button"
                      onClick={() => handleToggleIncognito(card)}
                      aria-pressed={!!card.isIncognito}
                      className={clsx(
                        'p-2 rounded-xl backdrop-blur-md border transition-colors',
                        card.isIncognito
                          ? 'bg-amber-500/30 border-amber-400/40 text-amber-100'
                          : 'bg-black/40 hover:bg-black/60 border-white/10 text-white/80 hover:text-white'
                      )}
                      title={card.isIncognito ? 'Remove Incognito' : 'Mark as Incognito'}
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(card)}
                      className="p-2 rounded-xl bg-black/40 hover:bg-black/60 backdrop-blur-md border border-white/10 text-white/80 hover:text-white transition-colors"
                      title="Edit card"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteClick(card)}
                      className="p-2 rounded-xl bg-red-500/20 hover:bg-red-500/40 backdrop-blur-md border border-red-400/20 text-red-200 transition-colors"
                      title="Delete card"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <Link href={`/credit-cards/${card.id}`} className="block h-full">
                    <div
                      className={clsx(
                        'relative min-h-[272px] h-full rounded-3xl p-6 flex flex-col gap-5 shadow-2xl overflow-hidden transition-all group-hover:scale-[1.01] border bg-gradient-to-br backdrop-blur-xl',
                        getCardGradient(index)
                      )}
                    >
                      <div className="absolute -top-24 -right-24 w-48 h-48 bg-white/5 rounded-full blur-3xl pointer-events-none" />

                      <div className="relative z-10 pr-24 min-w-0">
                        <div className="flex items-center gap-3 mb-3">
                          <div className="w-10 h-7 bg-gradient-to-br from-yellow-200 to-yellow-500 rounded-md shadow-inner flex items-center justify-center opacity-90 shrink-0">
                            <div className="w-7 h-px bg-black/20 rounded-full" />
                          </div>
                          <Wifi className="w-5 h-5 text-white/25 rotate-90 shrink-0" />
                          {card.isIncognito && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/30 shrink-0">
                              <EyeOff className="w-3 h-3" /> Incognito
                            </span>
                          )}
                        </div>
                        <h3 className="text-lg font-bold text-white tracking-wider uppercase truncate">
                          {card.bankName || card.name}
                        </h3>
                        {card.bankName && card.name && card.name !== card.bankName && (
                          <p className="text-xs text-white/50 truncate mt-0.5">{card.name}</p>
                        )}
                      </div>

                      <div className="relative z-10 space-y-3">
                        <div className="text-sm sm:text-base font-mono text-white/75 tracking-widest flex items-center gap-2.5">
                          <span>••••</span>
                          <span>••••</span>
                          <span>••••</span>
                          <span className="text-white font-bold">
                            {card.lastFourDigits || 'CARD'}
                          </span>
                        </div>

                        <div>
                          <div className="flex justify-between text-xs text-white/60 mb-1.5 font-mono">
                            <span>Limit used</span>
                            <span
                              className={
                                utilization > 70
                                  ? 'text-red-300 font-bold'
                                  : utilization > 30
                                  ? 'text-amber-300 font-bold'
                                  : 'text-emerald-300 font-bold'
                              }
                            >
                              {Math.round(utilization)}%
                            </span>
                          </div>
                          <div className="h-2 bg-black/30 rounded-full overflow-hidden border border-white/5">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${Math.min(Math.max(utilization, 0), 100)}%` }}
                              className={clsx(
                                'h-full rounded-full',
                                utilization > 70
                                  ? 'bg-gradient-to-r from-red-500 to-orange-500'
                                  : utilization > 30
                                  ? 'bg-gradient-to-r from-amber-400 to-orange-400'
                                  : 'bg-gradient-to-r from-cyan-400 to-blue-500'
                              )}
                            />
                          </div>
                        </div>
                      </div>

                      <div className="relative z-10 flex justify-between items-end gap-3 mt-auto pt-4 border-t border-white/10">
                        <div className="min-w-0">
                          <div className="text-[10px] text-white/50 uppercase font-bold tracking-wider mb-0.5">
                            Outstanding
                          </div>
                          <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight tabular-nums truncate">
                            {fmtINR(outstanding)}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="flex items-center gap-1 text-[10px] text-white/50 uppercase font-bold tracking-wider justify-end mb-0.5">
                            <Calendar className="w-3 h-3" /> Due
                          </div>
                          <div className="text-sm font-mono font-semibold text-white/90 whitespace-nowrap">
                            {formatOrdinalDay(card.paymentDueDay)}
                          </div>
                        </div>
                      </div>
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </motion.div>
        )}

        <CreditCardModal
          isOpen={isModalOpen}
          onClose={handleCloseModal}
          onSubmit={handleSubmit}
          initialData={editingCard}
        />

        <ConfirmationModal
          isOpen={confirmModal.isOpen}
          onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
          onConfirm={confirmModal.onConfirm}
          title={confirmModal.title}
          message={confirmModal.message}
          isDangerous={confirmModal.isDangerous}
          confirmText={confirmModal.confirmText}
        />
      </main>
    </div>
  );
}
