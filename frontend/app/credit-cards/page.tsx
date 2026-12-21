'use client';

import { useState } from 'react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import CreditCardModal from '../../components/CreditCardModal';
import ConfirmationModal from '../../components/ConfirmationModal';
import { useCreditCards } from '../../hooks/useLocalData';
import { creditCardService } from '../../lib/localdb-services';
import { useToast } from '../../context/ToastContext';
import type { CreditCard as CreditCardType } from '../../lib/db-types';
import { Plus, CreditCard, Calendar, Wifi, Trash2, Pencil, EyeOff } from 'lucide-react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import clsx from 'clsx';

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
  return `${day}${suffix} of month`;
}

export default function CreditCardsPage() {
  const { creditCards: cards, loading, addCreditCard, updateCreditCard, deleteCreditCard } = useCreditCards({ includeIncognito: true });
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

  const activeCards = cards.filter((card) => !card.isArchived);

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
      await addCreditCard(data as Omit<CreditCardType, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>);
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
            message: 'This credit card has linked transactions and cannot be permanently deleted. Would you like to archive it instead?',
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

  // Modern Dark Gradients for Credit Cards
  const getCardGradient = (index: number) => {
      const gradients = [
          'from-[#1a1a1a] to-[#0a0a0a] border-gray-800', // Black Card
          'from-[#2c3e50] to-[#000000] border-blue-900/30', // Midnight Blue
          'from-[#4b1d1d] to-[#1a0505] border-red-900/30', // Deep Red
          'from-[#1e3a8a] to-[#172554] border-blue-800/30', // Royal Blue
      ];
      return gradients[index % gradients.length];
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32">
      <Navbar />
      
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-8 pb-8">        <NativeHeader title="Credit Cards" />
        <div className="flex justify-between items-center mb-6">
          <div className="hidden md:block">
              <h1 className="text-3xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-blue-400 to-purple-600">
                Credit Cards
              </h1>
              <p className="text-gray-400 text-sm mt-1">Manage limits and payments</p>
          </div>
          <button
            onClick={handleOpenCreate}
            className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-white bg-gray-800 border border-gray-700 hover:bg-gray-700 transition-all font-bold shadow-lg shadow-purple-500/10 active:scale-95"
          >
            <Plus className="h-5 w-5" />
            <span className="hidden sm:inline">Add Card</span>
          </button>
        </div>

        {loading ? (
             <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2].map(i => <div key={i} className="min-h-[296px] bg-gray-900 rounded-3xl animate-pulse" />)}
             </div>
        ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {activeCards.map((card, index) => {
                    const limit = Number(card.creditLimit);
                    const outstanding = Number(card.currentOutstanding || 0);
                    const utilization = limit > 0 ? (outstanding / limit) * 100 : 0;

                    return (
                        <motion.div
                            key={card.id}
                            initial={{ opacity: 0, y: 20 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: index * 0.05 }}
                            className="relative group h-full"
                        >
                            {/* Incognito / Edit / Delete actions (sibling to Link for valid HTML & click isolation) */}
                            <div className="absolute top-5 right-5 z-20 flex items-center gap-1.5 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity">
                                <button
                                    type="button"
                                    onClick={() => handleToggleIncognito(card)}
                                    aria-pressed={!!card.isIncognito}
                                    className={clsx(
                                        "p-2 rounded-xl backdrop-blur-md border transition-colors",
                                        card.isIncognito
                                            ? "bg-amber-500/30 hover:bg-amber-500/40 border-amber-400/40 text-amber-100"
                                            : "bg-black/40 hover:bg-black/60 border-white/10 text-white/80 hover:text-white"
                                    )}
                                    title={card.isIncognito ? 'Remove Incognito' : 'Mark as Incognito'}
                                    aria-label={card.isIncognito ? `Remove incognito from ${card.name}` : `Mark ${card.name} as incognito`}
                                >
                                    <EyeOff className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleOpenEdit(card)}
                                    className="p-2 rounded-xl bg-black/40 hover:bg-black/60 backdrop-blur-md border border-white/10 text-white/80 hover:text-white transition-colors"
                                    title="Edit card"
                                    aria-label={`Edit ${card.name}`}
                                >
                                    <Pencil className="w-4 h-4" />
                                </button>
                                <button
                                    type="button"
                                    onClick={() => handleDeleteClick(card)}
                                    className="p-2 rounded-xl bg-red-500/20 hover:bg-red-500/40 backdrop-blur-md border border-red-400/20 text-red-200 hover:text-red-100 transition-colors"
                                    title="Delete card"
                                    aria-label={`Delete ${card.name}`}
                                >
                                    <Trash2 className="w-4 h-4" />
                                </button>
                            </div>

                            <Link href={`/credit-cards/${card.id}`} className="block h-full">
                                <div className={clsx(
                                    "relative min-h-[296px] h-full rounded-3xl p-6 flex flex-col gap-5 shadow-2xl overflow-hidden transition-transform group-hover:scale-[1.02] border",
                                    "bg-gradient-to-br",
                                    getCardGradient(index)
                                )}>
                                    {/* Noise Texture / Pattern */}
                                    <div className="absolute inset-0 opacity-20 bg-[url('https://grainy-gradients.vercel.app/noise.svg')] mix-blend-overlay pointer-events-none"></div>
                                    <div className="absolute -top-24 -right-24 w-48 h-48 bg-white/5 rounded-full blur-3xl pointer-events-none" />

                                    {/* Top Row: Bank & Chip */}
                                    <div className="relative z-10 flex justify-between items-start pr-20">
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-3 mb-3">
                                                {/* Chip */}
                                                <div className="w-11 h-8 bg-gradient-to-br from-yellow-200 to-yellow-500 rounded-md shadow-inner flex items-center justify-center opacity-90 shrink-0">
                                                    <div className="w-8 h-[1px] bg-black/20 rounded-full" />
                                                </div>
                                                <Wifi className="w-6 h-6 text-white/25 rotate-90 shrink-0" />
                                                {card.isIncognito && (
                                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/30 shrink-0">
                                                        <EyeOff className="w-3 h-3" /> Incognito
                                                    </span>
                                                )}
                                            </div>
                                            <h3 className="text-lg font-bold text-white tracking-wider uppercase opacity-90 truncate">
                                                {card.bankName || card.name}
                                            </h3>
                                            {card.bankName && card.name && card.name !== card.bankName && (
                                                <p className="text-xs text-white/50 truncate mt-0.5">{card.name}</p>
                                            )}
                                        </div>
                                    </div>

                                    {/* Middle: Number & Utilization */}
                                    <div className="relative z-10 space-y-3">
                                        <div className="text-base sm:text-lg font-mono text-white/80 tracking-wider flex items-center gap-2.5 sm:gap-3 flex-wrap">
                                            <span>****</span>
                                            <span>****</span>
                                            <span>****</span>
                                            <span className="text-white font-semibold">{card.lastFourDigits || 'CARD'}</span>
                                        </div>

                                        {/* Liquid Progress Bar for Utilization */}
                                        <div>
                                            <div className="flex justify-between text-xs text-white/60 mb-1.5 font-medium">
                                                <span>Limit Used</span>
                                                <span className={utilization > 80 ? 'text-red-300' : utilization > 70 ? 'text-amber-300' : 'text-white'}>
                                                    {Math.round(utilization)}%
                                                </span>
                                            </div>
                                            <div className="h-2.5 bg-black/30 rounded-full overflow-hidden backdrop-blur-sm border border-white/5 relative">
                                                <motion.div 
                                                    initial={{ width: 0 }}
                                                    animate={{ width: `${Math.min(Math.max(utilization, 0), 100)}%` }}
                                                    className={clsx(
                                                        "h-full rounded-full relative",
                                                        utilization > 80 ? "bg-gradient-to-r from-red-600 to-red-500" : "bg-gradient-to-r from-blue-400 to-cyan-400"
                                                    )}
                                                >
                                                    <div className="absolute inset-0 bg-white/20" style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0% 100%)' }} />
                                                </motion.div>
                                            </div>
                                        </div>
                                    </div>

                                    {/* Bottom: Outstanding & Due Date */}
                                    <div className="relative z-10 flex justify-between items-end gap-3 mt-auto pt-4 border-t border-white/10">
                                        <div className="min-w-0">
                                            <div className="text-[10px] text-white/50 uppercase font-bold tracking-wider mb-0.5">Outstanding</div>
                                            <div className="text-xl sm:text-2xl font-bold font-mono text-white tracking-tight tabular-nums truncate">
                                                ₹{outstanding.toLocaleString('en-IN')}
                                            </div>
                                        </div>
                                        <div className="text-right shrink-0">
                                            <div className="flex items-center gap-1 text-[10px] text-white/50 uppercase font-bold tracking-wider justify-end mb-0.5">
                                                <Calendar className="w-3 h-3" /> Due Date
                                            </div>
                                            <div className="text-sm font-semibold text-white/90 whitespace-nowrap">
                                                {formatOrdinalDay(card.paymentDueDay)}
                                            </div>
                                        </div>
                                    </div>

                                </div>
                            </Link>
                        </motion.div>
                    );
                })}
                
                {activeCards.length === 0 && (
                     <div className="col-span-full py-16 text-center border-2 border-dashed border-gray-800 rounded-3xl text-gray-500">
                        <div className="w-16 h-16 bg-gray-900 rounded-full flex items-center justify-center mx-auto mb-4">
                            <CreditCard className="h-8 w-8 text-gray-600" />
                        </div>
                        <p>No credit cards linked yet.</p>
                        <button onClick={handleOpenCreate} className="mt-4 text-purple-400 font-bold hover:underline">
                            Link a Credit Card
                        </button>
                    </div>
                )}
            </div>
        )}

        <CreditCardModal
          isOpen={isModalOpen}
          onClose={handleCloseModal}
          onSubmit={handleSubmit}
          initialData={editingCard}
        />

        <ConfirmationModal
          isOpen={confirmModal.isOpen}
          onClose={() => setConfirmModal(prev => ({ ...prev, isOpen: false }))}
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
