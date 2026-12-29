'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  Plus,
  Landmark,
  ShieldAlert,
  TrendingDown,
  Wallet,
  Calendar,
  ChevronRight,
  CheckCircle2,
} from 'lucide-react';
import Navbar from '../../components/Navbar';
import NativeHeader from '../../components/dashboard/NativeHeader';
import LoanModal from '../../components/LoanModal';
import { useLoans, useAccounts } from '../../hooks/useLocalData';
import {
  computeLedgerPosition,
  getGoldSnapshot,
  getNextLedgerDue,
  isLedgerMode,
} from '../../lib/loan-math';
import { fadeInUp, staggerContainer } from '../../lib/motion';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export default function LoansPage() {
  const { loans, loading: loansLoading, addLoan } = useLoans();
  const { accounts, loading: accountsLoading } = useAccounts();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'CLOSED' | 'ALL'>('ACTIVE');

  const loading = loansLoading || accountsLoading;

  const handleCreate = async (data: any) => {
    await addLoan(data);
  };

  const enrichedLoans = useMemo(() => {
    return loans
      .filter((l) => !l.isArchived)
      .map((loan) => {
        const ledger = isLedgerMode(loan.repaymentMode);
        const goldSnap =
          loan.goldDetails && loan.status !== 'CLOSED' ? getGoldSnapshot(loan) : null;
        const outstanding = ledger
          ? computeLedgerPosition(loan, new Date()).principal
          : Number(loan.outstandingPrincipal || 0);
        const principal = Number(loan.principal || 0);
        const progress =
          principal > 0
            ? Math.max(0, Math.min(100, ((principal - outstanding) / principal) * 100))
            : 0;
        const nextDue = ledger ? getNextLedgerDue(loan) : null;
        const monthlyObligation = ledger
          ? Number(nextDue?.amount ?? 0)
          : Number(loan.emiAmount || 0);

        return {
          loan,
          ledger,
          goldSnap,
          outstanding,
          principal,
          progress,
          nextDue,
          monthlyObligation,
        };
      });
  }, [loans]);

  const activeLoans = enrichedLoans.filter((x) => x.loan.status !== 'CLOSED');
  const closedLoans = enrichedLoans.filter((x) => x.loan.status === 'CLOSED');

  const totalOutstanding = activeLoans.reduce((s, x) => s + x.outstanding, 0);
  const totalPrincipal = activeLoans.reduce((s, x) => s + x.principal, 0);
  const totalRepaid = Math.max(0, totalPrincipal - totalOutstanding);
  const overallProgress = totalPrincipal > 0 ? (totalRepaid / totalPrincipal) * 100 : 0;
  const totalMonthlyEmi = activeLoans
    .filter((x) => !x.ledger)
    .reduce((s, x) => s + x.monthlyObligation, 0);
  const weightedRate =
    totalOutstanding > 0
      ? activeLoans.reduce((s, x) => s + x.outstanding * (x.loan.interestRate || 0), 0) /
        totalOutstanding
      : 0;

  const displayedLoans =
    statusFilter === 'ALL'
      ? enrichedLoans
      : statusFilter === 'CLOSED'
      ? closedLoans
      : activeLoans;

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-purple-600/[0.07] via-blue-600/[0.03] to-transparent" />
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-6 space-y-6 relative z-10">
        <NativeHeader title="Loans" />

        {/* Header */}
        <div className="flex items-center justify-between gap-4">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight">Loans</h1>
            <p className="text-sm text-gray-400 mt-1">
              Track outstanding principal, EMIs, gold LTV, and payoff progress.
            </p>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <div className="flex bg-[#1c1c1e]/80 backdrop-blur-xl p-1 rounded-2xl border border-white/5">
              {(
                [
                  { id: 'ACTIVE', label: `Active (${activeLoans.length})` },
                  { id: 'CLOSED', label: `Closed (${closedLoans.length})` },
                  { id: 'ALL', label: 'All' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={clsx(
                    'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap',
                    statusFilter === tab.id
                      ? 'bg-white/15 text-white'
                      : 'text-gray-400 hover:text-white'
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setIsModalOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/30 hover:opacity-95 transition-all active:scale-95 shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">New Loan</span>
            </button>
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="col-span-2 lg:col-span-1 bg-gradient-to-br from-blue-500 to-purple-600 rounded-3xl p-5 shadow-xl shadow-purple-950/30 relative overflow-hidden">
            <div className="absolute -top-10 -right-10 w-28 h-28 bg-white/10 rounded-full blur-2xl pointer-events-none" />
            <div className="relative z-10 flex flex-col justify-between min-h-[104px]">
              <div className="flex items-center justify-between">
                <span className="text-blue-100 text-[11px] font-bold uppercase tracking-wider">
                  Total Outstanding
                </span>
                <Landmark className="w-4 h-4 text-white/90" />
              </div>
              <div className="mt-3">
                <p className="text-3xl font-bold font-mono tabular-nums text-white">
                  {fmtINR(totalOutstanding)}
                </p>
                <p className="text-[11px] text-blue-100/80 font-mono mt-1">
                  {activeLoans.length} active loan{activeLoans.length === 1 ? '' : 's'}
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between min-h-[104px]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Repaid So Far
              </span>
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="mt-2">
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                {overallProgress.toFixed(0)}%
              </p>
              <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden mt-1.5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-700"
                  style={{ width: `${Math.min(100, overallProgress)}%` }}
                />
              </div>
              <p className="text-[10px] font-mono text-gray-500 mt-1">
                {fmtINR(totalRepaid)} of {fmtINR(totalPrincipal)}
              </p>
            </div>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between min-h-[104px]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Monthly EMIs
              </span>
              <Calendar className="w-4 h-4 text-blue-400" />
            </div>
            <div className="mt-2">
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white">
                {fmtINR(totalMonthlyEmi)}
              </p>
              <p className="text-[11px] text-gray-500 mt-1">Scheduled EMI loans</p>
            </div>
          </div>

          <div className="col-span-2 lg:col-span-1 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 sm:p-5 border border-white/5 flex flex-col justify-between min-h-[104px]">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                Avg Interest
              </span>
              <TrendingDown className="w-4 h-4 text-purple-400" />
            </div>
            <div className="mt-2">
              <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-purple-400">
                {weightedRate.toFixed(1)}%
              </p>
              <p className="text-[11px] text-gray-500 mt-1">Weighted APR</p>
            </div>
          </div>
        </div>

        {/* Loan Cards Grid */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-60 bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse"
              />
            ))}
          </div>
        ) : displayedLoans.length === 0 ? (
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl py-16 px-6 text-center space-y-3">
            <div className="w-14 h-14 bg-white/5 rounded-2xl flex items-center justify-center mx-auto">
              <Landmark className="h-7 w-7 text-gray-500" />
            </div>
            <p className="text-sm text-gray-400 font-medium">
              {statusFilter === 'CLOSED'
                ? 'No closed loans yet.'
                : 'No active loans tracked yet.'}
            </p>
            {statusFilter !== 'CLOSED' && (
              <button
                onClick={() => setIsModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-xs font-bold text-white"
              >
                <Plus className="w-4 h-4" /> Add a Loan
              </button>
            )}
          </div>
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {displayedLoans.map(
              ({ loan, ledger, goldSnap, outstanding, progress, nextDue }) => (
                <motion.div variants={fadeInUp} key={loan.id}>
                  <Link href={`/loans/${loan.id}`} className="block group h-full">
                    <div className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 hover:border-blue-500/30 transition-all shadow-2xl relative overflow-hidden flex flex-col justify-between h-full active:scale-[0.99]">
                      <div className="absolute -top-16 -right-16 w-40 h-40 bg-purple-500/10 rounded-full blur-3xl pointer-events-none" />

                      <div className="relative z-10">
                        <div className="flex justify-between items-start gap-2 mb-5">
                          <div className="min-w-0">
                            <h3 className="text-lg font-bold text-white group-hover:text-blue-400 transition-colors truncate">
                              {loan.name}
                            </h3>
                            <div className="text-xs text-gray-400 mt-1.5 flex items-center gap-1.5 flex-wrap">
                              {loan.lender && (
                                <span className="bg-white/5 border border-white/5 px-2 py-0.5 rounded-lg text-[11px]">
                                  {loan.lender}
                                </span>
                              )}
                              {loan.type && (
                                <span className="text-gray-500">{loan.type}</span>
                              )}
                              {goldSnap && (
                                <span
                                  className={clsx(
                                    'px-2 py-0.5 rounded-lg text-[10px] font-bold inline-flex items-center gap-1',
                                    goldSnap.risk === 'SAFE' &&
                                      'bg-emerald-500/15 text-emerald-400',
                                    goldSnap.risk === 'WARNING' &&
                                      'bg-amber-500/15 text-amber-400',
                                    goldSnap.risk === 'BREACH' &&
                                      'bg-red-500/15 text-red-400'
                                  )}
                                >
                                  {goldSnap.risk === 'BREACH' && (
                                    <ShieldAlert className="w-3 h-3" />
                                  )}
                                  LTV {goldSnap.ltvPercent}%
                                </span>
                              )}
                            </div>
                          </div>
                          <span
                            className={clsx(
                              'px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider shrink-0 border',
                              loan.status === 'CLOSED'
                                ? 'bg-emerald-500/15 border-emerald-500/25 text-emerald-400'
                                : 'bg-white/5 border-white/10 text-gray-300'
                            )}
                          >
                            {loan.status || 'ACTIVE'}
                          </span>
                        </div>

                        <div className="mb-5">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-500 block">
                            Outstanding Principal
                          </span>
                          <div className="text-3xl font-bold font-mono tabular-nums text-white tracking-tight mt-0.5">
                            {fmtINR(outstanding)}
                          </div>
                          <div className="flex justify-between text-xs mt-2.5 mb-1.5">
                            <span className="text-gray-500 font-mono">
                              of {fmtINR(loan.principal)}
                            </span>
                            <span className="text-emerald-400 font-mono font-bold">
                              {Math.round(progress)}% paid
                            </span>
                          </div>
                          <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                            <motion.div
                              initial={{ width: 0 }}
                              animate={{ width: `${progress}%` }}
                              transition={{ duration: 0.7 }}
                              className="h-full bg-gradient-to-r from-blue-500 to-purple-500 rounded-full"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="relative z-10 bg-black/30 rounded-2xl p-3.5 flex items-center justify-between border border-white/5">
                        <div>
                          <div className="text-[10px] text-gray-500 uppercase font-bold tracking-wider mb-0.5">
                            {ledger
                              ? nextDue?.kind === 'INTEREST'
                                ? 'Next Interest'
                                : 'Due at Maturity'
                              : 'Monthly EMI'}
                          </div>
                          <div className="text-base font-bold text-white font-mono tabular-nums">
                            {fmtINR(ledger ? nextDue?.amount ?? 0 : loan.emiAmount || 0)}
                          </div>
                        </div>
                        <div className="h-8 w-px bg-white/10" />
                        <div className="text-right">
                          <div className="text-[10px] text-gray-500 uppercase font-bold tracking-wider mb-0.5">
                            Interest
                          </div>
                          <div className="text-base font-bold font-mono text-purple-400">
                            {loan.interestRate}%
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-gray-600 group-hover:text-white transition-colors" />
                      </div>
                    </div>
                  </Link>
                </motion.div>
              )
            )}
          </motion.div>
        )}

        <LoanModal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          onSubmit={handleCreate}
          accounts={accounts}
        />
      </main>
    </div>
  );
}
