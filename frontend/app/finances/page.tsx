'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import { useAccounts, useLoans, useCreditCards } from '../../hooks/useLocalData';
import {
  calculateTotalLiquidCash,
  calculateTotalCreditCardDebt,
  calculateAvailableBalance,
  calculateTotalLoanOutstanding,
} from '../../lib/financial-math';
import { motion } from 'framer-motion';
import {
  Wallet,
  CreditCard,
  Landmark,
  Plus,
  ChevronRight,
  ShieldCheck,
  TrendingDown,
  PiggyBank,
} from 'lucide-react';
import clsx from 'clsx';
import { staggerContainer, fadeInUp } from '../../lib/motion';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function FinancesPage() {
  const { accounts: allAccounts, loading: accountsLoading } = useAccounts();
  const { loans, loading: loansLoading } = useLoans();
  const { creditCards, loading: cardsLoading } = useCreditCards();

  const loading = accountsLoading || loansLoading || cardsLoading;

  const { bankAccounts, activeLoans, activeCreditCards } = useMemo(() => {
    const banks = allAccounts.filter(
      (a) => a.type !== 'CREDIT_CARD' && !a.isArchived
    );
    const openLoans = loans.filter((l) => !l.isArchived && l.status !== 'CLOSED');
    const cards = creditCards.filter((c) => !c.isArchived);

    return {
      bankAccounts: banks,
      activeLoans: openLoans,
      activeCreditCards: cards,
    };
  }, [allAccounts, loans, creditCards]);

  const totalLiquidCash = calculateTotalLiquidCash(bankAccounts);
  const totalCreditCardDebt = calculateTotalCreditCardDebt(activeCreditCards);
  const availableBalance = calculateAvailableBalance(bankAccounts, activeCreditCards);
  const totalLoanOutstanding = calculateTotalLoanOutstanding(activeLoans);
  const totalDebt = totalCreditCardDebt + totalLoanOutstanding;

  const totalCreditLimit = useMemo(
    () => activeCreditCards.reduce((sum, c) => sum + (c.creditLimit || 0), 0),
    [activeCreditCards]
  );
  const overallUtilization =
    totalCreditLimit > 0 ? (totalCreditCardDebt / totalCreditLimit) * 100 : 0;

  const positionBase = Math.max(totalLiquidCash + totalDebt, 1);
  const cashSharePct = (totalLiquidCash / positionBase) * 100;

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip selection:bg-purple-500 selection:text-white">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-blue-600/[0.07] via-purple-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 md:pt-6 relative z-10">
        <NativeHeader title="My Finance" />

        {/* Desktop Header */}
        <div className="hidden md:flex items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight">My Finance</h1>
            <p className="text-sm text-gray-400 mt-1">
              Manage your bank accounts, credit cards, and active loans in one place.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/accounts"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 hover:border-white/15 hover:bg-white/10 text-xs font-semibold text-gray-200 transition-all"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-400" /> Accounts
            </Link>
            <Link
              href="/credit-cards"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 hover:border-white/15 hover:bg-white/10 text-xs font-semibold text-gray-200 transition-all"
            >
              <CreditCard className="w-3.5 h-3.5 text-amber-400" /> Cards
            </Link>
            <Link
              href="/loans"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-xs font-bold text-white shadow-lg shadow-purple-900/25 hover:opacity-95 transition-all"
            >
              <Landmark className="w-3.5 h-3.5" /> Loans
            </Link>
          </div>
        </div>

        {/* Hero KPI Grid (4 cards) */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {/* Available Balance */}
          <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl p-5 shadow-xl shadow-blue-950/30 relative overflow-hidden">
            <div className="absolute -top-10 -right-10 w-28 h-28 bg-white/10 rounded-full blur-2xl pointer-events-none" />
            <div className="relative z-10 flex flex-col justify-between h-full min-h-[116px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-blue-100 text-xs font-bold uppercase tracking-wider">
                  Available Cash
                </span>
                <div className="p-1.5 bg-white/15 rounded-xl backdrop-blur-md">
                  <Wallet className="w-4 h-4 text-white" />
                </div>
              </div>
              {loading ? (
                <div className="h-8 w-32 bg-white/20 rounded-lg animate-pulse mt-3" />
              ) : (
                <div className="mt-3">
                  <div className="text-3xl font-bold font-mono tabular-nums tracking-tight text-white">
                    {fmtINR(availableBalance)}
                  </div>
                  <p className="text-[11px] text-blue-100/80 mt-1">
                    Liquid cash minus card due
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Liquid Cash */}
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 shadow-xl flex flex-col justify-between min-h-[116px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-400 text-[11px] font-bold uppercase tracking-wider">
                Cash Assets
              </span>
              <div className="p-1.5 bg-emerald-500/15 rounded-xl text-emerald-400">
                <PiggyBank className="w-4 h-4" />
              </div>
            </div>
            {loading ? (
              <div className="h-7 w-24 bg-white/10 rounded-lg animate-pulse mt-3" />
            ) : (
              <div className="mt-3">
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white truncate">
                  {fmtINR(totalLiquidCash)}
                </div>
                <p className="text-[11px] text-gray-500 mt-1">
                  {bankAccounts.length} active account
                  {bankAccounts.length === 1 ? '' : 's'}
                </p>
              </div>
            )}
          </div>

          {/* Credit Card Due */}
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 shadow-xl flex flex-col justify-between min-h-[116px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-400 text-[11px] font-bold uppercase tracking-wider">
                Card Due
              </span>
              <div className="p-1.5 bg-amber-500/15 rounded-xl text-amber-400">
                <CreditCard className="w-4 h-4" />
              </div>
            </div>
            {loading ? (
              <div className="h-7 w-24 bg-white/10 rounded-lg animate-pulse mt-3" />
            ) : (
              <div className="mt-3">
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white truncate">
                  {fmtINR(totalCreditCardDebt)}
                </div>
                {totalCreditLimit > 0 ? (
                  <div className="mt-1.5 space-y-1">
                    <div className="w-full h-1 bg-white/5 rounded-full overflow-hidden">
                      <div
                        className={clsx(
                          'h-full rounded-full transition-all duration-700',
                          overallUtilization >= 70
                            ? 'bg-red-500'
                            : overallUtilization >= 30
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                        )}
                        style={{ width: `${Math.min(100, overallUtilization)}%` }}
                      />
                    </div>
                    <p className="text-[10px] font-mono text-gray-500">
                      {overallUtilization.toFixed(0)}% of {fmtINR(totalCreditLimit)} limit
                    </p>
                  </div>
                ) : (
                  <p className="text-[11px] text-gray-500 mt-1">
                    {activeCreditCards.length} active card
                    {activeCreditCards.length === 1 ? '' : 's'}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Loans Outstanding */}
          <div className="col-span-2 lg:col-span-1 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 shadow-xl flex flex-col justify-between min-h-[116px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-gray-400 text-[11px] font-bold uppercase tracking-wider">
                Loans Left
              </span>
              <div className="p-1.5 bg-purple-500/15 rounded-xl text-purple-400">
                <Landmark className="w-4 h-4" />
              </div>
            </div>
            {loading ? (
              <div className="h-7 w-24 bg-white/10 rounded-lg animate-pulse mt-3" />
            ) : (
              <div className="mt-3">
                <div className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white truncate">
                  {fmtINR(totalLoanOutstanding)}
                </div>
                <p className="text-[11px] text-gray-500 mt-1">
                  {activeLoans.length} active loan{activeLoans.length === 1 ? '' : 's'}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Balance vs Debt Visual Ratio Bar */}
        {!loading && (totalLiquidCash > 0 || totalDebt > 0) && (
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 shadow-xl">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                {totalLiquidCash >= totalDebt ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                ) : (
                  <TrendingDown className="w-4 h-4 text-amber-400" />
                )}
                <span className="text-xs font-bold uppercase tracking-wider text-gray-300">
                  Cash vs Total Liabilities
                </span>
              </div>
              <div className="flex items-center gap-4 text-xs font-mono">
                <span className="text-emerald-400">
                  Cash {fmtINR(totalLiquidCash)}
                </span>
                <span className="text-gray-600">·</span>
                <span className="text-rose-400">
                  Total Debt {fmtINR(totalDebt)}
                </span>
              </div>
            </div>
            <div className="h-2.5 w-full rounded-full bg-rose-500/35 overflow-hidden flex">
              <div
                className="h-full bg-gradient-to-r from-emerald-400 to-blue-500 transition-all duration-700"
                style={{ width: `${cashSharePct}%` }}
              />
            </div>
          </div>
        )}

        {/* Main 2-Column Accounts / Cards & Loans Grid */}
        <motion.div
          variants={staggerContainer}
          initial="initial"
          animate="animate"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5"
        >
          {/* Left: Bank Accounts */}
          <motion.section variants={fadeInUp} className="lg:col-span-6 space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="text-lg font-bold flex items-center gap-2 text-white">
                <Wallet className="h-5 w-5 text-emerald-400" />
                Bank Accounts
              </h2>
              <Link
                href="/accounts"
                className="flex items-center gap-1 px-3 py-1.5 bg-[#1c1c1e]/80 hover:bg-white/10 rounded-xl border border-white/5 text-xs font-semibold text-gray-300 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" /> Manage
              </Link>
            </div>

            <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl overflow-hidden shadow-2xl divide-y divide-white/5">
              {loading ? (
                [1, 2, 3].map((i) => (
                  <div key={i} className="p-4 flex justify-between items-center animate-pulse">
                    <div className="flex items-center gap-3.5">
                      <div className="w-10 h-10 rounded-2xl bg-white/10" />
                      <div className="space-y-2">
                        <div className="h-4 w-32 bg-white/10 rounded" />
                        <div className="h-3 w-20 bg-white/5 rounded" />
                      </div>
                    </div>
                    <div className="h-5 w-20 bg-white/10 rounded" />
                  </div>
                ))
              ) : bankAccounts.length === 0 ? (
                <div className="p-10 text-center space-y-3">
                  <p className="text-sm text-gray-500">No bank accounts added yet</p>
                  <Link
                    href="/accounts"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-blue-500 to-purple-600 text-xs font-bold text-white"
                  >
                    <Plus className="w-4 h-4" /> Add Account
                  </Link>
                </div>
              ) : (
                bankAccounts.map((account) => {
                  const bal = Number(account.balance || 0);
                  const share =
                    totalLiquidCash > 0 ? Math.max(0, (bal / totalLiquidCash) * 100) : 0;
                  return (
                    <Link
                      key={account.id}
                      href={`/accounts/${account.id}`}
                      className="block p-4 hover:bg-white/[0.04] transition-colors group active:bg-white/[0.07]"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 border border-emerald-500/15 flex items-center justify-center text-emerald-400 shrink-0">
                            <Wallet className="w-5 h-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-white text-sm truncate">
                                {account.name}
                              </span>
                              {account.isPiggyBank && (
                                <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                  Piggy
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-gray-500 capitalize">
                              {account.type?.replace('_', ' ').toLowerCase()}
                              {totalLiquidCash > 0 && ` · ${share.toFixed(0)}% of cash`}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={clsx(
                              'font-mono font-bold tabular-nums text-sm',
                              bal < 0 ? 'text-red-400' : 'text-white'
                            )}
                          >
                            {fmtINR(bal)}
                          </span>
                          <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-gray-300 transition-colors" />
                        </div>
                      </div>
                      {totalLiquidCash > 0 && bal > 0 && (
                        <div className="mt-2.5 ml-13 h-1 bg-white/5 rounded-full overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-blue-500 transition-all duration-700"
                            style={{ width: `${Math.min(100, share)}%` }}
                          />
                        </div>
                      )}
                    </Link>
                  );
                })
              )}
            </div>
          </motion.section>

          {/* Right: Credit Cards + Loans */}
          <div className="lg:col-span-6 space-y-6">
            {/* Credit Cards */}
            <motion.section variants={fadeInUp} className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-lg font-bold flex items-center gap-2 text-white">
                  <CreditCard className="h-5 w-5 text-amber-400" />
                  Credit Cards
                </h2>
                <Link
                  href="/credit-cards"
                  className="flex items-center gap-1 px-3 py-1.5 bg-[#1c1c1e]/80 hover:bg-white/10 rounded-xl border border-white/5 text-xs font-semibold text-gray-300 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" /> Manage
                </Link>
              </div>

              <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl overflow-hidden shadow-2xl divide-y divide-white/5">
                {loading ? (
                  <div className="p-4 h-20 animate-pulse bg-white/[0.02]" />
                ) : activeCreditCards.length === 0 ? (
                  <div className="p-8 text-center text-gray-500 text-sm">
                    No credit cards added
                  </div>
                ) : (
                  activeCreditCards.map((card) => {
                    const due = Number(card.currentOutstanding || 0);
                    const limit = Number(card.creditLimit || 0);
                    const util = limit > 0 ? (due / limit) * 100 : 0;
                    return (
                      <Link
                        key={card.id}
                        href={`/credit-cards/${card.id}`}
                        className="block p-4 hover:bg-white/[0.04] transition-colors group"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-10 h-10 rounded-2xl bg-amber-500/15 border border-amber-500/15 flex items-center justify-center text-amber-400 shrink-0">
                              <CreditCard className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-white text-sm truncate">
                                {card.bankName || card.name}
                              </div>
                              <div className="text-xs text-gray-500 truncate">
                                {card.name}
                                {card.lastFourDigits ? ` · ••${card.lastFourDigits}` : ''}
                                {card.paymentDueDay ? ` · Due ${card.paymentDueDay}th` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <div className="text-[10px] text-gray-500 uppercase font-bold">
                                Due
                              </div>
                              <div className="font-mono font-bold text-white text-sm tabular-nums">
                                {fmtINR(due)}
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-gray-300" />
                          </div>
                        </div>
                        {limit > 0 && (
                          <div className="mt-2.5 ml-13 space-y-1">
                            <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                              <div
                                className={clsx(
                                  'h-full rounded-full transition-all duration-700',
                                  util >= 70
                                    ? 'bg-red-500'
                                    : util >= 30
                                    ? 'bg-amber-400'
                                    : 'bg-emerald-400'
                                )}
                                style={{ width: `${Math.min(100, util)}%` }}
                              />
                            </div>
                            <div className="flex justify-between text-[10px] font-mono text-gray-500">
                              <span>{util.toFixed(0)}% utilized</span>
                              <span>Limit {fmtINR(limit)}</span>
                            </div>
                          </div>
                        )}
                      </Link>
                    );
                  })
                )}
              </div>
            </motion.section>

            {/* Active Loans */}
            <motion.section variants={fadeInUp} className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-lg font-bold flex items-center gap-2 text-white">
                  <Landmark className="h-5 w-5 text-purple-400" />
                  Active Loans
                </h2>
                <Link
                  href="/loans"
                  className="flex items-center gap-1 px-3 py-1.5 bg-[#1c1c1e]/80 hover:bg-white/10 rounded-xl border border-white/5 text-xs font-semibold text-gray-300 transition-colors"
                >
                  <Plus className="h-3.5 w-3.5" /> Manage
                </Link>
              </div>

              <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl overflow-hidden shadow-2xl divide-y divide-white/5">
                {loading ? (
                  <div className="p-4 h-20 animate-pulse bg-white/[0.02]" />
                ) : activeLoans.length === 0 ? (
                  <div className="p-8 text-center text-gray-500 text-sm">
                    No active loans
                  </div>
                ) : (
                  activeLoans.map((loan) => {
                    const principal = Number(loan.principal || 0);
                    const outstanding = Number(loan.outstandingPrincipal || 0);
                    const repaidPct =
                      principal > 0
                        ? Math.max(0, Math.min(100, ((principal - outstanding) / principal) * 100))
                        : 0;
                    return (
                      <Link
                        key={loan.id}
                        href={`/loans/${loan.id}`}
                        className="block p-4 hover:bg-white/[0.04] transition-colors group"
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="w-10 h-10 rounded-2xl bg-purple-500/15 border border-purple-500/15 flex items-center justify-center text-purple-400 shrink-0">
                              <Landmark className="w-5 h-5" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-bold text-white text-sm truncate">
                                {loan.name}
                              </div>
                              <div className="text-xs text-gray-500 truncate">
                                {loan.lender || loan.type || 'Loan'}
                                {loan.interestRate ? ` · ${loan.interestRate}% APR` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <div className="text-[10px] text-gray-500 uppercase font-bold">
                                Left
                              </div>
                              <div className="font-mono font-bold text-white text-sm tabular-nums">
                                {fmtINR(outstanding)}
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-gray-300" />
                          </div>
                        </div>
                        {principal > 0 && (
                          <div className="mt-2.5 ml-13 space-y-1">
                            <div className="h-1 bg-white/5 rounded-full overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-purple-500 transition-all duration-700"
                                style={{ width: `${repaidPct}%` }}
                              />
                            </div>
                            <div className="flex justify-between text-[10px] font-mono text-gray-500">
                              <span>{repaidPct.toFixed(0)}% repaid</span>
                              <span>of {fmtINR(principal)}</span>
                            </div>
                          </div>
                        )}
                      </Link>
                    );
                  })
                )}
              </div>
            </motion.section>
          </div>
        </motion.div>
      </main>
    </div>
  );
}
