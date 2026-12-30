'use client';

import { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  Plus,
  Pencil,
  Trash2,
  Wifi,
  CreditCard,
  Wallet,
  PiggyBank,
  EyeOff,
  Landmark,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import AccountModal from '../../components/AccountModal';
import ConfirmationModal from '../../components/ConfirmationModal';
import { useAccounts } from '../../hooks/useLocalData';
import { accountService } from '../../lib/localdb-services';
import { events, EVENTS } from '../../lib/events';
import { fadeInUp, staggerContainer } from '../../lib/motion';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function AccountsPage() {
  const router = useRouter();
  const { accounts, loading, updateAccount, deleteAccount, refresh } = useAccounts({
    includeIncognito: true,
  });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<any>(null);
  const [showArchived, setShowArchived] = useState(false);

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
    isDangerous: false,
    confirmText: 'Confirm',
  });

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived),
    [accounts]
  );
  const archivedAccounts = useMemo(
    () => accounts.filter((a) => a.isArchived),
    [accounts]
  );
  const displayedAccounts = showArchived ? archivedAccounts : activeAccounts;

  const totalCash = useMemo(
    () =>
      activeAccounts
        .filter((a) => a.type !== 'CREDIT_CARD')
        .reduce((s, a) => s + Number(a.balance || 0), 0),
    [activeAccounts]
  );
  const piggyAccount = activeAccounts.find((a) => a.isPiggyBank);
  const incognitoCount = activeAccounts.filter((a) => a.isIncognito).length;

  const handleCreate = () => {
    setEditingAccount(null);
    setIsModalOpen(true);
  };

  const handleEdit = (account: any) => {
    setEditingAccount(account);
    setIsModalOpen(true);
  };

  const handleDeleteClick = (id: string) => {
    setConfirmModal({
      isOpen: true,
      title: 'Delete Account?',
      message:
        'Are you sure you want to delete this account? This action cannot be undone.',
      isDangerous: true,
      confirmText: 'Delete',
      onConfirm: () => handleDelete(id),
    });
  };

  const handleTogglePiggy = async (account: any) => {
    try {
      await accountService.setPiggyBank(account.isPiggyBank ? null : account.id);
      events.emit(EVENTS.ACCOUNTS_CHANGED);
    } catch (e) {
      console.error(e);
      alert('Failed to update piggy bank');
    }
  };

  const handleToggleIncognito = async (account: any) => {
    try {
      await updateAccount(account.id, { isIncognito: !account.isIncognito });
    } catch (e) {
      console.error(e);
      alert('Failed to update incognito status');
    }
  };

  const handleArchive = async (id: string) => {
    try {
      await updateAccount(id, { isArchived: true });
    } catch (e) {
      console.error(e);
      alert('Failed to archive account');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      const hasTransactions = await accountService.hasTransactions(id);
      if (hasTransactions) {
        setTimeout(() => {
          setConfirmModal({
            isOpen: true,
            title: 'Cannot Delete Account',
            message:
              'This account has linked transactions and cannot be permanently deleted. Would you like to ARCHIVE it instead?',
            isDangerous: false,
            confirmText: 'Archive Instead',
            onConfirm: () => handleArchive(id),
          });
        }, 200);
      } else {
        await deleteAccount(id);
      }
    } catch (error) {
      console.error('Failed to delete account', error);
      alert('Failed to delete account');
    }
  };

  const handleSubmit = async (data: any) => {
    try {
      if (editingAccount) {
        await updateAccount(editingAccount.id, data);
      } else {
        await accountService.create(data);
        await refresh();
      }
      setIsModalOpen(false);
    } catch (error) {
      console.error('Failed to save account', error);
      throw error;
    }
  };

  const getCardStyle = (account: any, index: number) => {
    if (account.type === 'CREDIT_CARD') {
      return 'from-[#1f1f24] to-[#0e0e11] border-white/10';
    }
    if (account.type === 'CASH_RESERVE' || account.type === 'WALLET') {
      return 'from-emerald-900/80 to-slate-950 border-emerald-500/20';
    }
    if (account.type === 'INVESTMENT') {
      return 'from-indigo-900/80 to-purple-950 border-indigo-500/20';
    }
    const gradients = [
      'from-blue-900/80 to-slate-950 border-blue-500/20',
      'from-purple-900/80 to-slate-950 border-purple-500/20',
      'from-cyan-900/80 to-slate-950 border-cyan-500/20',
    ];
    return gradients[index % gradients.length];
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.07] via-emerald-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Accounts" backUrl="/finances" />

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight">Accounts</h1>
            <p className="text-sm text-gray-400 mt-1">
              Manage bank accounts, wallets, piggy bank, and incognito vaults.
            </p>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            {archivedAccounts.length > 0 && (
              <div className="flex bg-[#1c1c1e]/80 backdrop-blur-xl p-1 rounded-2xl border border-white/5">
                <button
                  onClick={() => setShowArchived(false)}
                  className={clsx(
                    'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all',
                    !showArchived ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
                  )}
                >
                  Active ({activeAccounts.length})
                </button>
                <button
                  onClick={() => setShowArchived(true)}
                  className={clsx(
                    'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all',
                    showArchived ? 'bg-white/15 text-white' : 'text-gray-400 hover:text-white'
                  )}
                >
                  Archived ({archivedAccounts.length})
                </button>
              </div>
            )}
            <button
              onClick={handleCreate}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-blue-900/30 hover:opacity-95 transition-all active:scale-95 shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add Account</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl p-5 shadow-xl shadow-blue-950/30">
            <div className="flex items-center justify-between">
              <span className="text-blue-100 text-[11px] font-bold uppercase tracking-wider">
                Total Cash
              </span>
              <Landmark className="w-4 h-4 text-white/90" />
            </div>
            <p className="text-3xl font-bold font-mono tabular-nums text-white mt-3">
              {fmtINR(totalCash)}
            </p>
            <p className="text-[11px] text-blue-100/80 mt-1">
              {activeAccounts.length} active account{activeAccounts.length === 1 ? '' : 's'}
            </p>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Piggy Bank
              </span>
              <PiggyBank className="w-4 h-4 text-purple-400" />
            </div>
            <div className="mt-2">
              <p className="text-lg font-bold text-white truncate">
                {piggyAccount ? piggyAccount.name : 'Not set'}
              </p>
              <p className="text-[11px] font-mono text-gray-500 mt-0.5">
                {piggyAccount ? fmtINR(piggyAccount.balance || 0) : 'Tap Set as piggy below'}
              </p>
            </div>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Incognito
              </span>
              <EyeOff className="w-4 h-4 text-amber-400" />
            </div>
            <div className="mt-2">
              <p className="text-lg font-bold font-mono text-white">
                {incognitoCount} vault{incognitoCount === 1 ? '' : 's'}
              </p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                Hidden when incognito is off
              </p>
            </div>
          </div>
        </div>

        {/* Account Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-56 w-full bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse"
              />
            ))}
          </div>
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {!showArchived && (
              <motion.button
                variants={fadeInUp}
                onClick={handleCreate}
                className="group relative h-56 rounded-3xl border border-dashed border-white/15 bg-[#1c1c1e]/40 hover:bg-[#1c1c1e]/80 hover:border-blue-500/40 transition-all flex flex-col items-center justify-center gap-3 active:scale-[0.99]"
              >
                <div className="w-12 h-12 rounded-2xl bg-white/5 group-hover:bg-gradient-to-br group-hover:from-blue-500 group-hover:to-purple-600 flex items-center justify-center transition-all">
                  <Plus className="h-6 w-6 text-gray-400 group-hover:text-white" />
                </div>
                <span className="text-sm font-semibold text-gray-400 group-hover:text-white">
                  Add New Account
                </span>
              </motion.button>
            )}

            {displayedAccounts.map((account, index) => (
              <motion.div
                key={account.id}
                variants={fadeInUp}
                onClick={() => router.push(`/accounts/${account.id}`)}
                className={clsx(
                  'relative h-56 rounded-3xl p-6 flex flex-col justify-between shadow-2xl overflow-hidden cursor-pointer group border bg-gradient-to-br backdrop-blur-xl transition-all hover:scale-[1.01] active:scale-[0.99]',
                  getCardStyle(account, index),
                  account.isPiggyBank && 'ring-2 ring-purple-400/50'
                )}
              >
                <div className="absolute -right-10 -top-10 w-40 h-40 bg-white/5 rounded-full blur-3xl pointer-events-none" />

                <div className="relative z-10 flex justify-between items-start gap-2">
                  <div className="flex items-center gap-2 text-white/75 min-w-0">
                    {account.type === 'CREDIT_CARD' ? (
                      <CreditCard className="w-4 h-4 shrink-0" />
                    ) : (
                      <Wallet className="w-4 h-4 shrink-0" />
                    )}
                    <span className="text-[11px] font-bold tracking-widest uppercase opacity-80 truncate">
                      {account.type.replace('_', ' ')}
                    </span>
                    {account.isIncognito && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/30 shrink-0">
                        <EyeOff className="w-3 h-3" /> Incognito
                      </span>
                    )}
                  </div>

                  <div
                    className="flex gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 transition-opacity shrink-0"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleIncognito(account)}
                      aria-pressed={!!account.isIncognito}
                      title={account.isIncognito ? 'Remove Incognito' : 'Mark as Incognito'}
                      className={clsx(
                        'p-1.5 rounded-xl transition-colors',
                        account.isIncognito
                          ? 'bg-amber-500/30 text-amber-100 hover:bg-amber-500/40'
                          : 'bg-black/30 hover:bg-black/50 text-white/80'
                      )}
                    >
                      <EyeOff className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleEdit(account)}
                      className="p-1.5 bg-black/30 hover:bg-black/50 rounded-xl text-white/80"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteClick(account.id)}
                      className="p-1.5 bg-red-500/20 hover:bg-red-500/40 rounded-xl text-red-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="relative z-10 space-y-1">
                  <div className="w-9 h-6 rounded-md bg-gradient-to-br from-yellow-200 to-yellow-500 opacity-85 mb-3 shadow-sm flex items-center justify-center">
                    <div className="w-6 h-px bg-black/20 rounded-full" />
                  </div>
                  <h3 className="text-xl font-bold text-white tracking-wide truncate">
                    {account.name}
                  </h3>
                  <p className="text-white/50 text-xs font-mono tracking-wider">
                    •••• {account.id.slice(-4).toUpperCase()}
                  </p>
                </div>

                <div className="relative z-10 flex justify-between items-end mt-3">
                  <div>
                    <span className="text-[10px] text-white/50 uppercase block font-bold tracking-wider">
                      Balance
                    </span>
                    <span
                      className={clsx(
                        'text-xl font-mono font-bold tabular-nums tracking-tight',
                        (account.balance || 0) < 0 ? 'text-red-300' : 'text-white'
                      )}
                    >
                      {account.currency || '₹'} {Number(account.balance || 0).toLocaleString('en-IN')}
                    </span>
                  </div>

                  {account.type !== 'CREDIT_CARD' ? (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleTogglePiggy(account);
                      }}
                      aria-pressed={!!account.isPiggyBank}
                      className={clsx(
                        'flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold border transition-colors',
                        account.isPiggyBank
                          ? 'bg-purple-500/30 border-purple-400/50 text-purple-100'
                          : 'bg-black/25 border-white/10 text-white/65 hover:text-white hover:bg-black/45'
                      )}
                    >
                      <PiggyBank className="w-3.5 h-3.5" />
                      {account.isPiggyBank ? 'Piggy' : 'Set piggy'}
                    </button>
                  ) : (
                    <Wifi className="w-5 h-5 text-white/30 rotate-90" />
                  )}
                </div>
              </motion.div>
            ))}
          </motion.div>
        )}

        <AccountModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSubmit={handleSubmit}
          initialData={editingAccount}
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
