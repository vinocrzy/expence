'use client';

import { useState, useMemo } from 'react';
import {
  BarChart2,
  Briefcase,
  Calendar,
  CreditCard,
  FileDown,
  FileSpreadsheet,
  FileText,
  Landmark,
  Loader2,
  ShieldCheck,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import ReportBuilderModal from '@/components/ReportBuilderModal';
import { useReportExport } from '@/hooks/useReportExport';
import type { ReportFormat, ReportType } from '@/lib/reports';
import { fadeInUp, staggerContainer } from '@/lib/motion';

type PeriodPreset = 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_QUARTER' | 'THIS_YEAR';

function getDateRangeForPreset(preset: PeriodPreset): { startDate: string; endDate: string; label: string } {
  const now = new Date();
  const fmt = (d: Date) => d.toISOString().split('T')[0];

  if (preset === 'LAST_MONTH') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return {
      startDate: fmt(start),
      endDate: fmt(end),
      label: start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  }
  if (preset === 'THIS_QUARTER') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), qStartMonth, 1);
    const end = new Date(now.getFullYear(), qStartMonth + 3, 0);
    return {
      startDate: fmt(start),
      endDate: fmt(end),
      label: `Q${Math.floor(now.getMonth() / 3) + 1} ${now.getFullYear()}`,
    };
  }
  if (preset === 'THIS_YEAR') {
    const start = new Date(now.getFullYear(), 0, 1);
    const end = new Date(now.getFullYear(), 11, 31);
    return { startDate: fmt(start), endDate: fmt(end), label: `${now.getFullYear()}` };
  }
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  return {
    startDate: fmt(start),
    endDate: fmt(end),
    label: start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
  };
}

interface TemplateItem {
  type: ReportType;
  name: string;
  desc: string;
  icon: typeof TrendingUp;
  iconClass: string;
}

const TEMPLATES: TemplateItem[] = [
  {
    type: 'CONSOLIDATED',
    name: 'Consolidated Statement',
    desc: 'Complete account opening, flows & closing summary',
    icon: FileSpreadsheet,
    iconClass: 'bg-blue-500/15 text-blue-400',
  },
  {
    type: 'EXPENSE',
    name: 'Expense Report',
    desc: 'Detailed outflow ledger & category totals',
    icon: TrendingDown,
    iconClass: 'bg-rose-500/15 text-rose-400',
  },
  {
    type: 'INCOME',
    name: 'Income Report',
    desc: 'Earnings & inflows by source',
    icon: TrendingUp,
    iconClass: 'bg-emerald-500/15 text-emerald-400',
  },
  {
    type: 'ACCOUNT_SUMMARY',
    name: 'Account Summary',
    desc: 'Current bank & cash balances',
    icon: Wallet,
    iconClass: 'bg-cyan-500/15 text-cyan-400',
  },
  {
    type: 'LOAN',
    name: 'Loan Metrics',
    desc: 'Principal, remaining balance & EMI schedule',
    icon: Landmark,
    iconClass: 'bg-purple-500/15 text-purple-400',
  },
  {
    type: 'CREDIT_CARD',
    name: 'Credit Card Report',
    desc: 'Limits, outstanding dues & utilization',
    icon: CreditCard,
    iconClass: 'bg-amber-500/15 text-amber-400',
  },
  {
    type: 'BUDGET_VS_ACTUAL',
    name: 'Budget Analysis',
    desc: 'Planned budget vs actual spending',
    icon: Target,
    iconClass: 'bg-orange-500/15 text-orange-400',
  },
  {
    type: 'YEARLY_SUMMARY',
    name: 'Yearly Summary',
    desc: 'Month-by-month income, spend & savings',
    icon: Calendar,
    iconClass: 'bg-indigo-500/15 text-indigo-400',
  },
  {
    type: 'PORTFOLIO_HOLDINGS',
    name: 'Portfolio Holdings',
    desc: 'Stock quantities, cost basis & market value',
    icon: Briefcase,
    iconClass: 'bg-purple-500/15 text-purple-400',
  },
  {
    type: 'PORTFOLIO_PERFORMANCE',
    name: 'Portfolio Performance',
    desc: 'Unrealised P&L ranked by return',
    icon: BarChart2,
    iconClass: 'bg-emerald-500/15 text-emerald-400',
  },
];

export default function ReportsPage() {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [period, setPeriod] = useState<PeriodPreset>('THIS_MONTH');
  const [activeExport, setActiveExport] = useState<string | null>(null);
  const { exportReport, isLoading, error } = useReportExport();

  const dateRange = useMemo(() => getDateRangeForPreset(period), [period]);

  const runExport = async (
    type: ReportType,
    format: ReportFormat,
    customFilters?: { startDate: string; endDate: string; accountIds?: string[]; categoryIds?: string[]; tags?: string[] }
  ) => {
    const key = `${type}-${format}`;
    setActiveExport(key);
    try {
      await exportReport(type, format, customFilters || {
        startDate: dateRange.startDate,
        endDate: dateRange.endDate,
      });
    } finally {
      setActiveExport(null);
    }
  };

  const quickExports: Array<{
    title: string;
    subtitle: string;
    type: ReportType;
    format: ReportFormat;
    icon: typeof TrendingUp;
    accent: string;
  }> = [
    {
      title: 'Period Expenses',
      subtitle: `${dateRange.label} · Excel`,
      type: 'EXPENSE',
      format: 'EXCEL',
      icon: TrendingDown,
      accent: 'from-rose-500/20 to-rose-500/5 border-rose-500/20 text-rose-400',
    },
    {
      title: 'Consolidated Pack',
      subtitle: `${dateRange.label} · Excel`,
      type: 'CONSOLIDATED',
      format: 'EXCEL',
      icon: FileSpreadsheet,
      accent: 'from-blue-500/20 to-blue-500/5 border-blue-500/20 text-blue-400',
    },
    {
      title: 'Yearly Summary',
      subtitle: `${new Date().getFullYear()} · PDF`,
      type: 'YEARLY_SUMMARY',
      format: 'PDF',
      icon: Calendar,
      accent: 'from-purple-500/20 to-purple-500/5 border-purple-500/20 text-purple-400',
    },
    {
      title: 'Portfolio Report',
      subtitle: 'P&L Performance · PDF',
      type: 'PORTFOLIO_PERFORMANCE',
      format: 'PDF',
      icon: BarChart2,
      accent: 'from-emerald-500/20 to-emerald-500/5 border-emerald-500/20 text-emerald-400',
    },
  ];

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip selection:bg-purple-500 selection:text-white">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-cyan-600/[0.06] via-blue-600/[0.04] to-transparent" />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6 md:pt-6 relative z-10">
        <NativeHeader title="Reports" />

        {/* Desktop Header */}
        <div className="hidden md:flex items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold text-white tracking-tight flex items-center gap-3">
              Reports
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" /> 100% Local · Offline Ready
              </span>
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Generate clean PDF and Excel statements directly on your device.
            </p>
          </div>
          <button
            onClick={() => setIsModalOpen(true)}
            className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-sm font-bold shadow-lg shadow-purple-900/25 hover:opacity-95 transition-all"
          >
            <FileDown className="w-4 h-4" /> Custom Builder
          </button>
        </div>

        {/* Custom Builder Hero + Period Selector */}
        <motion.div
          variants={staggerContainer}
          initial="initial"
          animate="animate"
          className="space-y-6"
        >
          <motion.div
            variants={fadeInUp}
            className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl p-5 sm:p-6 shadow-2xl relative overflow-hidden"
          >
            <div className="absolute -top-16 -right-16 w-48 h-48 bg-blue-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-purple-600 flex items-center justify-center text-white shrink-0 shadow-lg">
                  <FileDown className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">
                    Report Period: {dateRange.label}
                  </h2>
                  <p className="text-xs text-gray-400 mt-0.5 font-mono">
                    {dateRange.startDate} → {dateRange.endDate} · applies to quick exports & templates below
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 bg-black/30 p-1 rounded-2xl border border-white/5">
                {(
                  [
                    { id: 'THIS_MONTH', label: 'This Month' },
                    { id: 'LAST_MONTH', label: 'Last Month' },
                    { id: 'THIS_QUARTER', label: 'Quarter' },
                    { id: 'THIS_YEAR', label: 'This Year' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setPeriod(p.id)}
                    className={clsx(
                      'px-3 py-1.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap',
                      period === p.id
                        ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-sm'
                        : 'text-gray-400 hover:text-white'
                    )}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 pt-4 border-t border-white/5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 md:hidden">
              <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" /> Generates offline on-device
              </span>
              <button
                onClick={() => setIsModalOpen(true)}
                className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                <FileSpreadsheet className="w-4 h-4" /> Custom Report Builder
              </button>
            </div>
          </motion.div>

          {error && (
            <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4 text-sm text-red-300">
              Export failed: {error}
            </div>
          )}

          {/* Quick 1-Click Exports */}
          <motion.section variants={fadeInUp} className="space-y-3">
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider px-1">
              Quick Exports
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {quickExports.map((q) => {
                const Icon = q.icon;
                const busy = activeExport === `${q.type}-${q.format}`;
                return (
                  <button
                    key={q.title}
                    onClick={() =>
                      runExport(
                        q.type,
                        q.format,
                        q.type === 'YEARLY_SUMMARY'
                          ? {
                              startDate: `${new Date().getFullYear()}-01-01`,
                              endDate: `${new Date().getFullYear()}-12-31`,
                            }
                          : undefined
                      )
                    }
                    disabled={isLoading}
                    className={clsx(
                      'bg-gradient-to-br border rounded-3xl p-4 text-left transition-all hover:brightness-110 active:scale-[0.98] disabled:opacity-50',
                      q.accent
                    )}
                  >
                    <div className="flex items-center justify-between mb-3">
                      <div className="w-10 h-10 rounded-2xl bg-black/25 flex items-center justify-center">
                        {busy ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <Icon className="w-5 h-5" />
                        )}
                      </div>
                      <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-lg bg-black/25 text-white/90">
                        {q.format}
                      </span>
                    </div>
                    <p className="font-bold text-white text-sm">{q.title}</p>
                    <p className="text-[11px] text-gray-300/75 mt-0.5">{q.subtitle}</p>
                  </button>
                );
              })}
            </div>
          </motion.section>

          {/* All Templates with Direct PDF & Excel Buttons */}
          <motion.section variants={fadeInUp} className="space-y-3">
            <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider px-1">
              All Report Templates ({TEMPLATES.length})
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {TEMPLATES.map((tpl) => {
                const Icon = tpl.icon;
                const pdfBusy = activeExport === `${tpl.type}-PDF`;
                const xlsBusy = activeExport === `${tpl.type}-EXCEL`;
                return (
                  <div
                    key={tpl.type}
                    className="bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 hover:border-white/10 rounded-3xl p-4 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className={clsx(
                          'w-10 h-10 rounded-2xl flex items-center justify-center shrink-0',
                          tpl.iconClass
                        )}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-bold text-white truncate">
                          {tpl.name}
                        </h4>
                        <p className="text-xs text-gray-500 truncate mt-0.5">
                          {tpl.desc}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        onClick={() => runExport(tpl.type, 'PDF')}
                        disabled={isLoading}
                        className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-red-500/20 border border-white/5 hover:border-red-500/30 text-[11px] font-mono font-bold text-gray-300 hover:text-red-300 flex items-center gap-1 transition-colors disabled:opacity-40"
                        title={`Export ${tpl.name} as PDF`}
                      >
                        {pdfBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileText className="w-3.5 h-3.5" />
                        )}
                        PDF
                      </button>
                      <button
                        onClick={() => runExport(tpl.type, 'EXCEL')}
                        disabled={isLoading}
                        className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-emerald-500/20 border border-white/5 hover:border-emerald-500/30 text-[11px] font-mono font-bold text-gray-300 hover:text-emerald-300 flex items-center gap-1 transition-colors disabled:opacity-40"
                        title={`Export ${tpl.name} as Excel`}
                      >
                        {xlsBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <FileSpreadsheet className="w-3.5 h-3.5" />
                        )}
                        XLSX
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.section>
        </motion.div>
      </main>

      <ReportBuilderModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onExport={(type, format, filters) =>
          runExport(type as ReportType, format as ReportFormat, filters)
        }
      />
    </div>
  );
}
