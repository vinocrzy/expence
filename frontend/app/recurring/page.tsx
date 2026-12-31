'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  RefreshCw,
  AlertCircle,
  CheckCircle,
  MoreHorizontal,
  Calendar,
  Clock,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { differenceInDays } from 'date-fns';
import clsx from 'clsx';
import {
  recurringService,
  accountService,
  getHouseholdId,
} from '@/lib/localdb-services';
import { events, EVENTS } from '@/lib/events';
import { RecurringTransaction, Account } from '@/lib/db-types';
import RecurringModal from '@/components/RecurringModal';
import NativeHeader from '@/components/dashboard/NativeHeader';
import Select from '@/components/ui/Select';
import { useSearchParams } from 'next/navigation';
import Navbar from '@/components/Navbar';
import { fadeInUp, staggerContainer } from '@/lib/motion';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function RecurringPage() {
  const searchParams = useSearchParams();
  const [items, setItems] = useState<RecurringTransaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RecurringTransaction | undefined>(
    undefined
  );
  const [loading, setLoading] = useState(true);

  const [payModalOpen, setPayModalOpen] = useState(false);
  const [itemToPay, setItemToPay] = useState<RecurringTransaction | null>(null);
  const [selectedPayAccount, setSelectedPayAccount] = useState('');

  const loadData = async () => {
    try {
      const householdId = await getHouseholdId();
      const [recurringData, accountsData] = await Promise.all([
        recurringService.getAllActive(householdId),
        accountService.getAllActive(householdId),
      ]);
      recurringData.sort(
        (a, b) =>
          new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime()
      );
      setItems(recurringData);
      setAccounts(accountsData);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    const unsubs = [
      events.on(EVENTS.RECURRING_CHANGED, loadData),
      events.on(EVENTS.ACCOUNTS_CHANGED, loadData),
      events.on(EVENTS.CREDIT_CARDS_CHANGED, loadData),
      events.on(EVENTS.SETTINGS_CHANGED, loadData),
    ];
    return () => unsubs.forEach((fn) => fn());
  }, []);

  useEffect(() => {
    const action = searchParams.get('action');
    if (action === 'add') {
      setEditingItem(undefined);
      setIsModalOpen(true);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [searchParams]);

  const initiatePayment = (item: RecurringTransaction) => {
    setItemToPay(item);
    setSelectedPayAccount(item.accountId || '');
    setPayModalOpen(true);
  };

  const confirmPayment = async () => {
    if (!itemToPay) return;
    if (!selectedPayAccount) {
      alert('Please select an account to pay from');
      return;
    }
    try {
      await recurringService.processPayment(itemToPay.id, selectedPayAccount);
      await loadData();
      setPayModalOpen(false);
      setItemToPay(null);
    } catch (e) {
      alert('Payment failed');
      console.error(e);
    }
  };

  const stats = useMemo(() => {
    let monthlyTotal = 0;
    let dueSoon = 0;
    let overdue = 0;
    for (const item of items) {
      if (item.type !== 'INCOME') {
        if (item.frequency === 'MONTHLY') monthlyTotal += item.amount;
        else if (item.frequency === 'YEARLY') monthlyTotal += item.amount / 12;
        else if (item.frequency === 'QUARTERLY') monthlyTotal += item.amount / 3;
        else if (item.frequency === 'WEEKLY') monthlyTotal += item.amount * 4.33;
        else if (item.frequency === 'DAILY') monthlyTotal += item.amount * 30;
      }
      const days = differenceInDays(new Date(item.nextDueDate), new Date());
      if (days < 0) overdue++;
      else if (days <= 7) dueSoon++;
    }
    return { monthlyTotal, dueSoon, overdue, count: items.length };
  }, [items]);

  const getStatusStyle = (days: number) => {
    if (days < 0)
      return 'text-red-400 bg-red-500/15 border-red-500/20';
    if (days <= 3)
      return 'text-amber-400 bg-amber-500/15 border-amber-500/20';
    return 'text-gray-300 bg-white/5 border-white/5';
  };

  const getStatusText = (days: number) => {
    if (days < 0) return `Overdue by ${Math.abs(days)}d`;
    if (days === 0) return 'Due Today';
    if (days === 1) return 'Due Tomorrow';
    return `In ${days} days`;
  };

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-emerald-600/[0.06] via-blue-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Subscriptions & EMIs" backUrl="/dashboard" />

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight">
              Subscriptions & EMIs
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Manage recurring bills, insurance, SIPs, and scheduled payments.
            </p>
          </div>
          <button
            onClick={() => {
              setEditingItem(undefined);
              setIsModalOpen(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/30 hover:opacity-95 transition-all active:scale-95 ml-auto shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Recurring</span>
          </button>
        </div>

        {/* Summary Strip */}
        <div className="grid grid-cols-3 gap-3">
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-white/5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span>Est. Monthly</span>
              <Calendar className="w-3.5 h-3.5 text-blue-400" />
            </div>
            <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-white mt-2 truncate">
              {fmtINR(stats.monthlyTotal)}
            </p>
          </div>
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-white/5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span>Due 7D</span>
              <Clock className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <p className="text-lg sm:text-2xl font-bold font-mono tabular-nums text-amber-400 mt-2">
              {stats.dueSoon}
            </p>
          </div>
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-white/5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span>Overdue</span>
              <AlertCircle className="w-3.5 h-3.5 text-red-400" />
            </div>
            <p
              className={clsx(
                'text-lg sm:text-2xl font-bold font-mono tabular-nums mt-2',
                stats.overdue > 0 ? 'text-red-400' : 'text-emerald-400'
              )}
            >
              {stats.overdue}
            </p>
          </div>
        </div>

        {/* List */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-36 bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse"
              />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="text-center py-16 px-6 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl border border-white/5 space-y-3">
            <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center mx-auto">
              <RefreshCw className="w-7 h-7 text-gray-500" />
            </div>
            <h3 className="text-lg font-bold text-white">No recurring schedules</h3>
            <p className="text-sm text-gray-400">
              Add subscriptions, insurance, EMIs, or recurring income.
            </p>
            <button
              onClick={() => {
                setEditingItem(undefined);
                setIsModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-xs font-bold text-white"
            >
              <Plus className="w-4 h-4" /> Add First Schedule
            </button>
          </div>
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            {items.map((item) => {
              const daysResult = differenceInDays(
                new Date(item.nextDueDate),
                new Date()
              );

              return (
                <motion.div
                  key={item.id}
                  variants={fadeInUp}
                  layout
                  className="bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border border-white/5 hover:border-white/10 transition-all shadow-xl flex flex-col justify-between gap-4"
                >
                  <div className="flex justify-between items-start gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-2xl flex items-center justify-center text-base font-bold bg-gradient-to-br from-blue-500/20 to-purple-600/20 border border-white/10 text-white shrink-0">
                        {item.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-white text-base truncate">
                          {item.name}
                        </h3>
                        <div className="flex items-center gap-1.5 text-xs text-gray-500 mt-0.5">
                          <span className="capitalize">
                            {item.frequency.toLowerCase()}
                          </span>
                          <span>·</span>
                          <span
                            className={
                              item.type === 'INCOME'
                                ? 'text-emerald-400 font-medium'
                                : 'text-gray-400'
                            }
                          >
                            {item.type}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-lg font-bold font-mono tabular-nums text-white">
                        {fmtINR(item.amount)}
                      </div>
                      <button
                        onClick={() => {
                          setEditingItem(item);
                          setIsModalOpen(true);
                        }}
                        className="text-gray-500 hover:text-white p-1.5 rounded-xl hover:bg-white/5 transition-colors"
                        title="Edit"
                      >
                        <MoreHorizontal className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 bg-black/30 p-3 rounded-2xl border border-white/5">
                    <div
                      className={clsx(
                        'text-[11px] font-bold flex items-center gap-1.5 px-2.5 py-1 rounded-xl border',
                        getStatusStyle(daysResult)
                      )}
                    >
                      <AlertCircle className="w-3.5 h-3.5" />
                      {getStatusText(daysResult)}
                    </div>

                    <button
                      onClick={() => initiatePayment(item)}
                      className={clsx(
                        'px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center gap-1.5',
                        daysResult <= 0
                          ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-lg shadow-purple-900/30'
                          : 'bg-white/5 text-white border border-white/10 hover:bg-white/10'
                      )}
                    >
                      <CheckCircle className="w-3.5 h-3.5" />
                      Mark Paid
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </main>

      <RecurringModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={loadData}
        editingItem={editingItem}
      />

      {payModalOpen && itemToPay && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="w-full max-w-sm bg-[#1c1c1e] rounded-3xl p-6 border border-white/10 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-white mb-1">Confirm Payment</h3>
            <p className="text-gray-400 text-sm mb-5">
              Paying <span className="text-white font-semibold">{itemToPay.name}</span>{' '}
              of{' '}
              <span className="text-white font-mono font-bold">
                {fmtINR(itemToPay.amount)}
              </span>
              .
            </p>

            <div className="mb-6">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5">
                Pay From Account
              </label>
              <Select
                value={selectedPayAccount}
                onChange={(val) => setSelectedPayAccount(val)}
                placeholder="Select Account"
                options={[
                  { value: '', label: 'Select Account' },
                  ...accounts.map((acc) => ({
                    value: acc.id,
                    label: `${acc.name} (${acc.currency})`,
                  })),
                ]}
                className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-white text-sm focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>

            <div className="flex gap-2.5">
              <button
                onClick={() => setPayModalOpen(false)}
                className="flex-1 py-3 rounded-2xl bg-white/5 hover:bg-white/10 text-white text-sm font-semibold border border-white/10 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={confirmPayment}
                className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold shadow-lg transition-all active:scale-95"
              >
                Confirm
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
