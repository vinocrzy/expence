'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import clsx from 'clsx';
import {
  AlertCircle,
  Bell,
  Calendar,
  CheckCircle,
  Clock,
  ExternalLink,
  Layers,
  MoreHorizontal,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import Navbar from '@/components/Navbar';
import NativeHeader from '@/components/dashboard/NativeHeader';
import SubscriptionModal from '@/components/subscriptions/SubscriptionModal';
import PayAndReconcileModal from '@/components/subscriptions/PayAndReconcileModal';
import SubscriptionSettingsModal from '@/components/subscriptions/SubscriptionSettingsModal';
import ProjectionsPanel from '@/components/subscriptions/ProjectionsPanel';
import { useSubscriptions } from '@/hooks/useSubscriptions';
import {
  FREQUENCY_SHORT,
  KIND_LABELS,
  STATUS_LABELS,
  calendarDaysBetween,
  getEffectiveAmount,
  getEffectiveStatus,
  getMonthlyEquivalent,
  inferKind,
  isLiveStatus,
  type RenewalAlert,
} from '@/lib/subscription-engine';
import { getBrandColor, getBrandMonogram } from '@/lib/subscription-catalog';
import type { RecurringKind, RecurringTransaction } from '@/lib/db-types';
import { fadeInUp, staggerContainer } from '@/lib/motion';

const fmtINR = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

type PageTab = 'ALL' | 'SUBSCRIPTIONS' | 'BILLS' | 'PROJECTIONS' | 'CALENDAR' | 'HISTORY';

export default function RecurringPage() {
  const searchParams = useSearchParams();
  const {
    items,
    categories,
    paymentOptions,
    transactions,
    settings,
    loading,
    summary,
    actionableAlerts,
    projection12m,
    budgetProjection,
    priceHikes,
    duplicates,
    createSubscription,
    updateSubscription,
    deleteSubscription,
    markPaid,
    linkTransaction,
    pauseSubscription,
    resumeSubscription,
    cancelSubscription,
    snoozeAlert,
    updateSettings,
  } = useSubscriptions();

  const [activeTab, setActiveTab] = useState<PageTab>('SUBSCRIPTIONS');
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RecurringTransaction | undefined>(undefined);
  const [payItem, setPayItem] = useState<RecurringTransaction | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const action = searchParams.get('action');
    const tab = searchParams.get('tab');
    if (tab === 'projections') setActiveTab('PROJECTIONS');
    if (tab === 'calendar') setActiveTab('CALENDAR');
    if (action === 'add') {
      setEditingItem(undefined);
      setIsModalOpen(true);
      window.history.replaceState(null, '', window.location.pathname);
    }
  }, [searchParams]);

  const categoryMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );
  const accountMap = useMemo(
    () => new Map(paymentOptions.map((a) => [a.id, a])),
    [paymentOptions],
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      const status = getEffectiveStatus(item);
      const kind = inferKind(item);
      const live = isLiveStatus(status);

      if (activeTab === 'HISTORY') {
        if (live) return false;
      } else if (activeTab === 'SUBSCRIPTIONS') {
        if (!live || kind !== 'SUBSCRIPTION') return false;
      } else if (activeTab === 'BILLS') {
        if (!live || kind === 'SUBSCRIPTION') return false;
      } else if (activeTab === 'ALL') {
        if (!live) return false;
      }

      if (!q) return true;
      const catName = item.categoryId ? categoryMap.get(item.categoryId)?.name || '' : '';
      return (
        item.name.toLowerCase().includes(q) ||
        (item.provider || '').toLowerCase().includes(q) ||
        (item.planName || '').toLowerCase().includes(q) ||
        catName.toLowerCase().includes(q)
      );
    });
  }, [items, activeTab, search, categoryMap]);

  // Calendar agenda grouped by urgency bucket
  const calendarGroups = useMemo(() => {
    const now = new Date();
    const groups: Record<string, RecurringTransaction[]> = {
      Overdue: [],
      'Next 7 Days': [],
      'This Month': [],
      'Next 3 Months': [],
      Later: [],
    };
    const live = items
      .filter((i) => isLiveStatus(getEffectiveStatus(i)))
      .sort((a, b) => new Date(a.nextDueDate).getTime() - new Date(b.nextDueDate).getTime());

    for (const item of live) {
      const days = calendarDaysBetween(now, new Date(item.nextDueDate));
      if (days < 0) groups.Overdue.push(item);
      else if (days <= 7) groups['Next 7 Days'].push(item);
      else if (days <= 30) groups['This Month'].push(item);
      else if (days <= 90) groups['Next 3 Months'].push(item);
      else groups.Later.push(item);
    }
    return groups;
  }, [items]);

  const handleSave = async (
    payload: Omit<RecurringTransaction, 'id' | 'createdAt' | 'updatedAt' | 'householdId'>,
    existingId?: string,
  ) => {
    if (existingId) {
      await updateSubscription(existingId, payload);
    } else {
      await createSubscription(payload);
    }
  };

  const defaultModalKind: RecurringKind =
    activeTab === 'BILLS' ? 'UTILITY' : 'SUBSCRIPTION';

  const getSeverityBadge = (alert: RenewalAlert) => {
    switch (alert.severity) {
      case 'OVERDUE':
        return 'text-red-300 bg-red-500/15 border-red-500/30';
      case 'DUE_TODAY':
        return 'text-amber-300 bg-amber-500/15 border-amber-500/30';
      case 'TRIAL_ENDING':
        return 'text-purple-300 bg-purple-500/15 border-purple-500/30';
      default:
        return 'text-blue-300 bg-blue-500/15 border-blue-500/30';
    }
  };

  const tabs: { key: PageTab; label: string; count?: number }[] = [
    {
      key: 'SUBSCRIPTIONS',
      label: 'Subscriptions',
      count: items.filter(
        (i) => isLiveStatus(getEffectiveStatus(i)) && inferKind(i) === 'SUBSCRIPTION',
      ).length,
    },
    {
      key: 'BILLS',
      label: 'Bills, EMIs & Income',
      count: items.filter(
        (i) => isLiveStatus(getEffectiveStatus(i)) && inferKind(i) !== 'SUBSCRIPTION',
      ).length,
    },
    { key: 'ALL', label: 'All Live' },
    { key: 'PROJECTIONS', label: 'Projections & Budget' },
    { key: 'CALENDAR', label: 'Calendar' },
    {
      key: 'HISTORY',
      label: 'Paused / Cancelled',
      count: summary.pausedCount + summary.cancelledCount,
    },
  ];

  return (
    <div className="min-h-screen bg-black text-white font-sans pb-32 md:pb-12 relative overflow-x-clip">
      <div className="pointer-events-none fixed inset-x-0 top-0 h-72 bg-gradient-to-b from-purple-600/[0.08] via-blue-600/[0.04] to-transparent" />
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-0 md:pt-6 space-y-5 relative z-10">
        <NativeHeader title="Subscriptions & Bills" backUrl="/dashboard" />

        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="hidden md:block">
            <h1 className="text-3xl font-bold text-white tracking-tight">
              Subscriptions & Bills
            </h1>
            <p className="text-sm text-gray-400 mt-1">
              Track Netflix, Prime, recurring bills, early renewal alerts & 12-month budget projections.
            </p>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2.5 rounded-2xl bg-[#1c1c1e]/80 hover:bg-white/10 border border-white/10 text-gray-200 text-xs font-semibold transition-all"
              title="Preferences & Cap"
            >
              <Settings2 className="w-4 h-4" />
              <span className="hidden sm:inline">Cap & Alerts</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditingItem(undefined);
                setIsModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-white text-xs font-bold shadow-lg shadow-purple-900/30 hover:opacity-95 transition-all active:scale-95 shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Subscription</span>
            </button>
          </div>
        </div>

        {/* Hero KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-white/5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span>Monthly Run-Rate</span>
              <Wallet className="w-3.5 h-3.5 text-purple-400" />
            </div>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-2 truncate">
              {fmtINR(summary.monthlyRunRate)}
            </p>
            <p className="text-[11px] text-gray-500 mt-1 truncate">
              Subs {fmtINR(summary.pureSubscriptionMonthly)} · Other{' '}
              {fmtINR(summary.otherRecurringMonthly)}
            </p>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-white/5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span>Annual Projection</span>
              <TrendingUp className="w-3.5 h-3.5 text-blue-400" />
            </div>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-2 truncate">
              {fmtINR(summary.annualRunRate)}
            </p>
            <p className="text-[11px] text-gray-500 mt-1 truncate">
              {budgetProjection.monthlyCap
                ? budgetProjection.isOverCap
                  ? `Over cap by ${fmtINR(Math.abs(budgetProjection.capRemaining ?? 0))}`
                  : `${budgetProjection.capUtilizationPercent}% of ${fmtINR(budgetProjection.monthlyCap)} cap`
                : budgetProjection.percentOfIncome !== undefined
                  ? `${budgetProjection.percentOfIncome}% of budget income`
                  : `${summary.activeCount + summary.trialCount} active plans`}
            </p>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-white/5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span>Left This Month</span>
              <Calendar className="w-3.5 h-3.5 text-cyan-400" />
            </div>
            <p className="text-xl sm:text-2xl font-bold font-mono tabular-nums text-white mt-2 truncate">
              {fmtINR(summary.remainingThisMonth)}
            </p>
            <p className="text-[11px] text-gray-500 mt-1 truncate">
              Paid {fmtINR(summary.paidThisMonth)} this month
            </p>
          </div>

          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-white/5">
            <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-gray-400">
              <span>Renewal Alerts</span>
              <Bell
                className={clsx(
                  'w-3.5 h-3.5',
                  summary.alertCount > 0 ? 'text-amber-400' : 'text-emerald-400',
                )}
              />
            </div>
            <p
              className={clsx(
                'text-xl sm:text-2xl font-bold font-mono tabular-nums mt-2',
                summary.overdueCount > 0
                  ? 'text-red-400'
                  : summary.alertCount > 0
                    ? 'text-amber-400'
                    : 'text-emerald-400',
              )}
            >
              {summary.alertCount}
            </p>
            <p className="text-[11px] text-gray-500 mt-1 truncate">
              {summary.overdueCount > 0
                ? `${summary.overdueCount} overdue (${fmtINR(summary.overdueTotal)})`
                : summary.trialEndingCount > 0
                  ? `${summary.trialEndingCount} trial ending soon`
                  : 'All renewals on track'}
            </p>
          </div>
        </div>

        {/* Early Renewal Alert Banner */}
        {!loading && actionableAlerts.length > 0 && (
          <div className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-4 border border-amber-500/20 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
                <AlertCircle className="w-4 h-4" />
                Early Renewal Alerts ({actionableAlerts.length})
              </div>
              <span className="text-[11px] text-gray-400">
                Action needed before auto-debit
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {actionableAlerts.slice(0, 4).map((alert) => {
                const color = getBrandColor(alert.item);
                return (
                  <div
                    key={alert.item.id}
                    className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-black/35 border border-white/5"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold text-white shrink-0"
                        style={{ backgroundColor: color }}
                      >
                        {getBrandMonogram(alert.item)}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-white truncate">
                          {alert.item.name}
                        </p>
                        <span
                          className={clsx(
                            'inline-flex items-center px-2 py-0.5 rounded-lg border text-[10px] font-bold mt-0.5',
                            getSeverityBadge(alert),
                          )}
                        >
                          {alert.message} · {fmtINR(alert.effectiveAmount)}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void snoozeAlert(alert.item.id, 2)}
                        className="px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-[11px] font-semibold text-gray-300 border border-white/10"
                        title="Snooze for 2 days"
                      >
                        Snooze
                      </button>
                      <button
                        type="button"
                        onClick={() => setPayItem(alert.item)}
                        className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-blue-500 to-purple-600 text-[11px] font-bold text-white"
                      >
                        Pay
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Anomaly Insights (Price Hikes / Duplicates) */}
        {!loading && (priceHikes.length > 0 || duplicates.length > 0) && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {priceHikes.slice(0, 2).map((hike) => (
              <div
                key={hike.item.id}
                className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/20 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-rose-300">
                    Price Hike: {hike.item.name}
                  </p>
                  <p className="text-rose-200/80 text-[11px]">
                    {fmtINR(hike.previousAmount)} → {fmtINR(hike.currentAmount)} (+{hike.percentChange}%)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingItem(hike.item);
                    setIsModalOpen(true);
                  }}
                  className="px-2.5 py-1 rounded-xl bg-rose-500/20 text-rose-200 font-semibold shrink-0"
                >
                  Review
                </button>
              </div>
            ))}
            {duplicates.slice(0, 2).map((dup) => (
              <div
                key={dup.provider}
                className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <p className="font-bold text-amber-300 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5" /> Possible Duplicate
                  </p>
                  <p className="text-amber-200/80 text-[11px] truncate">
                    {dup.items.map((i) => i.name).join(' · ')}
                  </p>
                </div>
                <span className="text-[11px] font-bold text-amber-300 shrink-0">
                  {dup.items.length} active
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Tabs + Search */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className={clsx(
                  'shrink-0 px-3.5 py-2 rounded-2xl text-xs font-bold transition-all flex items-center gap-1.5 border',
                  activeTab === t.key
                    ? 'bg-white text-black border-white shadow'
                    : 'bg-[#1c1c1e]/80 text-gray-300 border-white/5 hover:bg-white/10',
                )}
              >
                <span>{t.label}</span>
                {typeof t.count === 'number' && t.count > 0 && (
                  <span
                    className={clsx(
                      'px-1.5 py-0.2 rounded-full text-[10px]',
                      activeTab === t.key
                        ? 'bg-black/15 text-black'
                        : 'bg-white/10 text-gray-300',
                    )}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            ))}
          </div>

          {(activeTab === 'SUBSCRIPTIONS' ||
            activeTab === 'BILLS' ||
            activeTab === 'ALL' ||
            activeTab === 'HISTORY') && (
            <div className="relative sm:w-64 shrink-0">
              <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search service or category..."
                className="w-full bg-[#1c1c1e]/80 border border-white/10 rounded-2xl pl-9 pr-4 py-2 text-xs text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}
        </div>

        {/* Main Content */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className="h-40 bg-[#1c1c1e]/80 border border-white/5 rounded-3xl animate-pulse"
              />
            ))}
          </div>
        ) : activeTab === 'PROJECTIONS' ? (
          <ProjectionsPanel
            projection12m={projection12m}
            budgetProjection={budgetProjection}
            summary={summary}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        ) : activeTab === 'CALENDAR' ? (
          <div className="space-y-4">
            {Object.entries(calendarGroups).map(([bucket, list]) => {
              if (list.length === 0) return null;
              return (
                <div
                  key={bucket}
                  className="bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl p-5 border border-white/5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3
                      className={clsx(
                        'text-sm font-bold',
                        bucket === 'Overdue' ? 'text-red-400' : 'text-white',
                      )}
                    >
                      {bucket} ({list.length})
                    </h3>
                    <span className="text-xs font-mono font-bold text-gray-300">
                      {fmtINR(list.reduce((s, i) => s + getEffectiveAmount(i), 0))}
                    </span>
                  </div>
                  <div className="divide-y divide-white/5">
                    {list.map((item) => (
                      <div
                        key={item.id}
                        className="py-3 first:pt-1 last:pb-0 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold text-white shrink-0"
                            style={{ backgroundColor: getBrandColor(item) }}
                          >
                            {getBrandMonogram(item)}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">
                              {item.name}
                            </p>
                            <p className="text-[11px] text-gray-400">
                              {new Date(item.nextDueDate).toLocaleDateString('en-IN', {
                                weekday: 'short',
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                              })}
                              {item.autoPay ? ' · Auto-pay' : ''}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-sm font-mono font-bold text-white">
                            {fmtINR(getEffectiveAmount(item))}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPayItem(item)}
                            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-white"
                          >
                            Pay
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
            {items.filter((i) => isLiveStatus(getEffectiveStatus(i))).length === 0 && (
              <EmptyState
                tab={activeTab}
                onAdd={() => {
                  setEditingItem(undefined);
                  setIsModalOpen(true);
                }}
              />
            )}
          </div>
        ) : filteredItems.length === 0 ? (
          <EmptyState
            tab={activeTab}
            onAdd={() => {
              setEditingItem(undefined);
              setIsModalOpen(true);
            }}
          />
        ) : (
          <motion.div
            variants={staggerContainer}
            initial="initial"
            animate="animate"
            className="grid grid-cols-1 md:grid-cols-2 gap-4"
          >
            {filteredItems.map((item) => {
              const status = getEffectiveStatus(item);
              const live = isLiveStatus(status);
              const kind = inferKind(item);
              const color = getBrandColor(item);
              const effAmount = getEffectiveAmount(item);
              const monthlyEq = getMonthlyEquivalent(item);
              const days = calendarDaysBetween(new Date(), new Date(item.nextDueDate));
              const cat = item.categoryId ? categoryMap.get(item.categoryId) : undefined;
              const acc = item.accountId ? accountMap.get(item.accountId) : undefined;

              const statusBadge = (() => {
                if (!live) return 'text-gray-400 bg-white/5 border-white/10';
                if (days < 0) return 'text-red-300 bg-red-500/15 border-red-500/25';
                if (days === 0) return 'text-amber-300 bg-amber-500/15 border-amber-500/25';
                if (status === 'TRIAL')
                  return 'text-purple-300 bg-purple-500/15 border-purple-500/25';
                if (days <= 5) return 'text-amber-300 bg-amber-500/10 border-amber-500/20';
                return 'text-gray-300 bg-white/5 border-white/10';
              })();

              const dueText = !live
                ? STATUS_LABELS[status]
                : days < 0
                  ? `Overdue ${Math.abs(days)}d`
                  : days === 0
                    ? 'Due Today'
                    : days === 1
                      ? 'Tomorrow'
                      : `In ${days}d`;

              return (
                <motion.div
                  key={item.id}
                  variants={fadeInUp}
                  layout
                  className={clsx(
                    'bg-[#1c1c1e]/80 backdrop-blur-xl p-5 rounded-3xl border transition-all shadow-xl flex flex-col justify-between gap-4',
                    live ? 'border-white/5 hover:border-white/15' : 'border-white/5 opacity-75',
                  )}
                >
                  <div className="flex justify-between items-start gap-3">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div
                        className="w-11 h-11 rounded-2xl flex items-center justify-center text-sm font-bold text-white shrink-0 shadow-lg"
                        style={{ backgroundColor: color }}
                      >
                        {getBrandMonogram(item)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h3 className="font-bold text-white text-base truncate">
                            {item.name}
                          </h3>
                          {item.planName && (
                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-white/5 text-gray-300 border border-white/10">
                              {item.planName}
                            </span>
                          )}
                          {status === 'TRIAL' && (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/20 text-purple-300 border border-purple-500/30">
                              TRIAL
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] text-gray-400 mt-0.5 flex-wrap">
                          <span>{KIND_LABELS[kind]}</span>
                          {cat && (
                            <>
                              <span>·</span>
                              <span>{cat.name}</span>
                            </>
                          )}
                          {acc && (
                            <>
                              <span>·</span>
                              <span className="truncate">{acc.name}</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0 flex items-start gap-1.5">
                      <div>
                        <div className="text-lg font-bold font-mono tabular-nums text-white leading-tight">
                          {fmtINR(effAmount)}
                          <span className="text-[11px] text-gray-400 font-normal ml-0.5">
                            {FREQUENCY_SHORT[item.frequency]}
                          </span>
                        </div>
                        {item.frequency !== 'MONTHLY' && (
                          <div className="text-[10px] font-mono text-gray-400">
                            ≈ {fmtINR(monthlyEq)}/mo
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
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

                  {/* Badges row */}
                  {(item.autoPay || item.sharedMembers || item.cancelUrl) && (
                    <div className="flex flex-wrap items-center gap-2 text-[10px]">
                      {item.autoPay && (
                        <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 font-semibold">
                          Auto-pay
                        </span>
                      )}
                      {item.sharedMembers && item.sharedMembers > 1 && (
                        <span className="px-2 py-0.5 rounded-lg bg-blue-500/10 text-blue-300 border border-blue-500/20 font-semibold inline-flex items-center gap-1">
                          <Users className="w-3 h-3" /> Split {item.sharedMembers} ways (full{' '}
                          {fmtINR(item.amount)})
                        </span>
                      )}
                      {item.cancelUrl && (
                        <a
                          href={item.cancelUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2 py-0.5 rounded-lg bg-white/5 text-gray-300 border border-white/10 hover:bg-white/10 inline-flex items-center gap-1"
                        >
                          Manage <ExternalLink className="w-2.5 h-2.5" />
                        </a>
                      )}
                    </div>
                  )}

                  {/* Action Footer */}
                  <div className="flex items-center justify-between gap-2 bg-black/30 p-3 rounded-2xl border border-white/5">
                    <div
                      className={clsx(
                        'text-[11px] font-bold flex items-center gap-1.5 px-2.5 py-1 rounded-xl border',
                        statusBadge,
                      )}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>{dueText}</span>
                      {live && (
                        <span className="font-normal opacity-75">
                          ·{' '}
                          {new Date(item.nextDueDate).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                          })}
                        </span>
                      )}
                    </div>

                    {live ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void pauseSubscription(item.id)}
                          className="p-1.5 rounded-xl bg-white/5 hover:bg-amber-500/20 text-gray-400 hover:text-amber-300 border border-white/10 transition-colors"
                          title="Pause"
                        >
                          <PauseCircle className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setPayItem(item)}
                          className={clsx(
                            'px-3 py-1.5 rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center gap-1.5',
                            days <= 0
                              ? 'bg-gradient-to-r from-blue-500 to-purple-600 text-white shadow-lg shadow-purple-900/30'
                              : 'bg-white/5 text-white border border-white/10 hover:bg-white/10',
                          )}
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          Mark Paid
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void resumeSubscription(item.id)}
                        className="px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/25 text-xs font-bold flex items-center gap-1.5"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        Resume
                      </button>
                    )}
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </main>

      <SubscriptionModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        editingItem={editingItem}
        defaultKind={defaultModalKind}
        categories={categories}
        paymentOptions={paymentOptions}
        onSave={handleSave}
        onDelete={deleteSubscription}
        onPause={pauseSubscription}
        onResume={resumeSubscription}
        onCancel={cancelSubscription}
      />

      <PayAndReconcileModal
        item={payItem}
        paymentOptions={paymentOptions}
        transactions={transactions}
        onClose={() => setPayItem(null)}
        onConfirmPay={async ({ id, accountId, amount, date, note }) => {
          await markPaid(id, { accountId, amount, date, note });
        }}
        onLinkTransaction={linkTransaction}
      />

      <SubscriptionSettingsModal
        isOpen={settingsOpen}
        settings={settings}
        onClose={() => setSettingsOpen(false)}
        onSave={updateSettings}
      />
    </div>
  );
}

function EmptyState({ tab, onAdd }: { tab: PageTab; onAdd: () => void }) {
  return (
    <div className="text-center py-16 px-6 bg-[#1c1c1e]/80 backdrop-blur-xl rounded-3xl border border-white/5 space-y-3">
      <div className="w-14 h-14 bg-gradient-to-br from-purple-500/20 to-blue-500/20 border border-white/10 rounded-2xl flex items-center justify-center mx-auto">
        {tab === 'HISTORY' ? (
          <RefreshCw className="w-7 h-7 text-gray-500" />
        ) : (
          <Sparkles className="w-7 h-7 text-purple-400" />
        )}
      </div>
      <h3 className="text-lg font-bold text-white">
        {tab === 'HISTORY'
          ? 'No paused or cancelled plans'
          : tab === 'BILLS'
            ? 'No bills, EMIs or recurring income yet'
            : 'Track your first subscription'}
      </h3>
      <p className="text-sm text-gray-400 max-w-md mx-auto">
        {tab === 'HISTORY'
          ? 'Paused or cancelled subscriptions stay archived here with their cost history.'
          : 'Start with presets like Netflix, Amazon Prime, Spotify, or JioHotstar to unlock renewal alerts & 12-month spend projections.'}
      </p>
      {tab !== 'HISTORY' && (
        <button
          type="button"
          onClick={onAdd}
          className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-500 to-purple-600 text-xs font-bold text-white shadow-lg"
        >
          <Plus className="w-4 h-4" /> Add Subscription
        </button>
      )}
    </div>
  );
}
